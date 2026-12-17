import {
  PROTOCOL_VERSION,
  client,
  methods,
  ndJsonStream,
  type ActiveSession,
  type ClientConnection,
  type McpServer,
  type PermissionOptionKind,
  type RequestPermissionResponse,
  type SessionConfigOption,
  type StopReason,
} from "@agentclientprotocol/sdk/unstable"

import { AcpAgentError, type AcpAgentAttempt } from "./acp-agent-error.js"
import type { AgentExecutionContext } from "./agent-execution-context.js"
import { agentObservabilityServices, type AgentObservabilityServices } from "./agent-observability-services.js"
import type { AgentProviderSession, AgentProviderTurn } from "./agent-provider-session.js"
import type { AgentResponse } from "./agent-response.js"
import type { SandboxProcess } from "../sandbox/sandbox-runtime.js"

export interface AcpSessionOpenInput {
  readonly authenticationMethodId?: string
  readonly configuration?: readonly AcpSessionConfiguration[]
  readonly cwd: string
  readonly initialPromptPrefix?: string
  readonly mcpServers?: readonly McpServer[]
  readonly observability: AgentObservabilityServices
  readonly permissionPolicy?: AcpPermissionPolicy
  readonly process: Readonly<SandboxProcess>
  readonly sessionMeta?: Readonly<Record<string, unknown>>
  readonly signal: AbortSignal
  readonly structuredOutput?: AcpStructuredOutputController
  readonly structuredOutputInstruction?: string
  readonly transformText?: AcpSessionTextTransform
}

/**
 * Non-interactive response AML selects for ACP permission requests.
 *
 * Agent profiles choose this workflow policy. Sandbox access and isolation
 * remain the security boundary for native Agent operations.
 */
export type AcpPermissionPolicy = PermissionOptionKind

/**
 * One requested ACP session option matched by stable id or semantic category.
 */
export type AcpSessionConfiguration =
  | {
      /** Semantic ACP option category selected when ids vary by implementation. */
      readonly category: string

      /** Excludes id-based matching from the category branch. */
      readonly id?: never

      /** Boolean value or advertised selection id applied to the option. */
      readonly value: boolean | string
    }
  | {
      /** Excludes category-based matching from the id branch. */
      readonly category?: never

      /** Stable ACP session option id to configure. */
      readonly id: string

      /** Boolean value or advertised selection id applied to the option. */
      readonly value: boolean | string
    }

/**
 * Invocation bridge used only on the authored structured-output turn.
 */
export interface AcpStructuredOutputController {
  readonly instruction: string
  beginStructuredTurn(): void
  hasStructuredResult(): boolean
  structuredResult(): unknown
}

/**
 * Agent-profile hook for removing protocol-visible adapter prelude text.
 */
export type AcpSessionTextTransform = (text: string, session: ActiveSession) => string

/**
 * Opens and drives one ACP session over a provider-neutral process handle.
 *
 * Agent profiles configure and launch the process. This function owns only the
 * shared ACP initialization, prompting, cancellation, streaming, and cleanup.
 */
export async function openAcpSession(input: Readonly<AcpSessionOpenInput>): Promise<AgentProviderSession> {
  const observability = input.observability
  const sessionTrace = observability.currentTrace()
  let connection: ClientConnection | undefined
  let stderr: Promise<string> | undefined

  try {
    // From this point onward the ACP boundary owns the already-started process.
    // Even a pre-aborted signal must pass through the same termination path.
    input.signal.throwIfAborted()
    stderr = drainStderr(input.process.stderr)
    const app = client({ name: "aml" }).onRequest(
      methods.client.session.requestPermission,
      ({ params }): RequestPermissionResponse => {
        const policy = input.permissionPolicy ?? "reject_once"
        const selected =
          params.options.find(option => option.kind === policy) ??
          params.options.find(option => option.kind === permissionFallback(policy))

        return selected === undefined
          ? { outcome: { outcome: "cancelled" } }
          : { outcome: { optionId: selected.optionId, outcome: "selected" } }
      }
    )
    connection = app.connect(ndJsonStream(input.process.stdin, input.process.stdout))
    const initialized = await connection.agent.request(
      methods.agent.initialize,
      {
        clientCapabilities: {},
        clientInfo: {
          name: "aml",
          title: "Agent Markup Language",
          version: "0.0.0",
        },
        protocolVersion: PROTOCOL_VERSION,
      },
      { cancellationSignal: input.signal }
    )
    validateMcpCapabilities(initialized.agentCapabilities?.mcpCapabilities, input.mcpServers ?? [])

    if (input.authenticationMethodId !== undefined) {
      await connection.agent.request(
        methods.agent.authenticate,
        { methodId: input.authenticationMethodId },
        { cancellationSignal: input.signal }
      )
    }

    const session = await connection.agent
      .buildSession({
        ...(input.sessionMeta === undefined ? {} : { _meta: { ...input.sessionMeta } }),
        cwd: input.cwd,
        mcpServers: [...(input.mcpServers ?? [])],
      })
      .start({ cancellationSignal: input.signal })
    const availableOptions = await configureSession(connection, session, input.configuration ?? [], input.signal)
    const activeModel = resolveSessionModel(availableOptions)
    observability.event(sessionTrace, "acp.session.created", {
      ...(activeModel === undefined ? {} : { model: activeModel }),
      sessionId: session.sessionId,
    })
    if (activeModel !== undefined) {
      observability.addSpanEndAttributes(sessionTrace, { model: activeModel })
    }
    return new AcpProviderSession({
      connection,
      initialPromptPrefix: input.initialPromptPrefix,
      observability,
      process: input.process,
      session,
      stderr,
      structuredOutput: input.structuredOutput,
      structuredOutputInstruction: input.structuredOutputInstruction,
      transformText: input.transformText,
    })
  } catch (error) {
    connection?.close(error)
    await Promise.allSettled([input.process.kill(), input.process.wait(), ...(stderr === undefined ? [] : [stderr])])
    throw error
  }
}

interface AcpProviderSessionOptions {
  readonly connection: ClientConnection
  readonly initialPromptPrefix: string | undefined
  readonly observability: AgentObservabilityServices
  readonly process: Readonly<SandboxProcess>
  readonly session: ActiveSession
  readonly stderr: Promise<string>
  readonly structuredOutput: AcpStructuredOutputController | undefined
  readonly structuredOutputInstruction: string | undefined
  readonly transformText: AcpSessionTextTransform | undefined
}

class AcpProviderSession implements AgentProviderSession {
  readonly #connection: ClientConnection
  readonly #observability: AgentObservabilityServices
  readonly #process: Readonly<SandboxProcess>
  readonly #session: ActiveSession
  readonly #stderr: Promise<string>
  readonly #structuredOutput: AcpStructuredOutputController | undefined
  readonly #structuredOutputInstruction: string | undefined
  readonly #transformText: AcpSessionTextTransform | undefined
  #initialPromptPrefix: string | undefined
  #closePromise: Promise<void> | undefined

  constructor(options: Readonly<AcpProviderSessionOptions>) {
    this.#connection = options.connection
    this.#session = options.session
    this.#process = options.process
    this.#stderr = options.stderr
    this.#observability = options.observability
    this.#initialPromptPrefix = options.initialPromptPrefix
    this.#structuredOutput = options.structuredOutput
    this.#structuredOutputInstruction = options.structuredOutputInstruction
    this.#transformText = options.transformText
  }

  async runTurn(turn: Readonly<AgentProviderTurn>, context: AgentExecutionContext): Promise<AgentResponse> {
    const prefix = this.#initialPromptPrefix
    this.#initialPromptPrefix = undefined
    let prompt = prefix === undefined ? turn.prompt : `${prefix}\n\n${turn.prompt}`
    let structuredOutput: AcpStructuredOutputController | undefined
    let structuredOutputInstruction: string | undefined

    if (turn.output !== undefined) {
      structuredOutput = this.#structuredOutput

      if (structuredOutput === undefined) {
        throw new Error("ACP structured turn has no AML submission bridge")
      }

      structuredOutputInstruction = this.#structuredOutputInstruction ?? structuredOutput.instruction
      structuredOutput.beginStructuredTurn()
      prompt = `${prompt}\n\n${structuredOutputInstruction}`
    }

    const attempts: AcpAgentAttempt[] = []
    try {
      let response = await this.#runPrompt(prompt, context)
      attempts.push(response)
      context.signal.throwIfAborted()

      if (
        turn.output !== undefined &&
        structuredOutput !== undefined &&
        !structuredOutput.hasStructuredResult() &&
        response.stopReason === "end_turn"
      ) {
        // Some Agents finish their reasoning turn as text even though the result
        // Tool is available. Repair only normal completion: cancellation,
        // refusal, and exhausted provider limits must not trigger another prompt.
        response = await this.#runPrompt(
          structuredOutputReminder(structuredOutputInstruction ?? structuredOutput.instruction, turn.output.jsonSchema),
          context
        )
        attempts.push(response)
      }

      context.signal.throwIfAborted()
      const text = this.#transformText?.(response.text, this.#session) ?? response.text
      const preservesMessageText = text === response.text
      return Object.freeze({
        ...(preservesMessageText && response.messages !== undefined ? { messages: response.messages } : {}),
        ...(structuredOutput === undefined ? {} : { structured: structuredOutput.structuredResult() }),
        text,
      })
    } catch (cause) {
      // Cancellation keeps the caller's original reason. Other failures retain
      // completed work even when the repair itself fails at the protocol boundary.
      context.signal.throwIfAborted()
      throw new AcpAgentError(cause instanceof Error ? cause.message : "ACP Agent turn failed", {
        attempts: [...attempts, ...(cause instanceof AcpAgentError ? cause.attempts : [])],
        cause: cause instanceof AcpAgentError ? cause.cause : cause,
        sessionId: this.#session.sessionId,
      })
    }
  }

  async #runPrompt(prompt: string, context: AgentExecutionContext): Promise<AcpPromptResponse> {
    // A silent Agent process exit would otherwise leave nextUpdate() waiting
    // forever. Interrupt the consumer so it can preserve already received text.
    // Preserve stderr only for the failure surfaced to the caller.
    const exited = this.#process.wait().then(async result => {
      const stderr = await this.#stderr.catch(() => "")
      const detail = stderr.trim().length === 0 ? "" : `: ${stderr.trim()}`
      throw new Error(`ACP Agent process exited with code ${result.exitCode} during a turn${detail}`)
    })
    return await runAcpPromptResponse(this.#session, prompt, context, exited)
  }

  async abort(): Promise<void> {
    this.#observability.event(this.#observability.currentTrace(), "acp.session.cancel", {
      sessionId: this.#session.sessionId,
    })
    await this.#connection.agent.notify(methods.agent.session.cancel, {
      sessionId: this.#session.sessionId,
    })
  }

  async close(): Promise<void> {
    this.#closePromise ??= this.#close()
    await this.#closePromise
  }

  async #close(): Promise<void> {
    // Stop accepting session updates before process cleanup. dispose() and
    // connection.close() do not claim the underlying process has exited.
    this.#session.dispose()
    this.#connection.close()
    const errors: unknown[] = []

    try {
      await this.#process.kill()
    } catch (error) {
      errors.push(error)
    }

    // wait() may reject because kill() intentionally ended the process. The
    // turn already owns unexpected exit failures, so cleanup only adds stderr
    // drain failures to its result.
    const [, stderr] = await Promise.allSettled([this.#process.wait(), this.#stderr])
    if (stderr.status === "rejected") errors.push(stderr.reason)

    if (errors.length === 1) throw errors[0]
    if (errors.length > 1) throw new AggregateError(errors, "ACP session cleanup failed")
  }
}

function structuredOutputReminder(instruction: string, jsonSchema: Readonly<Record<string, unknown>>): string {
  return [
    "The previous turn ended without submitting a valid structured result.",
    instruction,
    "Call the structured-result Tool now. Do not continue the analysis or answer only with message text.",
    `The required result must match this JSON Schema:\n${JSON.stringify(jsonSchema, null, 2)}`,
  ].join("\n\n")
}

/**
 * Consumes one ACP prompt turn without dropping progress updates.
 *
 * ActiveSession has one ordered update queue. This function must remain its
 * only consumer for the turn: mixing readText() and nextUpdate() would split
 * messages between consumers and make trace order nondeterministic.
 */
export async function runAcpPrompt(
  session: Pick<ActiveSession, "nextUpdate" | "prompt" | "sessionId">,
  prompt: string,
  context: AgentExecutionContext
): Promise<string> {
  return (await runAcpPromptResponse(session, prompt, context)).text
}

/**
 * Consumes one ACP prompt turn and preserves bounded assistant messages.
 *
 * `text` always contains every streamed text chunk in protocol order. Message
 * fields are omitted if any text chunk lacks `messageId`, because that stream
 * does not provide enough information to separate assistant messages safely.
 * An optional process-exit rejection interrupts a silent stream while retaining
 * the text consumed before termination.
 */
export async function runAcpPromptResponse(
  session: Pick<ActiveSession, "nextUpdate" | "prompt" | "sessionId">,
  prompt: string,
  context: AgentExecutionContext,
  processExit?: Promise<never>
): Promise<AcpPromptResponse> {
  const observability = agentObservabilityServices(context)
  const trace = observability.currentTrace()
  observability.event(trace, "acp.session.prompt.submitted", { sessionId: session.sessionId }, { prompt })

  const completion = session.prompt(prompt, { cancellationSignal: context.signal }).then(
    response => ({ response }),
    error => ({ error })
  )
  let text = ""
  const boundedMessages = new Map<string, string>()
  let hasUnboundedText = false

  async function consumeResponse(): Promise<AcpPromptResponse> {
    let message = await session.nextUpdate()

    while (message.kind !== "stop") {
      const isToolUpdate =
        message.update.sessionUpdate === "tool_call" || message.update.sessionUpdate === "tool_call_update"
      const toolCallId =
        isToolUpdate && "toolCallId" in message.update && typeof message.update.toolCallId === "string"
          ? message.update.toolCallId
          : undefined
      const toolStatus =
        isToolUpdate && "status" in message.update && typeof message.update.status === "string"
          ? message.update.status
          : undefined

      observability.event(
        trace,
        "acp.session.update",
        {
          sessionId: message.notification.sessionId,
          sessionUpdate: message.update.sessionUpdate,
          ...(message.update.sessionUpdate === "tool_call" && typeof message.update.name === "string"
            ? { toolName: message.update.name }
            : {}),
          ...(toolCallId === undefined ? {} : { toolCallId }),
          ...(toolStatus === undefined ? {} : { status: toolStatus }),
        },
        observability.sensitiveAttribute("update", message.update)
      )

      if (message.update.sessionUpdate === "agent_message_chunk" && message.update.content.type === "text") {
        text += message.update.content.text

        if (typeof message.update.messageId === "string") {
          boundedMessages.set(
            message.update.messageId,
            `${boundedMessages.get(message.update.messageId) ?? ""}${message.update.content.text}`
          )
        } else {
          hasUnboundedText = true
        }
      }

      message = await session.nextUpdate()
    }

    // The SDK queues the same prompt completion as the terminal stop message.
    // Await the request promise so transport rejection keeps its original error.
    const outcome = await completion
    if ("error" in outcome) throw outcome.error
    const response = outcome.response

    const attributes = {
      ...(response.usage === undefined || response.usage === null ? {} : { usage: JSON.stringify(response.usage) }),
      sessionId: session.sessionId,
      stopReason: response.stopReason,
    }
    observability.event(trace, "acp.session.prompt.completed", attributes)
    observability.addSpanEndAttributes(trace, attributes)

    if (hasUnboundedText) return Object.freeze({ stopReason: response.stopReason, text })

    const messages = Object.freeze([...boundedMessages.values()])
    if (messages.length === 0) return Object.freeze({ stopReason: response.stopReason, text })

    return Object.freeze({ messages, stopReason: response.stopReason, text })
  }

  try {
    // Race once per prompt rather than adding a process-exit listener for every
    // streamed update. The session owner disposes the consumer during cleanup.
    const response = consumeResponse()
    return await (processExit === undefined ? response : Promise.race([response, processExit]))
  } catch (cause) {
    context.signal.throwIfAborted()
    throw new AcpAgentError(cause instanceof Error ? cause.message : "ACP Agent prompt failed", {
      attempts: [
        {
          ...(!hasUnboundedText && boundedMessages.size > 0 ? { messages: [...boundedMessages.values()] } : {}),
          text,
        },
      ],
      cause,
      sessionId: session.sessionId,
    })
  }
}

export type AcpPromptResponse = Readonly<AcpAgentAttempt & { stopReason: StopReason }>

async function configureSession(
  connection: ClientConnection,
  session: ActiveSession,
  requested: readonly AcpSessionConfiguration[],
  signal: AbortSignal
): Promise<readonly SessionConfigOption[]> {
  let available = session.newSessionResponse.configOptions ?? []

  for (const configuration of requested) {
    const option = available.find(candidate =>
      configuration.id === undefined ? candidate.category === configuration.category : candidate.id === configuration.id
    )
    const label = configuration.id === undefined ? `category "${configuration.category}"` : `id "${configuration.id}"`

    if (option === undefined) {
      throw new Error(`ACP Agent does not advertise requested session configuration ${label}`)
    }

    validateSessionConfigurationValue(option, configuration.value)
    const response = await connection.agent.request(
      methods.agent.session.setConfigOption,
      {
        configId: option.id,
        sessionId: session.sessionId,
        ...(typeof configuration.value === "boolean"
          ? { type: "boolean", value: configuration.value }
          : { value: configuration.value }),
      },
      { cancellationSignal: signal }
    )
    available = response.configOptions

    // A successful update must report the selected value. Do not continue on
    // a provider fallback after the caller requested an explicit option.
    const applied = available.find(candidate => candidate.id === option.id)
    if (applied?.currentValue !== configuration.value) {
      throw new Error(`ACP session configuration "${option.id}" did not apply value "${configuration.value}"`)
    }
  }

  return available
}

function resolveSessionModel(options: readonly SessionConfigOption[]): string | undefined {
  const option = options.find(candidate => candidate.id === "model" || candidate.category === "model")
  return option !== undefined && typeof option.currentValue === "string" && option.currentValue.length > 0
    ? option.currentValue
    : undefined
}

function validateSessionConfigurationValue(option: SessionConfigOption, value: boolean | string): void {
  if (option.type === "boolean") {
    if (typeof value !== "boolean") {
      throw new TypeError(`ACP session configuration "${option.id}" requires a boolean value`)
    }

    return
  }

  if (typeof value !== "string") {
    throw new TypeError(`ACP session configuration "${option.id}" requires a selected value id`)
  }

  const values = option.options.flatMap(candidate => ("options" in candidate ? candidate.options : [candidate]))
  if (!values.some(candidate => candidate.value === value)) {
    const advertised = values.map(candidate => JSON.stringify(candidate.value)).join(", ")
    throw new Error(
      `ACP session configuration "${option.id}" does not advertise value "${value}"; ` +
        `advertised values: ${advertised || "none"}`
    )
  }
}

function permissionFallback(policy: AcpPermissionPolicy): AcpPermissionPolicy {
  switch (policy) {
    case "allow_always":
      return "allow_once"
    case "allow_once":
      return "allow_once"
    case "reject_always":
      return "reject_once"
    case "reject_once":
      return "reject_once"
  }
}

function validateMcpCapabilities(
  capabilities: Readonly<{ readonly http?: boolean; readonly sse?: boolean }> | undefined,
  servers: readonly McpServer[]
): void {
  for (const server of servers) {
    if ("type" in server && server.type === "http" && capabilities?.http !== true) {
      throw new Error(`ACP Agent does not advertise HTTP MCP support required by server "${server.name}"`)
    }

    if ("type" in server && server.type === "sse" && capabilities?.sse !== true) {
      throw new Error(`ACP Agent does not advertise SSE MCP support required by server "${server.name}"`)
    }
  }
}

async function drainStderr(stream: ReadableStream<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder()
  let tail = ""

  for await (const chunk of stream) {
    tail = `${tail}${decoder.decode(chunk, { stream: true })}`.slice(-16_384)
  }

  return `${tail}${decoder.decode()}`.slice(-16_384)
}
