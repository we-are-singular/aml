/**
 * Reports invalid authored AML values and evaluator invariants.
 *
 * Use `instanceof EvaluationError` to distinguish structural workflow errors,
 * such as misplaced primitives, exceeded evaluation limits, cycles, or invalid
 * component composition, from provider and application failures passed through
 * by the runtime. When constructed with an `Error` cause, its message includes
 * the underlying cause summary while preserving the full `.cause` chain.
 */
export class EvaluationError extends Error {
  /** Stable error name for logs and error-boundary classification. */
  override readonly name = "EvaluationError"

  /** Preserves the underlying cause chain and surfaces its summary in `message`. */
  constructor(message?: string, options?: ErrorOptions) {
    const base = message ?? ""
    const detail = formatCauseChain(base, options?.cause)
    super(detail === undefined ? message : base.length === 0 ? detail : `${base}: ${detail}`, options)
  }
}

/**
 * Extracts readable messages from an error cause chain without throwing on
 * cyclic or hostile-proxy values.
 */
export function formatCauseChain(baseMessage: string, cause: unknown): string | undefined {
  const parts: string[] = []
  const seen = new WeakSet<object>()
  let current: unknown = cause
  let depth = 0

  while (current !== undefined && current !== null && depth < 4) {
    depth += 1

    if (typeof current !== "object") {
      break
    }

    if (seen.has(current)) {
      break
    }

    seen.add(current)

    let isError = false

    try {
      isError = current instanceof Error
    } catch {
      break
    }

    if (!isError) {
      break
    }

    let message = ""

    try {
      const value = Reflect.get(current, "message")
      if (typeof value === "string") {
        message = value.trim()
      }
    } catch {
      break
    }

    if (
      message.length > 0 &&
      !baseMessage.includes(message) &&
      !parts.some(existing => existing.includes(message) || message.includes(existing))
    ) {
      parts.push(message)
    }

    try {
      current = Reflect.get(current, "cause")
    } catch {
      break
    }
  }

  return parts.length === 0 ? undefined : parts.join(": ")
}
