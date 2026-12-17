import {
  createTraceNormalizer,
  resolveTraceContentPolicy,
  type NormalizedTraceEvent,
  type TraceLoggerContentOptions,
} from "./create-trace-normalizer.js"
import type { AmlTraceEvent } from "./trace-event.js"
import type { TraceSink } from "./trace-sink.js"

/**
 * Static scalar context fields merged onto every log line emitted by an AML logger.
 */
export type TraceLoggerFields = Readonly<Record<string, boolean | number | string>>

/**
 * Configuration for {@link createJsonLogger}.
 */
export interface JsonLoggerOptions {
  /**
   * Controls sensitive content capture for this logger.
   *
   * Defaults to `false`. Pass `true` to capture all supported content
   * categories, or pass a {@link TraceLoggerContentOptions} object to enable
   * specific categories (`prompts`, `thoughts`, `messages`, `tools`) independently.
   */
  readonly captureContent?: boolean | TraceLoggerContentOptions

  /**
   * Static scalar fields merged onto every emitted JSON log object (for example
   * `{ service: "worker", env: "production" }`).
   *
   * Core trace fields (`timestamp`, `level`, `event`, `message`, `runId`,
   * `spanId`) always take precedence.
   */
  readonly fields?: TraceLoggerFields

  /**
   * Whether to emit JSX `component` and `include` wrapper spans.
   *
   * Defaults to `false` to keep production log streams concise.
   */
  readonly includeComponents?: boolean

  /**
   * Maximum character length for captured `content`, `input`, and `output`
   * fields before truncating with `...`.
   *
   * Defaults to `0` (unlimited) so structured log backends receive full
   * payloads unless explicitly bounded. Must be a non-negative safe integer.
   */
  readonly maxContentLength?: number

  /**
   * Writes one already-serialized JSON line.
   *
   * Defaults to `console.log`. A returned promise is observed through the
   * runtime's trace-error channel and is never awaited by workflow execution.
   */
  readonly write?: (line: string) => unknown
}

/**
 * Creates a structured NDJSON {@link TraceSink} for machine log pipelines such
 * as Grafana Loki, OpenObserve, Datadog, and stdout container collectors.
 *
 * Each normalized execution event is emitted as one flat, single-line JSON
 * object with `timestamp`, `level`, `event`, `message`, `runId`, and `spanId`
 * plus duration, agent, provider, model, target, token usage, tool input/output,
 * and error fields.
 *
 * @param options Content policy, static context fields, filtering, and writer.
 */
export function createJsonLogger(options: JsonLoggerOptions = {}): TraceSink {
  const contentPolicy = resolveTraceContentPolicy(options.captureContent, false, "createJsonLogger")
  const includeComponents = options.includeComponents ?? false
  const maxContentLength = captureMaxContentLength(options.maxContentLength, 0, "createJsonLogger")
  const write = options.write ?? ((line: string) => console.log(line))
  const fields = captureLoggerFields(options.fields, "createJsonLogger")

  if (typeof includeComponents !== "boolean") {
    throw new TypeError("createJsonLogger includeComponents must be a boolean")
  }

  if (typeof write !== "function") {
    throw new TypeError("createJsonLogger write must be a function")
  }

  const normalizer = createTraceNormalizer({
    captureContent: options.captureContent ?? false,
    includeComponents,
  })
  const sink = ((event: AmlTraceEvent) => {
    const records = normalizer.ingest(event)
    if (records.length === 0) return

    return emitLines(
      records.map(record => JSON.stringify(serializeJsonRecord(record, fields, maxContentLength))),
      write
    )
  }) as TraceSink

  Object.defineProperty(sink, "captureContent", {
    configurable: false,
    enumerable: true,
    value: contentPolicy.anyEnabled,
    writable: false,
  })

  return Object.freeze(sink)
}

function serializeJsonRecord(
  record: NormalizedTraceEvent,
  fields: TraceLoggerFields,
  maxContentLength: number
): Readonly<Record<string, unknown>> {
  const content = record.content === undefined ? undefined : boundContent(record.content, maxContentLength)
  const input = record.input === undefined ? undefined : boundContent(record.input, maxContentLength)
  const output = record.output === undefined ? undefined : boundContent(record.output, maxContentLength)

  return {
    ...fields,
    timestamp: record.isoTime,
    level: record.level,
    event: record.event,
    message: record.message,
    runId: record.runId,
    spanId: record.spanId,
    ...(record.parentSpanId === undefined ? {} : { parentSpanId: record.parentSpanId }),
    kind: record.kind,
    name: record.name,
    ...(record.agent === undefined ? {} : { agent: record.agent }),
    ...(record.status === undefined ? {} : { status: record.status }),
    ...(record.durationMs === undefined ? {} : { durationMs: record.durationMs }),
    ...(record.provider === undefined ? {} : { provider: record.provider }),
    ...(record.model === undefined ? {} : { model: record.model }),
    ...(record.target === undefined ? {} : { target: record.target }),
    ...(record.toolCallId === undefined ? {} : { toolCallId: record.toolCallId }),
    ...(record.usage === undefined ? {} : { usage: record.usage }),
    ...(record.error === undefined ? {} : { error: record.error }),
    ...(input === undefined ? {} : { input }),
    ...(output === undefined ? {} : { output }),
    ...(content === undefined ? {} : { content }),
    ...(record.attributes === undefined ? {} : { attributes: record.attributes }),
  }
}

/**
 * Validates and snapshots static scalar logger fields once at construction.
 */
export function captureLoggerFields(fields: TraceLoggerFields | undefined, label: string): TraceLoggerFields {
  if (fields === undefined) return Object.freeze({})

  if (typeof fields !== "object" || fields === null || Array.isArray(fields)) {
    throw new TypeError(`${label} fields must be a plain object`)
  }

  const captured: Record<string, boolean | number | string> = {}
  for (const [key, value] of Object.entries(fields)) {
    if (
      typeof value !== "string" &&
      typeof value !== "boolean" &&
      !(typeof value === "number" && Number.isFinite(value))
    ) {
      throw new TypeError(`${label} field "${key}" must be a string, boolean, or finite number`)
    }
    captured[key] = value
  }

  return Object.freeze(captured)
}

/**
 * Validates a non-negative integer content length cap.
 */
export function captureMaxContentLength(value: number | undefined, defaultValue: number, label: string): number {
  const resolved = value ?? defaultValue
  if (typeof resolved !== "number" || !Number.isSafeInteger(resolved) || resolved < 0) {
    throw new TypeError(`${label} maxContentLength must be a non-negative safe integer`)
  }
  return resolved
}

/**
 * Truncates captured text when a positive `maxContentLength` is configured.
 */
export function boundContent(value: string, maxContentLength: number): string {
  if (maxContentLength === 0 || value.length <= maxContentLength) return value
  return maxContentLength <= 3 ? value.slice(0, maxContentLength) : `${value.slice(0, maxContentLength - 3)}...`
}

/**
 * Emits one or more formatted lines while preserving async writer rejections
 * for every emitted line.
 */
export function emitLines(lines: readonly string[], write: (line: string) => unknown): unknown {
  if (lines.length === 1) {
    return Reflect.apply(write, undefined, [lines[0]!])
  }

  const pending: Promise<unknown>[] = []
  for (const line of lines) {
    const result = Reflect.apply(write, undefined, [line])
    if (result !== null && (typeof result === "object" || typeof result === "function") && "then" in result) {
      pending.push(Promise.resolve(result))
    }
  }

  return pending.length === 0 ? undefined : Promise.all(pending)
}
