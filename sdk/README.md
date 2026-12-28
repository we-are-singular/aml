# `@aml-jsx/sdk`

Agent Markup Language (AML) is a TypeScript framework for building AI agents and multi-agent applications with JSX. Compose agent sessions, prompts, tools, and validated results as reusable components. Add sandboxes and persistent files when the task needs them.

Requires Node.js 26 or newer and an ESM project (`"type": "module"`). The SDK includes built-in providers and the `@aml-jsx/sdk/testing` entrypoint; testing is a subpath of the same package, not another dependency.

```sh
npm install @aml-jsx/sdk
```

Configure TypeScript to use AML's JSX runtime:

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@aml-jsx/sdk"
  }
}
```

Install a TSX runner with `npm install --save-dev typescript vite-node`, save the following as `workflow.tsx`, and run `npx vite-node workflow.tsx`:

```tsx
import { Agent, AmlRuntime } from "@aml-jsx/sdk"
import { DeterministicAgentProvider } from "@aml-jsx/sdk/testing"

const runtime = new AmlRuntime({ agentProvider: new DeterministicAgentProvider() })
console.log(await runtime.evaluate(<Agent>Hello from AML.</Agent>))
```

This fixture prints `Hello from AML.` without a model, credentials, or an agent executable. Follow [Getting started](https://agent-markup-language.com/docs/getting-started/) to compose several agents and connect a real provider. React is not required.

## Typing application components

Import `AML` as a type when declaring reusable workflow components. `AML.Component<Props>` accepts synchronous or asynchronous AML values and does not add an implicit `children` prop. Add optional or required children deliberately with the matching props helper:

```tsx
import type { AML } from "@aml-jsx/sdk"

type SectionProps = AML.PropsWithRequiredChildren<{
  readonly title: string
}>

const Section: AML.Component<SectionProps> = ({ children, title }) => [title, ": ", children]

const workflow: AML = <Section title="Evidence">Inspect the changed files.</Section>
```

For a component that works with or without nested content, use `AML.PropsWithChildren`:

```tsx
import type { AML } from "@aml-jsx/sdk"

type NoteProps = AML.PropsWithChildren<{ fallback: string }>
const Note: AML.Component<NoteProps> = ({ children, fallback }) => children ?? fallback

const workflow: AML = [
  <Note fallback="No findings." />,
  <Note fallback="No findings.">Inspect the changed files.</Note>,
]
```

Both children helpers make props readonly. Required children means the property must be supplied, so an explicit `{null}` is still valid. With no type argument, `AML.Component` describes a leaf component with no custom props or children. Async components use the same type:

```tsx
import type { AML } from "@aml-jsx/sdk"

const Evidence: AML.Component<{ readonly load: () => Promise<string> }> = async ({ load }) => await load()
```

`AML` is type-only; `AmlRenderable` remains its descriptive equivalent. See [component typing and evaluation](https://agent-markup-language.com/docs/ast/#type-application-components-explicitly) for complete runnable examples and the distinction between authored children and resolved text.

## Authoring multiline Markdown prompts

TypeScript and JSX compilers collapse newlines in natural `JSXText` into single spaces, JSX grammar rejects raw `>`, `<`, and `{}` tokens, and formatters (`oxfmt`, Prettier) reflow plain JSX text on save. Combine `<Block>` with the `` multiline`...` `` tagged template for structured Markdown prompts in `.tsx`:

```tsx
import { Agent, Block, Include, multiline } from "@aml-jsx/sdk"

const prompt = (
  <Agent>
    <Block tag="instructions">
      {multiline`
        # Review Brief

        - Check behavior before style
        - Preserve verbatim quotes (\`>\`)

        ${(
          <Block tag="guidelines">
            <Include src="./guidelines.md" />
          </Block>
        )}
      `}
    </Block>
  </Agent>
)
```

`<Block>` collapses adjacent and nested boundaries (including across `<Parallel>`) to one blank line with no leading or trailing blank lines at outer edges, and `multiline` strips shared TSX indentation while propagating line indentation onto multi-line interpolations. Escape backticks (`` \` ``) inside template literals, or keep long static prompts in `.md` files loaded verbatim with `<Include src="..." />`. See the [`<Block />` reference](https://agent-markup-language.com/docs/reference/primitives/block/#recommended-pattern-block-with-multiline).

The built-in coding-agent factories are thin profiles over AML's shared Agent Client Protocol (ACP) session engine:

```tsx
import { Agent, AmlRuntime, piAgent } from "@aml-jsx/sdk"

const Pi = piAgent({
  env: { OPENCODE_API_KEY: process.env.OPENCODE_API_KEY ?? "" },
  model: "opencode-go/deepseek-v4.1-flash",
})

const result = await new AmlRuntime().evaluate(<Agent provider={Pi}>Say hello.</Agent>)
```

Claude, Codex, GitHub Copilot, GLM, OpenCode, and Pi use the same ACP lifecycle on the trusted local host and inside supported Sandboxes. Claude launches the maintained `claude-agent-acp` adapter built on Anthropic's Claude Agent SDK. GLM launches the community-maintained `glm-acp-agent` adapter rather than Z.ai's ZCode harness. Agents optimistically receive their native filesystem, shell, and network capabilities unless `<Agent permissions>` narrows them; the enclosing Sandbox remains authoritative. `<Tool>` is reserved for JavaScript functions created with `defineTool()`. The selected environment must contain the compatible ACP Agent executable; AML does not install it implicitly. Provider-specific options remain on each factory.

`<Agent name="reviewer">` adds optional diagnostic metadata for relating traces and failures to the authored workflow. It must be a non-empty normalized string when supplied. Names are not unique: structural identities such as trace span IDs continue to distinguish Agents with the same name. AML includes the name in observability and diagnostics only; it never adds it to the prompt or system instructions sent to the provider.

`<Agent timeoutMs={...}>` optionally bounds one provider session after it acquires an execution slot. The value must be a positive safe integer. AML derives a session signal that aborts when either this timeout expires or the enclosing evaluation is cancelled; the earliest cause wins, and nested Agents retain independent scopes. Expiry follows the same provider cancellation path as caller cancellation. AML awaits provider-owned abort and cleanup before settling the Agent, and preserves both the cancellation cause and any later cleanup failure.

`<Agent schema={Result}>` validates that Agent's structured result and contributes canonical JSON text to ordinary AML composition. An authored `<FollowUp>` sequence remains valid: AML asks for structured output only on the final authored turn. Use `runtime.evaluate(<Agent>...</Agent>, { schema: Result })` (or `runtime.run(..., { schema: Result })`) at the root, or component-local `evaluate(<Agent>...</Agent>, Result)` inside a component, when TypeScript needs the schema-inferred value directly.

`defineTool()` returns a typed callable. Calling it from an active AML function component validates through the same registered execution path used by Agents, but does not grant the Tool to an Agent or expose anything to a model and needs no surrounding Agent. The call inherits evaluation cancellation and tracing, runs in the AML host process even beneath `<Sandbox>`, and is joined before the component's enclosing resources clean up even when its Promise is not explicitly awaited. Pass the same Tool to `<Tool use={tool} />` only when a model should receive that capability.

`<Parallel>` evaluates independent AML branches concurrently, waits for every branch and its cleanup to settle, then
contributes successful text in authored order. Agent-owned `schema` values remain canonical JSON text inside a branch.
`AmlRuntime.maxConcurrentAgents` still bounds active Agent sessions; `<Parallel>` adds no second concurrency limit.
When any branch fails, it throws `ParallelError` with ordered, zero-based `{ branchIndex, cause }` entries after all
branches settle. It does not retry, cancel siblings after a failure, or roll back completed side effects.

```tsx
<Agent provider={Pi}>
  <Parallel>
    <Agent>Review correctness.</Agent>
    <Agent>Review maintainability.</Agent>
  </Parallel>
  Synthesize the reviews.
</Agent>
```

An unsandboxed `<Script />` runs as a trusted host process from `AmlRuntimeOptions.cwd`, defaulting to `process.cwd()`. Inside an active `<Sandbox />`, it runs only through that Sandbox runtime and never falls back to the host. Its optional portable `cwd` resolves from the runtime cwd on the host or from the active Sandbox root.

The public factory names are `claudeAgent()`, `codexAgent()`, `copilotAgent()`, `glmAgent()`, `opencodeAgent()`, and `piAgent()`.

## Application observability

Use `withTraceSpan(name, operation)` inside a function component to time application work that automatic component and primitive spans cannot isolate. AML owns correlation identities, prefers `Component.displayName` over `Component.name` in component spans, and closes spans on success, failure, and cancellation.

Call `runtime.run(tree, options)` to get `{ output, runId, summary }` directly (with optional `{ schema }` and per-call `{ trace }`), or attach `createTraceSummaryCollector()` for runtime-wide collection retrieved by explicit `runId`. When `runtime.run()` fails or is cancelled after the root trace opens, it rejects with `AmlRunError` exposing `runId`, the completed `status: "error"` `summary`, the original failure on `.cause`, and `AmlRunError.is(value)`. Summaries include normalized provider-agnostic token totals (`usage` and `usageByModel` over `inputTokens`, `outputTokens`, `cachedReadTokens`, `cachedWriteTokens`, `thoughtTokens`, and `totalTokens`) alongside raw `providerUsage` JSON entries, Agent cleanup outcomes, and `acpToolCalls` counts by exact provider-reported capability name. AML never infers pricing, currency, or billing totals, and `tools` remains separate from `acpToolCalls`.

Built-in sinks cover both local scripts and production log pipelines: `createConsoleTracer()` prints an indented terminal tree, `createJsonLogger()` emits flat single-line NDJSON for Grafana Loki / OpenObserve / Datadog, `createLineLogger()` writes straight single-line text logs, and `createTraceNormalizer()` exposes the shared semantic normalizer (filtering ACP wire noise, correlating tool calls by `toolCallId`, and parsing token usage). Every sink defaults to `captureContent: false` and routes sink errors to `AmlRuntime.onTraceError`; `createJsonLogger()` and `createLineLogger()` also accept granular `captureContent: { prompts, thoughts, messages, tools }` toggles and `maxContentLength`.

## Coding agents

Install AML's coding-agent skill for current workflow patterns, runtime semantics, providers, and testing guidance:

```sh
npx skills add we-are-singular/aml --skill aml-jsx
```

Add `-g` for a global installation.

AML is under active development. Public APIs and examples may change before the first stable release.

- [Documentation and examples](https://github.com/we-are-singular/aml)
- [Specification](https://github.com/we-are-singular/aml/blob/main/SPEC.md)
- [Project website](https://agent-markup-language.com/)

## License

MIT
