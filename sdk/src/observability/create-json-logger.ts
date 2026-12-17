import { createTraceNormalizer, type NormalizedTraceEvent } from "./create-trace-normalizer.js"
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
   * Whether trace attributes may include prompts, output, error messages, and
   * other fields explicitly marked sensitive by AML.
   *
   * Defaults to `false`. Enable only when the log destination is approved to
   * retain model-facing or application content.
   */
  readonly captureContent?: boolean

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
 * plus duration, provider, model, target, token usage, and error fields.
 *
 * @param options Content policy, static context fields, filtering, and writer.
 */
export function createJsonLogger(options: JsonLoggerOptions = {}): TraceSink {
  const captureContent = options.captureContent ?? false
  const includeComponents = options.includeComponents ?? false
  const write = options.write ?? ((line: string) => console.log(line))
  const fields = captureLoggerFields(options.fields, "createJsonLogger")

  if (typeof captureContent !== "boolean") {
    throw new TypeError("createJsonLogger captureContent must be a boolean")
  }

  if (typeof includeComponents !== "boolean") {
    throw new TypeError("createJsonLogger includeComponents must be a boolean")
  }

  if (typeof write !== "function") {
    throw new TypeError("createJsonLogger write must be a function")
  }

  const normalizer = createTraceNormalizer({ includeComponents })
  const sink = ((event: AmlTraceEvent) => {
    const records = normalizer.ingest(event)
    if (records.length === 0) return

    return emitLines(
      records.map(record => JSON.stringify(serializeJsonRecord(record, fields))),
      write
    )
  }) as TraceSink

  Object.defineProperty(sink, "captureContent", {
    configurable: false,
    enumerable: true,
    value: captureContent,
    writable: false,
  })

  return Object.freeze(sink)
}

function serializeJsonRecord(
  record: NormalizedTraceEvent,
  fields: TraceLoggerFields
): Readonly<Record<string, unknown>> {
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
    ...(record.status === undefined ? {} : { status: record.status }),
    ...(record.durationMs === undefined ? {} : { durationMs: record.durationMs }),
    ...(record.provider === undefined ? {} : { provider: record.provider }),
    ...(record.model === undefined ? {} : { model: record.model }),
    ...(record.target === undefined ? {} : { target: record.target }),
    ...(record.toolCallId === undefined ? {} : { toolCallId: record.toolCallId }),
    ...(record.usage === undefined ? {} : { usage: record.usage }),
    ...(record.error === undefined ? {} : { error: record.error }),
    ...(record.content === undefined ? {} : { content: record.content }),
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
