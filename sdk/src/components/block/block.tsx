import { AmlNode, type AmlRenderable } from "../../core/aml-node.js"

/** Blank-line block separation and optional named prompt section. */
export interface BlockProps {
  /** Content separated from surrounding text by a collapsed blank line. AML-empty markers count as no children. */
  readonly children?: AmlRenderable

  /**
   * Dedent a direct template-literal string child while preserving its semantic line structure.
   * Natural JSX text is already whitespace-normalized before Block receives it and cannot be recovered.
   */
  readonly multiline?: boolean

  /**
   * Optional model-facing XML-style section name.
   *
   * AML normalizes the value to lowercase ASCII kebab-case and neutralizes tag
   * syntax. A value with no remaining letters or digits leaves the Block
   * untagged. The wrapper changes prompt text only; it creates no runtime scope.
   */
  readonly tag?: string
}

/**
 * Adds deliberate Markdown block separation without creating a runtime scope.
 *
 * Adjacent Blocks collapse to one blank line (`"\n\n"`), and leading or
 * trailing Block boundaries at the outer edge of an evaluation, Agent prompt,
 * System fragment, FollowUp, or enclosing tagged Block emit no extra blank
 * lines. Descriptors inside Block retain their existing nearest Agent or
 * resource owner. When `tag` is present, non-empty children are wrapped in one
 * kebab-cased XML-style section. With `multiline`, a direct template-literal
 * string child is dedented before rendering.
 */
export function Block(_props: BlockProps): AmlRenderable {
  throw new Error("<Block> can only be evaluated by AmlRuntime")
}

AmlNode.markPrimitive(Block, "block")

/** Normalizes a Block section tag to lowercase ASCII kebab-case, neutralizing angle brackets and punctuation. */
export function normalizeBlockTag(tag: string): string {
  return tag
    .trim()
    .replace(/([a-z\d])([A-Z])/g, "$1-$2")
    .replace(/[^a-zA-Z\d]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
}
