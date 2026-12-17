import { captureLoggerFields, emitLines, type TraceLoggerFields } from "./create-json-logger.js"
import { createTraceNormalizer, type NormalizedTraceEvent } from "./create-trace-normalizer.js"
import type { AmlTraceEvent } from "./trace-event.js"
import type { TraceSink } from "./trace-sink.js"

/**
 * Configuration for {@link createLineLogger}.
 */
export interface LineLoggerOptions {
  /**
   * Whether trace attributes may include prompts, output, error messages, and
   * other fields explicitly marked sensitive by AML.
   *
   * Defaults to `false`. Enable only when the log destination is approved to
   * retain model-facing or application content.
   */
  readonly captureContent?: boolean

  /**
   * Static scalar fields appended as `key=value` pairs on every emitted line.
   */
  readonly fields?: TraceLoggerFields

  /**
   * Whether to emit JSX `component` and `include` wrapper spans.
   *
   * Defaults to `false` to keep straight-line service logs concise.
   */
  readonly includeComponents?: boolean

  /**
   * Writes one single-line formatted log record.
   *
   * Defaults to `console.log`. A returned promise is observed through the
   * runtime's trace-error channel and is never awaited by workflow execution.
   */
  readonly write?: (line: string) => unknown
}

/**
 * Creates a straight single-line plain-text {@link TraceSink} for service logs
 * and non-interactive terminal output.
 *
 * Unlike {@link createConsoleTracer}, lines are never indented by span depth
 * and never contain embedded newlines. Each line starts with an ISO-8601 UTC
 * timestamp, severity level, semantic event name, and flat `key=value` metadata.
 *
 * @param options Content policy, static context fields, filtering, and writer.
 */
export function createLineLogger(options: LineLoggerOptions = {}): TraceSink {
  const captureContent = options.captureContent ?? false
  const includeComponents = options.includeComponents ?? false
  const write = options.write ?? ((line: string) => console.log(line))
  const fields = captureLoggerFields(options.fields, "createLineLogger")

  if (typeof captureContent !== "boolean") {
    throw new TypeError("createLineLogger captureContent must be a boolean")
  }

  if (typeof includeComponents !== "boolean") {
    throw new TypeError("createLineLogger includeComponents must be a boolean")
  }

  if (typeof write !== "function") {
    throw new TypeError("createLineLogger write must be a function")
  }

  const fieldTokens = Object.entries(fields).map(([key, value]) => `${key}=${formatTokenValue(value)}`)
  const normalizer = createTraceNormalizer({ includeComponents })
  const sink = ((event: AmlTraceEvent) => {
    const records = normalizer.ingest(event)
    if (records.length === 0) return

    return emitLines(
      records.map(record => formatLogLine(record, fieldTokens)),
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

function formatLogLine(record: NormalizedTraceEvent, fieldTokens: readonly string[]): string {
  const parts: string[] = [
    record.isoTime,
    record.level.toUpperCase(),
    record.message,
    `run=${record.runId.slice(0, 8)}`,
    ...fieldTokens,
  ]

  if (record.toolCallId !== undefined) {
    parts.push(`call=${formatTokenValue(record.toolCallId)}`)
  }

  if (record.content !== undefined) {
    parts.push(`content=${JSON.stringify(record.content.replaceAll(/\s+/gu, " ").trim())}`)
  }

  return parts.join(" ")
}

function formatTokenValue(value: boolean | number | string): string {
  if (typeof value !== "string") return String(value)
  return /[\s"=]/u.test(value) ? JSON.stringify(value) : value
}
