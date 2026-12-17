import {
  boundContent,
  captureLoggerFields,
  captureMaxContentLength,
  emitLines,
  type TraceLoggerFields,
} from "./create-json-logger.js"
import {
  createTraceNormalizer,
  resolveTraceContentPolicy,
  type NormalizedTraceEvent,
  type TraceLoggerContentOptions,
} from "./create-trace-normalizer.js"
import type { AmlTraceEvent } from "./trace-event.js"
import type { TraceSink } from "./trace-sink.js"

const DEFAULT_LINE_MAX_CONTENT_LENGTH = 500

/**
 * Configuration for {@link createLineLogger}.
 */
export interface LineLoggerOptions {
  /**
   * Controls sensitive content capture for this logger.
   *
   * Defaults to `false`. Pass `true` to capture all supported content
   * categories, or pass a {@link TraceLoggerContentOptions} object to enable
   * specific categories (`prompts`, `thoughts`, `messages`, `tools`) independently.
   */
  readonly captureContent?: boolean | TraceLoggerContentOptions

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
   * Maximum character length for captured `content`, `input`, and `output`
   * values before truncating with `...`.
   *
   * Defaults to `500` so single-line logs stay scannable. Pass `0` for
   * unlimited length. Must be a non-negative safe integer.
   */
  readonly maxContentLength?: number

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
  const contentPolicy = resolveTraceContentPolicy(options.captureContent, false, "createLineLogger")
  const includeComponents = options.includeComponents ?? false
  const maxContentLength = captureMaxContentLength(
    options.maxContentLength,
    DEFAULT_LINE_MAX_CONTENT_LENGTH,
    "createLineLogger"
  )
  const write = options.write ?? ((line: string) => console.log(line))
  const fields = captureLoggerFields(options.fields, "createLineLogger")

  if (typeof includeComponents !== "boolean") {
    throw new TypeError("createLineLogger includeComponents must be a boolean")
  }

  if (typeof write !== "function") {
    throw new TypeError("createLineLogger write must be a function")
  }

  const fieldTokens = Object.entries(fields).map(([key, value]) => `${key}=${formatTokenValue(value)}`)
  const normalizer = createTraceNormalizer({
    captureContent: options.captureContent ?? false,
    includeComponents,
  })
  const sink = ((event: AmlTraceEvent) => {
    const records = normalizer.ingest(event)
    if (records.length === 0) return

    return emitLines(
      records.map(record => formatLogLine(record, fieldTokens, maxContentLength)),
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

function formatLogLine(record: NormalizedTraceEvent, fieldTokens: readonly string[], maxContentLength: number): string {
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

  if (record.input !== undefined) {
    parts.push(`input=${JSON.stringify(boundContent(flattenWhitespace(record.input), maxContentLength))}`)
  }

  if (record.output !== undefined) {
    parts.push(`output=${JSON.stringify(boundContent(flattenWhitespace(record.output), maxContentLength))}`)
  }

  if (record.content !== undefined) {
    parts.push(`content=${JSON.stringify(boundContent(flattenWhitespace(record.content), maxContentLength))}`)
  }

  return parts.join(" ")
}

function flattenWhitespace(value: string): string {
  return value.replaceAll(/\s+/gu, " ").trim()
}

function formatTokenValue(value: boolean | number | string): string {
  if (typeof value !== "string") return String(value)
  return /[\s"=]/u.test(value) ? JSON.stringify(value) : value
}
