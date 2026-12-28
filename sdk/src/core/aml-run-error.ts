import type { TraceSummary } from "../observability/create-trace-summary-collector.js"
import { formatCauseChain } from "./evaluation-error.js"

const AML_RUN_ERROR = Symbol.for("@aml-jsx/sdk/aml-run-error")

/**
 * Run diagnostics attached when {@link AmlRuntime.run} rejects after opening
 * its root evaluation trace.
 */
export interface AmlRunErrorOptions extends ErrorOptions {
  /** Opaque correlation identifier shared by every event from this evaluation. */
  readonly runId: string

  /** Content-free timing, capability, and token-usage summary collected before failure. */
  readonly summary: TraceSummary
}

/**
 * Preserves the run identifier and completed {@link TraceSummary} when
 * {@link AmlRuntime.run} rejects after its root evaluation trace has started.
 *
 * The original failure—such as an {@link EvaluationError}, provider failure,
 * cancellation reason, or `AggregateError`—remains on `cause`. Use
 * `AmlRunError.is(value)` to recognize this error across duplicated SDK copies.
 */
export class AmlRunError extends Error {
  /** Stable error name for logs and error-boundary classification. */
  override readonly name = "AmlRunError"

  /** Opaque correlation identifier shared by every event from this evaluation. */
  readonly runId: string

  /** Content-free summary collected from completed spans and prompts before failure. */
  readonly summary: TraceSummary

  /** Preserves the original rejection on `cause` and surfaces its summary in `message`. */
  constructor(message: string, options: AmlRunErrorOptions) {
    const detail = formatCauseChain(message, options.cause)
    const errorOptions: ErrorOptions | undefined = Object.hasOwn(options, "cause")
      ? { cause: options.cause }
      : undefined

    super(detail === undefined ? message : message.length === 0 ? detail : `${message}: ${detail}`, errorOptions)
    this.runId = options.runId
    this.summary = options.summary
    Object.defineProperty(this, AML_RUN_ERROR, { value: true })
  }

  /** Recognizes run errors created by another physical SDK copy. */
  static is(value: unknown): value is AmlRunError {
    if (typeof value !== "object" || value === null) {
      return false
    }

    let marker: unknown
    let runId: unknown
    let summary: unknown
    let summaryRunId: unknown

    try {
      const candidate = value as Record<PropertyKey, unknown>
      marker = candidate[AML_RUN_ERROR]
      runId = candidate.runId
      summary = candidate.summary
      if (typeof summary === "object" && summary !== null) {
        summaryRunId = (summary as Record<PropertyKey, unknown>).runId
      }
    } catch {
      return false
    }

    return marker === true && typeof runId === "string" && typeof summaryRunId === "string"
  }
}
