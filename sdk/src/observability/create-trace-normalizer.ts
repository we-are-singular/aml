import type { AmlTraceAttribute, AmlTraceEvent, AmlTraceSpanKind } from "./trace-event.js"
import { parseProviderUsage, type TraceTokenUsage } from "./trace-token-usage.js"

/** Log severity assigned to a normalized semantic trace event. */
export type TraceLogLevel = "error" | "info"

/**
 * Fine-grained selection of sensitive content categories emitted by AML
 * normalizers and loggers.
 *
 * Every category defaults to `false`. Enable only the categories approved for
 * the target log destination.
 */
export interface TraceLoggerContentOptions {
  /** Include assistant message output (`agent.message` and `agent.end` text). Defaults to `false`. */
  readonly messages?: boolean

  /** Include authored prompts and system instructions (`agent.turn.start`, `acp.prompt.submitted`, `system.end`). Defaults to `false`. */
  readonly prompts?: boolean

  /** Include model thinking or reasoning traces (`agent.thought`). Defaults to `false`. */
  readonly thoughts?: boolean

  /** Include Tool call inputs, extracted targets, and responses (both AML `<Tool>` and ACP tools). Defaults to `false`. */
  readonly tools?: boolean
}

/** Resolved internal boolean policy for each sensitive content category. */
export interface ResolvedTraceContentPolicy {
  readonly anyEnabled: boolean
  readonly messages: boolean
  readonly prompts: boolean
  readonly thoughts: boolean
  readonly tools: boolean
}

/**
 * Configuration for {@link createTraceNormalizer}.
 */
export interface TraceNormalizerOptions {
  /**
   * Controls which sensitive content categories are retained from content-bearing
   * trace events.
   *
   * Defaults to `true` when calling `createTraceNormalizer()` directly so raw
   * content already present on incoming events is preserved; pass `false` or a
   * {@link TraceLoggerContentOptions} object to select specific categories.
   */
  readonly captureContent?: boolean | TraceLoggerContentOptions

  /**
   * Whether to retain JSX `component` and `include` wrapper spans.
   *
   * Defaults to `false` so structured logs focus on evaluation, resource,
   * Agent, and Tool execution boundaries rather than JSX composition wrappers.
   */
  readonly includeComponents?: boolean
}

/**
 * High-level semantic event produced by {@link TraceNormalizer}.
 *
 * Strips ACP wire noise, correlates ACP tool-call updates by call id, parses
 * provider token usage, and carries low-cardinality `event` names suitable for
 * structured log indexing.
 */
export interface NormalizedTraceEvent {
  /** Diagnostic `<Agent name="...">` label attributed to this event, when set. */
  readonly agent?: string

  /** Remaining scalar metadata associated with this event, when non-empty. */
  readonly attributes?: Readonly<Record<string, AmlTraceAttribute>>

  /** Captured prompt, thought, or assistant message text; present only when enabled. */
  readonly content?: string

  /** Elapsed duration in milliseconds for completed spans and correlated ACP tool calls. */
  readonly durationMs?: number

  /** Concise error summary when `level` is `"error"`. */
  readonly error?: string

  /** Low-cardinality semantic event identifier (for example `"agent.turn.end"` or `"acp.tool.end"`). */
  readonly event: string

  /** Serialized Tool call input payload; present only when `tools` content capture is enabled. */
  readonly input?: string

  /** ISO-8601 UTC timestamp derived from `timestamp`. */
  readonly isoTime: string

  /** Origin span category or `"acp"` for protocol-level events. */
  readonly kind: AmlTraceSpanKind | "acp"

  /** Severity level for log pipelines (`"error"` for failed spans/tools, otherwise `"info"`). */
  readonly level: TraceLogLevel

  /** Short single-line summary describing this event. */
  readonly message: string

  /** Model identifier attributed to this event, when known. */
  readonly model?: string

  /** Specific span, tool, or capability name (for example `"read"` or `"search_media"`). */
  readonly name: string

  /** Tool response text or serialized output payload; present only when `tools` content capture is enabled. */
  readonly output?: string

  /** Enclosing span identifier, when present. */
  readonly parentSpanId?: string

  /** Agent provider identifier attributed to this event, when known. */
  readonly provider?: string

  /** Opaque evaluation identifier shared across one AML run. */
  readonly runId: string

  /** Span identifier associated with this event. */
  readonly spanId: string

  /** Terminal outcome for completed spans and correlated tool calls. */
  readonly status?: "error" | "ok"

  /** Extracted primary path, URL, command, or target label for Tool and process events. */
  readonly target?: string

  /** Unix epoch milliseconds copied from the originating trace event. */
  readonly timestamp: number

  /** Provider-reported ACP tool call identifier, when correlated. */
  readonly toolCallId?: string

  /** Normalized token counters parsed from completed prompt or turn usage. */
  readonly usage?: TraceTokenUsage
}

/**
 * Stateful, run-isolated normalizer returned by {@link createTraceNormalizer}.
 */
export interface TraceNormalizer {
  /**
   * Flushes any buffered streamed text chunks for one run, or for all active
   * runs when `runId` is omitted.
   */
  flush(runId?: string): readonly NormalizedTraceEvent[]

  /**
   * Translates one raw {@link AmlTraceEvent} into zero or more semantic
   * {@link NormalizedTraceEvent} records.
   */
  ingest(event: AmlTraceEvent): readonly NormalizedTraceEvent[]
}

interface PendingToolCall {
  readonly spanId: string
  readonly parentSpanId?: string
  readonly startedAt: number
  toolName: string
  target?: string
  rawInput?: Readonly<Record<string, unknown>>
  startedEmitted: boolean
}

interface PendingChunk {
  readonly kind: "message" | "thought"
  readonly parentSpanId?: string
  readonly runId: string
  readonly spanId: string
  readonly timestamp: number
  text: string
}

interface SessionInfo {
  readonly agent?: string
  readonly model?: string
  readonly provider?: string
}

interface RunState {
  readonly activeToolTargets: Map<string, string>
  pendingChunk: PendingChunk | undefined
  readonly pendingToolCalls: Map<string, PendingToolCall>
  readonly sessions: Map<string, SessionInfo>
  readonly turnSessions: Map<string, string>
}

const DROPPED_ACP_UPDATES = new Set<string>([
  "available_commands_update",
  "config_option_update",
  "session_info_update",
  "usage_update",
])

const TARGET_INPUT_KEYS = [
  "command",
  "cmd",
  "path",
  "filePath",
  "file_path",
  "url",
  "uri",
  "pattern",
  "query",
  "target",
  "dir",
  "directory",
] as const

const MAX_TARGET_LENGTH = 160
const MAX_ERROR_LENGTH = 300

/**
 * Validates and resolves a boolean or category-object `captureContent` option.
 */
export function resolveTraceContentPolicy(
  value: boolean | TraceLoggerContentOptions | undefined,
  defaultEnabled: boolean,
  label: string
): ResolvedTraceContentPolicy {
  if (value === undefined) {
    return Object.freeze({
      anyEnabled: defaultEnabled,
      messages: defaultEnabled,
      prompts: defaultEnabled,
      thoughts: defaultEnabled,
      tools: defaultEnabled,
    })
  }

  if (typeof value === "boolean") {
    return Object.freeze({
      anyEnabled: value,
      messages: value,
      prompts: value,
      thoughts: value,
      tools: value,
    })
  }

  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${label} captureContent must be a boolean or content options object`)
  }

  const allowedKeys = new Set(["messages", "prompts", "thoughts", "tools"])
  for (const key of Object.keys(value)) {
    if (!allowedKeys.has(key)) {
      throw new TypeError(`${label} captureContent contains unknown option "${key}"`)
    }
  }

  const messages = readOptionalBoolean(value.messages, `${label} captureContent.messages`)
  const prompts = readOptionalBoolean(value.prompts, `${label} captureContent.prompts`)
  const thoughts = readOptionalBoolean(value.thoughts, `${label} captureContent.thoughts`)
  const tools = readOptionalBoolean(value.tools, `${label} captureContent.tools`)

  return Object.freeze({
    anyEnabled: messages || prompts || thoughts || tools,
    messages,
    prompts,
    thoughts,
    tools,
  })
}

/**
 * Creates a stateful semantic trace normalizer safe for concurrent evaluations
 * on a shared {@link AmlRuntime}.
 *
 * Per-run correlation state is automatically released when an evaluation's root
 * span ends.
 */
export function createTraceNormalizer(options: TraceNormalizerOptions = {}): TraceNormalizer {
  const includeComponents = options.includeComponents ?? false
  if (typeof includeComponents !== "boolean") {
    throw new TypeError("createTraceNormalizer includeComponents must be a boolean")
  }

  const contentPolicy = resolveTraceContentPolicy(options.captureContent, true, "createTraceNormalizer")
  const runs = new Map<string, RunState>()

  const getRun = (runId: string): RunState => {
    let state = runs.get(runId)
    if (state === undefined) {
      state = {
        activeToolTargets: new Map(),
        pendingChunk: undefined,
        pendingToolCalls: new Map(),
        sessions: new Map(),
        turnSessions: new Map(),
      }
      runs.set(runId, state)
    }
    return state
  }

  const flushRunChunk = (state: RunState): NormalizedTraceEvent | undefined => {
    const chunk = state.pendingChunk
    if (chunk === undefined) return undefined
    state.pendingChunk = undefined

    const attribution = resolveAttribution(state, chunk.spanId, chunk.parentSpanId)
    const eventName = chunk.kind === "thought" ? "agent.thought" : "agent.message"
    return freezeEvent({
      ...(attribution?.agent === undefined ? {} : { agent: attribution.agent }),
      content: chunk.text,
      event: eventName,
      isoTime: formatIso(chunk.timestamp),
      kind: "agent",
      level: "info",
      message: buildMessage(eventName, {
        agent: attribution?.agent,
        model: attribution?.model,
        provider: attribution?.provider,
      }),
      ...(attribution?.model === undefined ? {} : { model: attribution.model }),
      name: chunk.kind,
      ...(chunk.parentSpanId === undefined ? {} : { parentSpanId: chunk.parentSpanId }),
      ...(attribution?.provider === undefined ? {} : { provider: attribution.provider }),
      runId: chunk.runId,
      spanId: chunk.spanId,
      timestamp: chunk.timestamp,
    })
  }

  const ingest = (event: AmlTraceEvent): readonly NormalizedTraceEvent[] => {
    const state = getRun(event.runId)

    if (
      event.type === "event" &&
      event.name === "acp.session.update" &&
      (event.attributes.sessionUpdate === "agent_thought_chunk" ||
        event.attributes.sessionUpdate === "agent_message_chunk")
    ) {
      return absorbStreamChunk(state, event, event.attributes.sessionUpdate, contentPolicy, flushRunChunk)
    }

    const records: NormalizedTraceEvent[] = []
    const flushed = flushRunChunk(state)
    if (flushed !== undefined) records.push(flushed)

    if (event.type === "span.start") {
      const converted = convertSpanStart(state, event, includeComponents, contentPolicy)
      if (converted !== undefined) records.push(converted)
    } else if (event.type === "span.end") {
      const converted = convertSpanEnd(state, event, includeComponents, contentPolicy)
      if (converted !== undefined) records.push(converted)

      if (event.kind === "evaluation") {
        runs.delete(event.runId)
      }
    } else {
      const converted = convertPointEvent(state, event, contentPolicy)
      for (const item of converted) records.push(item)
    }

    return Object.freeze(records)
  }

  const flush = (runId?: string): readonly NormalizedTraceEvent[] => {
    const records: NormalizedTraceEvent[] = []
    if (runId !== undefined) {
      const state = runs.get(runId)
      const flushed = state === undefined ? undefined : flushRunChunk(state)
      if (flushed !== undefined) records.push(flushed)
      return Object.freeze(records)
    }

    for (const state of runs.values()) {
      const flushed = flushRunChunk(state)
      if (flushed !== undefined) records.push(flushed)
    }
    return Object.freeze(records)
  }

  return Object.freeze({ flush, ingest })
}

function absorbStreamChunk(
  state: RunState,
  event: Extract<AmlTraceEvent, { readonly type: "event" }>,
  sessionUpdate: "agent_message_chunk" | "agent_thought_chunk",
  contentPolicy: ResolvedTraceContentPolicy,
  flushRunChunk: (run: RunState) => NormalizedTraceEvent | undefined
): readonly NormalizedTraceEvent[] {
  const kind = sessionUpdate === "agent_thought_chunk" ? "thought" : "message"
  if (kind === "thought" ? !contentPolicy.thoughts : !contentPolicy.messages) {
    return Object.freeze([])
  }

  const rawUpdate = event.attributes.update
  if (typeof rawUpdate !== "string" || rawUpdate.length === 0) {
    return Object.freeze([])
  }

  const parsed = parseJsonObject(rawUpdate)
  const text = extractAcpContentText(parsed?.content)
  if (text === undefined) {
    return Object.freeze([])
  }

  if (
    state.pendingChunk !== undefined &&
    state.pendingChunk.kind === kind &&
    state.pendingChunk.spanId === event.spanId
  ) {
    state.pendingChunk.text += text
    return Object.freeze([])
  }

  const flushed = flushRunChunk(state)
  state.pendingChunk = {
    kind,
    ...(event.parentSpanId === undefined ? {} : { parentSpanId: event.parentSpanId }),
    runId: event.runId,
    spanId: event.spanId,
    text,
    timestamp: safeTimestamp(event.timestamp),
  }

  return Object.freeze(flushed === undefined ? [] : [flushed])
}

function convertSpanStart(
  state: RunState,
  event: Extract<AmlTraceEvent, { readonly type: "span.start" }>,
  includeComponents: boolean,
  contentPolicy: ResolvedTraceContentPolicy
): NormalizedTraceEvent | undefined {
  if (!includeComponents && (event.kind === "component" || event.kind === "include")) {
    return undefined
  }

  if (event.kind === "agent" && event.name === "agent.session") {
    const agent = readStringAttr(event.attributes, "name")
    const provider = readStringAttr(event.attributes, "provider")
    const model = readStringAttr(event.attributes, "model")
    state.sessions.set(event.spanId, {
      ...(agent === undefined ? {} : { agent }),
      ...(model === undefined ? {} : { model }),
      ...(provider === undefined ? {} : { provider }),
    })
  } else if (event.kind === "agent" && event.name === "agent.turn" && event.parentSpanId !== undefined) {
    state.turnSessions.set(event.spanId, event.parentSpanId)
  }

  const eventName = spanEventName(event.kind, event.name, "start")
  const attribution = resolveAttribution(state, event.spanId, event.parentSpanId)
  const agent = (event.kind === "agent" ? readStringAttr(event.attributes, "name") : undefined) ?? attribution?.agent
  const provider = readStringAttr(event.attributes, "provider") ?? attribution?.provider
  const model = readStringAttr(event.attributes, "model") ?? attribution?.model
  let target: string | undefined
  let input: string | undefined
  let content: string | undefined

  if (event.kind === "tool") {
    const rawInput = contentPolicy.tools ? readStringAttr(event.attributes, "input") : undefined
    if (rawInput !== undefined) {
      input = rawInput
      const parsedInput = parseJsonObject(rawInput)
      target = parsedInput === undefined ? undefined : readTargetFromRecord(parsedInput)
      if (target !== undefined) state.activeToolTargets.set(event.spanId, target)
    }
  } else {
    target = readStringAttr(event.attributes, "path") ?? readStringAttr(event.attributes, "command")
    content = contentPolicy.prompts ? readStringAttr(event.attributes, "prompt") : undefined
  }

  const attributes = filterAttributes(event.attributes, [
    "input",
    "model",
    "prompt",
    "provider",
    ...(event.kind === "agent" ? ["name"] : []),
  ])
  const ts = safeTimestamp(event.timestamp)

  return freezeEvent({
    ...(agent === undefined ? {} : { agent }),
    ...(attributes === undefined ? {} : { attributes }),
    ...(content === undefined ? {} : { content }),
    event: eventName,
    ...(input === undefined ? {} : { input }),
    isoTime: formatIso(ts),
    kind: event.kind,
    level: "info",
    message: buildMessage(eventName, {
      agent,
      model,
      name: shouldIncludeNameInMessage(event.kind, event.name) ? event.name : undefined,
      provider,
      target,
    }),
    ...(model === undefined ? {} : { model }),
    name: event.name,
    ...(event.parentSpanId === undefined ? {} : { parentSpanId: event.parentSpanId }),
    ...(provider === undefined ? {} : { provider }),
    runId: event.runId,
    spanId: event.spanId,
    ...(target === undefined ? {} : { target }),
    timestamp: ts,
  })
}

function convertSpanEnd(
  state: RunState,
  event: Extract<AmlTraceEvent, { readonly type: "span.end" }>,
  includeComponents: boolean,
  contentPolicy: ResolvedTraceContentPolicy
): NormalizedTraceEvent | undefined {
  if (!includeComponents && (event.kind === "component" || event.kind === "include")) {
    return undefined
  }

  const eventName = spanEventName(event.kind, event.name, "end")
  const attribution = resolveAttribution(state, event.spanId, event.parentSpanId)
  const parsedUsage = parseProviderUsage(event.attributes.usage)
  const agent = (event.kind === "agent" ? readStringAttr(event.attributes, "name") : undefined) ?? attribution?.agent
  const provider = readStringAttr(event.attributes, "provider") ?? attribution?.provider
  const model = parsedUsage?.model ?? readStringAttr(event.attributes, "model") ?? attribution?.model
  const target =
    event.kind === "tool"
      ? state.activeToolTargets.get(event.spanId)
      : (readStringAttr(event.attributes, "path") ?? readStringAttr(event.attributes, "command"))

  if (event.kind === "tool") {
    state.activeToolTargets.delete(event.spanId)
  }

  const level: TraceLogLevel = event.status === "error" ? "error" : "info"
  const errorMessage = contentPolicy.anyEnabled ? readStringAttr(event.attributes, "error.message") : undefined
  const errorType = readStringAttr(event.attributes, "error.type")
  const error = event.status === "error" ? truncate(errorMessage ?? errorType ?? "error", MAX_ERROR_LENGTH) : undefined
  const durationMs = roundDurationMs(event.durationMs)

  let output: string | undefined
  let content: string | undefined
  if (event.kind === "tool") {
    output = contentPolicy.tools ? readStringAttr(event.attributes, "output") : undefined
  } else if (event.kind === "system") {
    content = contentPolicy.prompts ? readStringAttr(event.attributes, "content") : undefined
  } else if (event.kind === "agent") {
    content = contentPolicy.messages ? readStringAttr(event.attributes, "output") : undefined
  }

  const attributes = filterAttributes(event.attributes, [
    "content",
    "error.message",
    "model",
    "output",
    "prompt",
    "provider",
    "system",
    "usage",
    ...(event.kind === "agent" ? ["name"] : []),
  ])
  const ts = safeTimestamp(event.timestamp)

  return freezeEvent({
    ...(agent === undefined ? {} : { agent }),
    ...(attributes === undefined ? {} : { attributes }),
    ...(content === undefined ? {} : { content }),
    durationMs,
    ...(error === undefined ? {} : { error }),
    event: eventName,
    isoTime: formatIso(ts),
    kind: event.kind,
    level,
    message: buildMessage(eventName, {
      agent,
      durationMs,
      error,
      model,
      name: shouldIncludeNameInMessage(event.kind, event.name) ? event.name : undefined,
      provider,
      status: event.status,
      target,
      usage: parsedUsage?.usage,
    }),
    ...(model === undefined ? {} : { model }),
    name: event.name,
    ...(output === undefined ? {} : { output }),
    ...(event.parentSpanId === undefined ? {} : { parentSpanId: event.parentSpanId }),
    ...(provider === undefined ? {} : { provider }),
    runId: event.runId,
    spanId: event.spanId,
    status: event.status,
    ...(target === undefined ? {} : { target }),
    timestamp: ts,
    ...(parsedUsage === undefined ? {} : { usage: parsedUsage.usage }),
  })
}

function convertPointEvent(
  state: RunState,
  event: Extract<AmlTraceEvent, { readonly type: "event" }>,
  contentPolicy: ResolvedTraceContentPolicy
): readonly NormalizedTraceEvent[] {
  const ts = safeTimestamp(event.timestamp)

  if (event.name === "acp.session.update") {
    return convertAcpSessionUpdate(state, event, ts, contentPolicy)
  }

  if (event.name === "acp.session.created") {
    const activeModel = readStringAttr(event.attributes, "model")
    if (activeModel !== undefined) {
      const existing = state.sessions.get(event.spanId)
      state.sessions.set(event.spanId, {
        ...existing,
        model: activeModel,
      })
    }
  }

  const attribution = resolveAttribution(state, event.spanId, event.parentSpanId)

  if (event.name === "acp.session.prompt.completed") {
    const parsedUsage = parseProviderUsage(event.attributes.usage)
    const model = parsedUsage?.model ?? attribution?.model
    const stopReason = readStringAttr(event.attributes, "stopReason")
    const attributes = filterAttributes(event.attributes, ["usage"])
    return [
      freezeEvent({
        ...(attribution?.agent === undefined ? {} : { agent: attribution.agent }),
        ...(attributes === undefined ? {} : { attributes }),
        event: "acp.prompt.completed",
        isoTime: formatIso(ts),
        kind: "acp",
        level: "info",
        message: buildMessage("acp.prompt.completed", {
          agent: attribution?.agent,
          model,
          provider: attribution?.provider,
          target: stopReason,
          usage: parsedUsage?.usage,
        }),
        ...(model === undefined ? {} : { model }),
        name: "acp.prompt.completed",
        ...(event.parentSpanId === undefined ? {} : { parentSpanId: event.parentSpanId }),
        ...(attribution?.provider === undefined ? {} : { provider: attribution.provider }),
        runId: event.runId,
        spanId: event.spanId,
        timestamp: ts,
        ...(parsedUsage === undefined ? {} : { usage: parsedUsage.usage }),
      }),
    ]
  }

  if (event.name === "acp.session.prompt.submitted") {
    const content = contentPolicy.prompts ? readStringAttr(event.attributes, "prompt") : undefined
    const attributes = filterAttributes(event.attributes, ["prompt"])
    return [
      freezeEvent({
        ...(attribution?.agent === undefined ? {} : { agent: attribution.agent }),
        ...(attributes === undefined ? {} : { attributes }),
        ...(content === undefined ? {} : { content }),
        event: "acp.prompt.submitted",
        isoTime: formatIso(ts),
        kind: "acp",
        level: "info",
        message: buildMessage("acp.prompt.submitted", {
          agent: attribution?.agent,
          model: attribution?.model,
          provider: attribution?.provider,
        }),
        ...(attribution?.model === undefined ? {} : { model: attribution.model }),
        name: "acp.prompt.submitted",
        ...(event.parentSpanId === undefined ? {} : { parentSpanId: event.parentSpanId }),
        ...(attribution?.provider === undefined ? {} : { provider: attribution.provider }),
        runId: event.runId,
        spanId: event.spanId,
        timestamp: ts,
      }),
    ]
  }

  if (event.name === "sandbox.process") {
    const processState = readStringAttr(event.attributes, "state")
    const exitCode = typeof event.attributes.exitCode === "number" ? event.attributes.exitCode : undefined
    const command = contentPolicy.tools ? readStringAttr(event.attributes, "command") : undefined
    const attributes = filterAttributes(event.attributes, contentPolicy.tools ? [] : ["command"])
    const extraMeta = [
      ...(processState === undefined ? [] : [`state=${processState}`]),
      ...(exitCode === undefined ? [] : [`exit=${exitCode}`]),
    ]
    return [
      freezeEvent({
        ...(attribution?.agent === undefined ? {} : { agent: attribution.agent }),
        ...(attributes === undefined ? {} : { attributes }),
        event: "sandbox.process",
        isoTime: formatIso(ts),
        kind: "sandbox",
        level: processState === "wait_failed" ? "error" : "info",
        message: buildMessage("sandbox.process", {
          agent: attribution?.agent,
          extra: extraMeta,
          model: attribution?.model,
          provider: attribution?.provider,
          target: command,
        }),
        ...(attribution?.model === undefined ? {} : { model: attribution.model }),
        name: "sandbox.process",
        ...(event.parentSpanId === undefined ? {} : { parentSpanId: event.parentSpanId }),
        ...(attribution?.provider === undefined ? {} : { provider: attribution.provider }),
        runId: event.runId,
        spanId: event.spanId,
        ...(command === undefined ? {} : { target: command }),
        timestamp: ts,
      }),
    ]
  }

  if (event.name === "agent.output") {
    const outputStatus = readStringAttr(event.attributes, "status")
    const attributes = filterAttributes(event.attributes, [])
    return [
      freezeEvent({
        ...(attribution?.agent === undefined ? {} : { agent: attribution.agent }),
        ...(attributes === undefined ? {} : { attributes }),
        event: "agent.output",
        isoTime: formatIso(ts),
        kind: "agent",
        level: "info",
        message: buildMessage("agent.output", {
          agent: attribution?.agent,
          extra: outputStatus === undefined ? [] : [`status=${outputStatus}`],
          model: attribution?.model,
          provider: attribution?.provider,
        }),
        ...(attribution?.model === undefined ? {} : { model: attribution.model }),
        name: "agent.output",
        ...(event.parentSpanId === undefined ? {} : { parentSpanId: event.parentSpanId }),
        ...(attribution?.provider === undefined ? {} : { provider: attribution.provider }),
        runId: event.runId,
        spanId: event.spanId,
        timestamp: ts,
      }),
    ]
  }

  const kind: AmlTraceSpanKind | "acp" = event.name.startsWith("acp.")
    ? "acp"
    : event.name.startsWith("loop.")
      ? "loop"
      : event.name === "capability.tool"
        ? "tool"
        : event.name === "capability.skill"
          ? "skill"
          : "agent"
  const target = readStringAttr(event.attributes, "name")
  const attributes = filterAttributes(event.attributes, event.name === "acp.session.created" ? ["model"] : [])

  return [
    freezeEvent({
      ...(attribution?.agent === undefined ? {} : { agent: attribution.agent }),
      ...(attributes === undefined ? {} : { attributes }),
      event: event.name,
      isoTime: formatIso(ts),
      kind,
      level: "info",
      message: buildMessage(event.name, {
        agent: attribution?.agent,
        model: attribution?.model,
        provider: attribution?.provider,
        target,
      }),
      ...(attribution?.model === undefined ? {} : { model: attribution.model }),
      name: event.name,
      ...(event.parentSpanId === undefined ? {} : { parentSpanId: event.parentSpanId }),
      ...(attribution?.provider === undefined ? {} : { provider: attribution.provider }),
      runId: event.runId,
      spanId: event.spanId,
      ...(target === undefined ? {} : { target }),
      timestamp: ts,
    }),
  ]
}

function convertAcpSessionUpdate(
  state: RunState,
  event: Extract<AmlTraceEvent, { readonly type: "event" }>,
  ts: number,
  contentPolicy: ResolvedTraceContentPolicy
): readonly NormalizedTraceEvent[] {
  const sessionUpdate = readStringAttr(event.attributes, "sessionUpdate") ?? ""
  if (DROPPED_ACP_UPDATES.has(sessionUpdate)) {
    return []
  }

  if (sessionUpdate === "tool_call" || sessionUpdate === "tool_call_update") {
    return convertAcpToolCall(state, event, sessionUpdate, ts, contentPolicy)
  }

  const attribution = resolveAttribution(state, event.spanId, event.parentSpanId)
  const content = contentPolicy.messages ? readStringAttr(event.attributes, "update") : undefined
  const attributes = filterAttributes(event.attributes, ["sessionUpdate", "update"])
  const eventName = sessionUpdate.length > 0 ? `acp.${sessionUpdate}` : "acp.session.update"

  return [
    freezeEvent({
      ...(attribution?.agent === undefined ? {} : { agent: attribution.agent }),
      ...(attributes === undefined ? {} : { attributes }),
      ...(content === undefined ? {} : { content }),
      event: eventName,
      isoTime: formatIso(ts),
      kind: "acp",
      level: "info",
      message: buildMessage(eventName, {
        agent: attribution?.agent,
        model: attribution?.model,
        provider: attribution?.provider,
      }),
      ...(attribution?.model === undefined ? {} : { model: attribution.model }),
      name: sessionUpdate || "session.update",
      ...(event.parentSpanId === undefined ? {} : { parentSpanId: event.parentSpanId }),
      ...(attribution?.provider === undefined ? {} : { provider: attribution.provider }),
      runId: event.runId,
      spanId: event.spanId,
      timestamp: ts,
    }),
  ]
}

function convertAcpToolCall(
  state: RunState,
  event: Extract<AmlTraceEvent, { readonly type: "event" }>,
  sessionUpdate: "tool_call" | "tool_call_update",
  ts: number,
  contentPolicy: ResolvedTraceContentPolicy
): readonly NormalizedTraceEvent[] {
  const attribution = resolveAttribution(state, event.spanId, event.parentSpanId)
  const rawUpdate = contentPolicy.tools ? readStringAttr(event.attributes, "update") : undefined
  const parsed = rawUpdate === undefined ? undefined : parseJsonObject(rawUpdate)

  const callId = readNonEmptyString(parsed?.toolCallId) ?? readStringAttr(event.attributes, "toolCallId")
  const status = readNonEmptyString(parsed?.status) ?? readStringAttr(event.attributes, "status")
  const existing = callId === undefined ? undefined : state.pendingToolCalls.get(callId)

  // Preserve the initial tool name over completion titles (e.g. OpenCode sets
  // `title` to the shell command on `tool_call_update` while omitting `name`).
  const toolName =
    readNonEmptyString(parsed?.toolName) ??
    readNonEmptyString(parsed?.name) ??
    readStringAttr(event.attributes, "toolName") ??
    existing?.toolName ??
    readNonEmptyString(parsed?.kind) ??
    readNonEmptyString(parsed?.title) ??
    "tool"

  // Without tool content capture, correlate lifecycle using metadata-only
  // `toolCallId` and `status` without exposing targets, inputs, or outputs.
  if (parsed === undefined) {
    const isTerminal = status === "completed" || status === "failed"
    if (isTerminal) {
      const startedAt = existing?.startedAt ?? ts
      const durationMs = roundDurationMs(Math.max(0, ts - startedAt))
      if (callId !== undefined) state.pendingToolCalls.delete(callId)
      const outcome: "error" | "ok" = status === "failed" ? "error" : "ok"

      return [
        freezeEvent({
          ...(attribution?.agent === undefined ? {} : { agent: attribution.agent }),
          durationMs,
          ...(outcome === "error" ? { error: "failed" } : {}),
          event: "acp.tool.end",
          isoTime: formatIso(ts),
          kind: "acp",
          level: outcome === "error" ? "error" : "info",
          message: buildMessage("acp.tool.end", {
            agent: attribution?.agent,
            durationMs,
            model: attribution?.model,
            name: toolName,
            provider: attribution?.provider,
            status: outcome,
          }),
          ...(attribution?.model === undefined ? {} : { model: attribution.model }),
          name: toolName,
          ...(event.parentSpanId === undefined ? {} : { parentSpanId: event.parentSpanId }),
          ...(attribution?.provider === undefined ? {} : { provider: attribution.provider }),
          runId: event.runId,
          spanId: event.spanId,
          status: outcome,
          timestamp: ts,
          ...(callId === undefined ? {} : { toolCallId: callId }),
        }),
      ]
    }

    if (sessionUpdate !== "tool_call" && existing?.startedEmitted === true) {
      return []
    }

    if (callId !== undefined) {
      if (existing?.startedEmitted) return []
      state.pendingToolCalls.set(callId, {
        ...(event.parentSpanId === undefined ? {} : { parentSpanId: event.parentSpanId }),
        spanId: event.spanId,
        startedAt: existing?.startedAt ?? ts,
        startedEmitted: true,
        toolName,
      })
    } else if (sessionUpdate !== "tool_call") {
      return []
    }

    return [
      freezeEvent({
        ...(attribution?.agent === undefined ? {} : { agent: attribution.agent }),
        event: "acp.tool.start",
        isoTime: formatIso(ts),
        kind: "acp",
        level: "info",
        message: buildMessage("acp.tool.start", {
          agent: attribution?.agent,
          model: attribution?.model,
          name: toolName,
          provider: attribution?.provider,
        }),
        ...(attribution?.model === undefined ? {} : { model: attribution.model }),
        name: toolName,
        ...(event.parentSpanId === undefined ? {} : { parentSpanId: event.parentSpanId }),
        ...(attribution?.provider === undefined ? {} : { provider: attribution.provider }),
        runId: event.runId,
        spanId: event.spanId,
        timestamp: ts,
        ...(callId === undefined ? {} : { toolCallId: callId }),
      }),
    ]
  }

  const detectedTarget = extractAcpTarget(parsed, toolName)
  const target = detectedTarget ?? existing?.target
  const rawInputObject =
    isRecord(parsed.rawInput) && Object.keys(parsed.rawInput).length > 0 ? parsed.rawInput : undefined
  const isTerminal = status === "completed" || status === "failed"

  if (!isTerminal) {
    const pending: PendingToolCall = existing ?? {
      ...(event.parentSpanId === undefined ? {} : { parentSpanId: event.parentSpanId }),
      spanId: event.spanId,
      startedAt: ts,
      startedEmitted: false,
      toolName,
    }
    pending.toolName = toolName
    if (target !== undefined) pending.target = target
    if (rawInputObject !== undefined) pending.rawInput = rawInputObject
    if (callId !== undefined) state.pendingToolCalls.set(callId, pending)

    // OpenCode sends an initial `pending` update with empty `rawInput: {}` and
    // `locations: []`, followed by `in_progress` carrying the real path/command.
    // Defer emitting `acp.tool.start` until target or input is available.
    if (
      pending.startedEmitted ||
      (status === "pending" && pending.target === undefined && pending.rawInput === undefined)
    ) {
      return []
    }

    pending.startedEmitted = true
    const input = pending.rawInput === undefined ? undefined : JSON.stringify(pending.rawInput)
    return [
      freezeEvent({
        ...(attribution?.agent === undefined ? {} : { agent: attribution.agent }),
        event: "acp.tool.start",
        ...(input === undefined ? {} : { input }),
        isoTime: formatIso(ts),
        kind: "acp",
        level: "info",
        message: buildMessage("acp.tool.start", {
          agent: attribution?.agent,
          model: attribution?.model,
          name: pending.toolName,
          provider: attribution?.provider,
          target: pending.target,
        }),
        ...(attribution?.model === undefined ? {} : { model: attribution.model }),
        name: pending.toolName,
        ...(event.parentSpanId === undefined ? {} : { parentSpanId: event.parentSpanId }),
        ...(attribution?.provider === undefined ? {} : { provider: attribution.provider }),
        runId: event.runId,
        spanId: event.spanId,
        ...(pending.target === undefined ? {} : { target: pending.target }),
        timestamp: ts,
        ...(callId === undefined ? {} : { toolCallId: callId }),
      }),
    ]
  }

  const startedAt = existing?.startedAt ?? ts
  const durationMs = roundDurationMs(Math.max(0, ts - startedAt))
  if (callId !== undefined) state.pendingToolCalls.delete(callId)

  const outputText = extractAcpContentText(parsed.content)
  const rawOutputError = isRecord(parsed.rawOutput)
    ? (readNonEmptyString(parsed.rawOutput.error) ??
      readNonEmptyString(parsed.rawOutput.errorMessage) ??
      readNonEmptyString(parsed.rawOutput.message))
    : undefined
  const output =
    outputText ??
    rawOutputError ??
    (isRecord(parsed.rawOutput) && Object.keys(parsed.rawOutput).length > 0
      ? JSON.stringify(parsed.rawOutput)
      : undefined)
  const error =
    status === "failed"
      ? truncate(rawOutputError ?? outputText?.split("\n")[0] ?? "failed", MAX_ERROR_LENGTH)
      : undefined
  const outcome: "error" | "ok" = status === "failed" ? "error" : "ok"
  const finalInput =
    !existing?.startedEmitted && (rawInputObject ?? existing?.rawInput) !== undefined
      ? JSON.stringify(rawInputObject ?? existing?.rawInput)
      : undefined

  return [
    freezeEvent({
      ...(attribution?.agent === undefined ? {} : { agent: attribution.agent }),
      durationMs,
      ...(error === undefined ? {} : { error }),
      event: "acp.tool.end",
      ...(finalInput === undefined ? {} : { input: finalInput }),
      isoTime: formatIso(ts),
      kind: "acp",
      level: outcome === "error" ? "error" : "info",
      message: buildMessage("acp.tool.end", {
        agent: attribution?.agent,
        durationMs,
        error,
        model: attribution?.model,
        name: toolName,
        provider: attribution?.provider,
        status: outcome,
        target,
      }),
      ...(attribution?.model === undefined ? {} : { model: attribution.model }),
      name: toolName,
      ...(output === undefined ? {} : { output }),
      ...(event.parentSpanId === undefined ? {} : { parentSpanId: event.parentSpanId }),
      ...(attribution?.provider === undefined ? {} : { provider: attribution.provider }),
      runId: event.runId,
      spanId: event.spanId,
      status: outcome,
      ...(target === undefined ? {} : { target }),
      timestamp: ts,
      ...(callId === undefined ? {} : { toolCallId: callId }),
    }),
  ]
}

function resolveAttribution(
  state: RunState,
  spanId: string,
  parentSpanId: string | undefined
): SessionInfo | undefined {
  const direct = state.sessions.get(spanId)
  if (direct !== undefined) return direct
  if (parentSpanId !== undefined) {
    const parent = state.sessions.get(parentSpanId)
    if (parent !== undefined) return parent
  }
  const sessionId =
    state.turnSessions.get(spanId) ?? (parentSpanId === undefined ? undefined : state.turnSessions.get(parentSpanId))
  return sessionId === undefined ? undefined : state.sessions.get(sessionId)
}

function spanEventName(kind: AmlTraceSpanKind, name: string, edge: "end" | "start"): string {
  if (name.startsWith(`${kind}.`)) {
    return `${name}.${edge}`
  }

  return `${kind}.${edge}`
}

function shouldIncludeNameInMessage(kind: AmlTraceSpanKind, name: string): boolean {
  if (name.startsWith(`${kind}.`)) return false
  if (kind === "evaluation" && name === "evaluate") return false
  if (kind === "agent" && name === "Agent") return false
  return name.toLowerCase() !== kind.toLowerCase()
}

function buildMessage(
  eventName: string,
  parts: {
    readonly agent?: string | undefined
    readonly durationMs?: number | undefined
    readonly error?: string | undefined
    readonly extra?: readonly string[] | undefined
    readonly model?: string | undefined
    readonly name?: string | undefined
    readonly provider?: string | undefined
    readonly status?: "error" | "ok" | undefined
    readonly target?: string | undefined
    readonly usage?: TraceTokenUsage | undefined
  }
): string {
  const tokens: string[] = [eventName]
  if (parts.name !== undefined) tokens.push(parts.name)
  if (parts.target !== undefined) tokens.push(formatInlineValue(flattenWhitespace(parts.target)))
  if (parts.agent !== undefined) tokens.push(`agent=${formatInlineValue(parts.agent)}`)
  if (parts.provider !== undefined) tokens.push(`provider=${formatInlineValue(parts.provider)}`)
  if (parts.model !== undefined) tokens.push(`model=${formatInlineValue(parts.model)}`)
  if (parts.extra !== undefined) tokens.push(...parts.extra)
  if (parts.status !== undefined) tokens.push(`status=${parts.status}`)
  if (parts.durationMs !== undefined) {
    tokens.push(
      `duration=${parts.durationMs < 10 ? `${parts.durationMs.toFixed(1)}ms` : `${Math.round(parts.durationMs)}ms`}`
    )
  }
  if (parts.usage !== undefined) {
    tokens.push(`in=${parts.usage.inputTokens}`, `out=${parts.usage.outputTokens}`)
    if (parts.usage.cachedReadTokens > 0) {
      tokens.push(`cached=${parts.usage.cachedReadTokens}`)
    }
    tokens.push(`total=${parts.usage.totalTokens}`)
  }
  if (parts.error !== undefined) tokens.push(`error=${JSON.stringify(flattenWhitespace(parts.error))}`)
  return tokens.join(" ")
}

function extractAcpTarget(update: Readonly<Record<string, unknown>>, toolName: string): string | undefined {
  // Prefer explicit `rawInput` command/path/url/pattern first so shell tools
  // report the command rather than a generic working-directory location.
  if (isRecord(update.rawInput)) {
    const fromInput = readTargetFromRecord(update.rawInput)
    if (fromInput !== undefined) return fromInput
  }

  // For shell/bash/execute tools, a non-generic title often holds the command.
  const title = readNonEmptyString(update.title)
  const nonGenericTitle =
    title !== undefined && title.toLowerCase() !== toolName.toLowerCase()
      ? truncate(flattenWhitespace(title), MAX_TARGET_LENGTH)
      : undefined
  if (nonGenericTitle !== undefined && (toolName === "shell" || toolName === "bash")) {
    return nonGenericTitle
  }

  if (Array.isArray(update.locations)) {
    const paths: string[] = []
    for (const location of update.locations) {
      if (isRecord(location)) {
        const filePath = readNonEmptyString(location.path)
        if (filePath !== undefined) paths.push(filePath)
      }
    }
    if (paths.length > 0) {
      return truncate(paths.join(", "), MAX_TARGET_LENGTH)
    }
  }

  return nonGenericTitle
}

function readTargetFromRecord(record: Readonly<Record<string, unknown>>): string | undefined {
  for (const key of TARGET_INPUT_KEYS) {
    const value = readNonEmptyString(record[key])
    if (value !== undefined) {
      return truncate(flattenWhitespace(value), MAX_TARGET_LENGTH)
    }
  }
  return undefined
}

function extractAcpContentText(content: unknown): string | undefined {
  if (typeof content === "string") {
    return content.length > 0 ? content : undefined
  }
  if (isRecord(content)) {
    if (typeof content.text === "string" && content.text.length > 0) {
      return content.text
    }
    if (isRecord(content.content) && typeof content.content.text === "string" && content.content.text.length > 0) {
      return content.content.text
    }
    return undefined
  }
  if (Array.isArray(content)) {
    const parts: string[] = []
    for (const item of content) {
      const text = extractAcpContentText(item)
      if (text !== undefined) parts.push(text)
    }
    return parts.length > 0 ? parts.join("\n") : undefined
  }
  return undefined
}

function filterAttributes(
  attributes: Readonly<Record<string, AmlTraceAttribute>>,
  omitKeys: readonly string[]
): Readonly<Record<string, AmlTraceAttribute>> | undefined {
  const omitted = new Set(omitKeys)
  const result: Record<string, AmlTraceAttribute> = {}
  let count = 0

  for (const [key, value] of Object.entries(attributes)) {
    if (omitted.has(key)) continue
    result[key] = value
    count += 1
  }

  return count === 0 ? undefined : Object.freeze(result)
}

function parseJsonObject(raw: string): Readonly<Record<string, unknown>> | undefined {
  const trimmed = raw.trim()
  if (trimmed.length === 0) return undefined
  try {
    const parsed: unknown = JSON.parse(trimmed)
    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

function readOptionalBoolean(value: unknown, label: string): boolean {
  if (value === undefined) return false
  if (typeof value !== "boolean") {
    throw new TypeError(`${label} must be a boolean`)
  }
  return value
}

function readStringAttr(attributes: Readonly<Record<string, AmlTraceAttribute>>, key: string): string | undefined {
  return readNonEmptyString(attributes[key])
}

function readNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function safeTimestamp(value: number): number {
  return Number.isFinite(value) ? value : Date.now()
}

function roundDurationMs(durationMs: number): number {
  return Math.round(Math.max(0, durationMs) * 100) / 100
}

function formatIso(timestamp: number): string {
  return new Date(timestamp).toISOString()
}

function flattenWhitespace(value: string): string {
  return value.replaceAll(/\s+/gu, " ").trim()
}

function formatInlineValue(value: string): string {
  return /[\s"=]/u.test(value) ? JSON.stringify(value) : value
}

function truncate(value: string, maxLength: number): string {
  const trimmed = value.trim()
  return trimmed.length <= maxLength ? trimmed : `${trimmed.slice(0, maxLength - 3)}...`
}

function freezeEvent(event: NormalizedTraceEvent): NormalizedTraceEvent {
  return Object.freeze(event)
}
