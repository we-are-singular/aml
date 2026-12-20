import { AmlNode } from "./aml-node.js"

/**
 * Structured text segment emitted into an AML text or Agent prompt channel.
 *
 * Literal text entries preserve authored whitespace verbatim. Block and tag
 * entries let the runtime collapse adjacent `<Block>` boundaries to one blank
 * line and omit blank lines at outer container edges without mutating raw text.
 */
export type TextEntry =
  | { readonly kind: "block-end" }
  | { readonly kind: "block-start" }
  | { readonly kind: "indent-pop" }
  | { readonly kind: "indent-push"; readonly indent: string }
  | { readonly kind: "tag-close"; readonly tag: string }
  | { readonly kind: "tag-open"; readonly tag: string }
  | { readonly kind: "text"; readonly value: string }

/**
 * Mutable accumulator for one AML text channel or Agent prompt.
 */
export class TextBuffer {
  readonly #entries: TextEntry[] = []

  /** Appends one literal text segment when non-empty. */
  appendText(value: string): void {
    if (value.length === 0) return
    this.#entries.push({ kind: "text", value })
  }

  /** Appends one structured text entry directly. */
  append(entry: TextEntry): void {
    if (entry.kind === "text" && entry.value.length === 0) return
    this.#entries.push(entry)
  }

  /** Returns an immutable snapshot of the recorded entries. */
  entries(): readonly TextEntry[] {
    return this.#entries
  }

  /** Renders the accumulated entries into final prompt or evaluation text. */
  render(): string {
    return renderTextEntries(this.#entries)
  }
}

/** Internal primitive props carrying pre-evaluated text entries across concurrent branches. */
export interface TextEntriesProps {
  readonly entries: readonly TextEntry[]
}

function TextEntries(_props: Record<string, unknown>): never {
  throw new Error("TextEntries can only be evaluated by AmlRuntime")
}

AmlNode.markPrimitive(TextEntries, "text-entries")

/** Wraps resolved text entries as an internal AML node so boundary markers survive `<Parallel>`. */
export function createTextEntriesNode(entries: readonly TextEntry[]): AmlNode {
  return new AmlNode(TextEntries, { entries })
}

/**
 * Collapses `<Block>` boundaries and applies active `multiline` indentation scopes.
 *
 * When no block or indent entries are present, literal text entries concatenate
 * verbatim.
 */
export function renderTextEntries(entries: readonly TextEntry[]): string {
  const parts: string[] = []
  const minTrimStack: number[] = [0]
  const indentStack: string[] = []
  let currentIndent = ""
  let pendingBreak: "enter" | "exit" | "none" = "none"
  let atLineStart = false

  const minTrimIndex = (): number => minTrimStack.at(-1) ?? 0

  const emitIndented = (text: string): void => {
    if (text.length === 0) return
    if (currentIndent.length === 0) {
      parts.push(text)
      atLineStart = text.endsWith("\n")
      return
    }

    const lines = text.split("\n")
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index] ?? ""
      if (line.length > 0) {
        if (atLineStart) {
          parts.push(currentIndent)
        }
        parts.push(line)
        atLineStart = false
      }
      if (index < lines.length - 1) {
        parts.push("\n")
        atLineStart = true
      }
    }
  }

  const flushBreakBeforeContent = (): void => {
    const floor = minTrimIndex()
    trimTrailingBreakWhitespace(parts, floor)
    if (parts.length > floor) {
      parts.push("\n\n")
      atLineStart = true
    }
  }

  for (const entry of entries) {
    if (entry.kind === "block-start") {
      pendingBreak = "enter"
      continue
    }

    if (entry.kind === "block-end") {
      pendingBreak = "exit"
      continue
    }

    if (entry.kind === "indent-push") {
      indentStack.push(entry.indent)
      currentIndent = indentStack.join("")
      continue
    }

    if (entry.kind === "indent-pop") {
      indentStack.pop()
      currentIndent = indentStack.join("")
      continue
    }

    if (entry.kind === "tag-open") {
      if (pendingBreak !== "none") {
        flushBreakBeforeContent()
        pendingBreak = "none"
      }
      emitIndented(`<${entry.tag}>\n`)
      minTrimStack.push(parts.length)
      continue
    }

    if (entry.kind === "tag-close") {
      const floor = minTrimStack.length > 1 ? (minTrimStack.pop() ?? 0) : 0
      // Discard any trailing block break inside the closing section boundary.
      pendingBreak = "none"
      if (parts.length === floor) {
        emitIndented(`</${entry.tag}>`)
      } else {
        emitIndented(`\n</${entry.tag}>`)
      }
      continue
    }

    // Literal text entry.
    if (entry.value.length === 0) continue

    if (pendingBreak !== "none") {
      // Absorb whitespace-only fragments sitting directly inside a block break
      // so surrounding blank lines or JSX spaces do not stack extra breaks.
      if (/^[ \t\r\n]*$/.test(entry.value)) {
        continue
      }

      const mode = pendingBreak
      pendingBreak = "none"
      flushBreakBeforeContent()

      const cleaned = stripLeadingBreakWhitespace(entry.value, mode)
      emitIndented(cleaned)
      continue
    }

    emitIndented(entry.value)
  }

  return parts.join("")
}

/**
 * Removes trailing spaces, tabs, and newlines down to `floor` so a block break
 * emits at most one blank line without crossing an enclosing `<tag>\n`.
 */
function trimTrailingBreakWhitespace(parts: string[], floor: number): void {
  while (parts.length > floor) {
    const last = parts.at(-1)
    if (last === undefined) return
    const trimmed = last.replace(/[ \t\r\n]+$/, "")
    if (trimmed.length === 0) {
      parts.pop()
      continue
    }
    parts[parts.length - 1] = trimmed
    return
  }
}

/**
 * Strips leading blank lines after a block break while preserving intentional
 * line-one indentation inside `<Block>` (`"enter"`) and trimming stray inline
 * spaces right after `</Block>` or `<Block />` (`"exit"`).
 */
function stripLeadingBreakWhitespace(value: string, mode: "enter" | "exit"): string {
  const withoutBlankLines = value.replace(/^(?:[ \t]*\r?\n)+/, "")
  if (mode === "exit" && withoutBlankLines === value) {
    return value.replace(/^[ \t]+/, "")
  }
  return withoutBlankLines
}
