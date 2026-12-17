/**
 * Provider-agnostic token counters normalized from completed Agent usage payloads.
 *
 * Mirrors the six canonical ACP v2 token fields with non-negative numeric values.
 * Unreported counters normalize to `0`. Billing, pricing, and currency are never
 * inferred.
 */
export interface TraceTokenUsage {
  /** Prompt-cache read tokens reported across completed prompts. */
  readonly cachedReadTokens: number

  /** Prompt-cache write tokens reported across completed prompts. */
  readonly cachedWriteTokens: number

  /** Input tokens reported across completed prompts. */
  readonly inputTokens: number

  /** Output tokens reported across completed prompts. */
  readonly outputTokens: number

  /** Reasoning or thought tokens reported across completed prompts. */
  readonly thoughtTokens: number

  /** Total tokens reported across completed prompts. */
  readonly totalTokens: number
}

/**
 * Normalized token usage attributed to one observed provider and model pair.
 */
export interface TraceModelUsage extends TraceTokenUsage {
  /** Model identifier reported by the usage payload or enclosing Agent session. */
  readonly model?: string

  /** Agent provider identifier from the enclosing session, when observed. */
  readonly provider?: string
}

/** One parsed usage record plus any explicit model identifier carried in the payload. */
export interface ParsedProviderUsage {
  readonly model?: string
  readonly usage: TraceTokenUsage
}

/** Mutable accumulator used while folding per-prompt usage into immutable totals. */
export interface MutableTokenUsage {
  cachedReadTokens: number
  cachedWriteTokens: number
  inputTokens: number
  outputTokens: number
  thoughtTokens: number
  totalTokens: number
}

const INPUT_KEYS = ["inputTokens", "input_tokens", "promptTokens", "prompt_tokens", "input"] as const
const OUTPUT_KEYS = ["outputTokens", "output_tokens", "completionTokens", "completion_tokens", "output"] as const
const CACHED_READ_KEYS = ["cachedReadTokens", "cache_read_input_tokens", "cacheRead", "cachedInputTokens"] as const
const CACHED_WRITE_KEYS = [
  "cachedWriteTokens",
  "cacheWriteTokens",
  "cache_creation_input_tokens",
  "cacheWrite",
] as const
const THOUGHT_KEYS = ["thoughtTokens", "thought_tokens", "reasoningTokens", "reasoning_tokens"] as const
const TOTAL_KEYS = ["totalTokens", "total_tokens"] as const
const MODEL_KEYS = ["model", "modelId", "model_id"] as const
const DISJOINT_CACHED_READ_KEYS = new Set<string>(["cachedReadTokens", "cache_read_input_tokens", "cacheRead"])

/**
 * Parses a raw serialized JSON string or object usage payload into AML's
 * strict provider-agnostic token contract.
 *
 * Returns `undefined` when the value cannot be parsed or carries no recognized
 * non-negative token counter.
 */
export function parseProviderUsage(raw: unknown): ParsedProviderUsage | undefined {
  const record = toUsageRecord(raw)
  if (record === undefined) return undefined

  const inputMatch = readCounter(record, INPUT_KEYS)
  const outputMatch = readCounter(record, OUTPUT_KEYS)
  const cachedReadMatch =
    readCounter(record, CACHED_READ_KEYS) ??
    readNestedCounter(record, "input_tokens_details", ["cached_tokens"]) ??
    readNestedCounter(record, "prompt_tokens_details", ["cached_tokens"])
  const cachedWriteMatch = readCounter(record, CACHED_WRITE_KEYS)
  const thoughtMatch =
    readCounter(record, THOUGHT_KEYS) ??
    readNestedCounter(record, "output_tokens_details", ["reasoning_tokens"]) ??
    readNestedCounter(record, "completion_tokens_details", ["reasoning_tokens"])
  const totalMatch = readCounter(record, TOTAL_KEYS)

  if (
    inputMatch === undefined &&
    outputMatch === undefined &&
    cachedReadMatch === undefined &&
    cachedWriteMatch === undefined &&
    thoughtMatch === undefined &&
    totalMatch === undefined
  ) {
    return undefined
  }

  const inputTokens = inputMatch?.value ?? 0
  const outputTokens = outputMatch?.value ?? 0
  const cachedReadTokens = cachedReadMatch?.value ?? 0
  const cachedWriteTokens = cachedWriteMatch?.value ?? 0
  const thoughtTokens = thoughtMatch?.value ?? 0
  const cachedReadIsDisjoint =
    cachedReadMatch !== undefined &&
    (DISJOINT_CACHED_READ_KEYS.has(cachedReadMatch.key) || cachedReadTokens > inputTokens)

  // Prefer provider-reported totalTokens. When omitted, avoid double-counting
  // OpenAI-style cached reads that are already counted inside inputTokens.
  const totalTokens =
    totalMatch?.value ??
    (cachedReadIsDisjoint
      ? inputTokens + cachedReadTokens + cachedWriteTokens + outputTokens + thoughtTokens
      : inputTokens + cachedWriteTokens + outputTokens + thoughtTokens)

  const model = readOptionalString(record, MODEL_KEYS)

  return Object.freeze({
    ...(model === undefined ? {} : { model }),
    usage: Object.freeze({
      cachedReadTokens,
      cachedWriteTokens,
      inputTokens,
      outputTokens,
      thoughtTokens,
      totalTokens,
    }),
  })
}

/** Creates a zeroed mutable token accumulator. */
export function createMutableTokenUsage(): MutableTokenUsage {
  return {
    cachedReadTokens: 0,
    cachedWriteTokens: 0,
    inputTokens: 0,
    outputTokens: 0,
    thoughtTokens: 0,
    totalTokens: 0,
  }
}

/** Adds one immutable token usage sample into a mutable accumulator. */
export function addTokenUsage(target: MutableTokenUsage, delta: TraceTokenUsage): void {
  target.cachedReadTokens += delta.cachedReadTokens
  target.cachedWriteTokens += delta.cachedWriteTokens
  target.inputTokens += delta.inputTokens
  target.outputTokens += delta.outputTokens
  target.thoughtTokens += delta.thoughtTokens
  target.totalTokens += delta.totalTokens
}

/** Freezes a mutable token accumulator into an immutable {@link TraceTokenUsage}. */
export function freezeTokenUsage(usage: MutableTokenUsage): TraceTokenUsage {
  return Object.freeze({
    cachedReadTokens: usage.cachedReadTokens,
    cachedWriteTokens: usage.cachedWriteTokens,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    thoughtTokens: usage.thoughtTokens,
    totalTokens: usage.totalTokens,
  })
}

function toUsageRecord(raw: unknown): Readonly<Record<string, unknown>> | undefined {
  let value = raw
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (trimmed.length === 0) return undefined
    try {
      value = JSON.parse(trimmed)
    } catch {
      return undefined
    }
  }

  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : undefined
}

function readCounter(
  record: Readonly<Record<string, unknown>>,
  keys: readonly string[]
): Readonly<{ key: string; value: number }> | undefined {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
      return { key, value }
    }
  }

  return undefined
}

function readNestedCounter(
  record: Readonly<Record<string, unknown>>,
  parentKey: string,
  keys: readonly string[]
): Readonly<{ key: string; value: number }> | undefined {
  const nested = record[parentKey]
  if (typeof nested !== "object" || nested === null || Array.isArray(nested)) {
    return undefined
  }

  return readCounter(nested as Readonly<Record<string, unknown>>, keys)
}

function readOptionalString(record: Readonly<Record<string, unknown>>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === "string") {
      const trimmed = value.trim()
      if (trimmed.length > 0) return trimmed
    }
  }

  return undefined
}
