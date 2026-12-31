---
title: SDK changelog
description: Human-readable release history for @aml-jsx/sdk.
tableOfContents:
  minHeadingLevel: 2
  maxHeadingLevel: 2
---

This page tracks `@aml-jsx/sdk`. Entries are newest first. See [GitHub Releases](https://github.com/we-are-singular/aml/releases) for tags and complete release artifacts.

<!-- changelog:entries -->

## SDK v0.12.2 — OpenCode 2.7.0 config parity and deterministic Sandbox releases

Released 2026-12-31.

This release aligns the typed `OpenCodeConfig` surface with OpenCode 2.7.0's schema and tracks the published Sandbox line through v0.8.2: v0.8.1 ships patched runtime dependencies, v0.8.2 embeds SDK 0.12.1 and pins Sandbox releases to the repository's exact CLI and SDK versions, and the unreleased Next Sandbox image stages refreshed Agent runtimes with Pi failure surfacing. SDK 0.12.2 itself is not yet in a published Sandbox image, and the staged Next image retains embedded SDK 0.12.1.

### Highlights

- **OpenCode config types match schema 2.7.0** `OpenCodeConfig` now accepts OpenCode 2.7.0's newer typed settings, including provider discovery configuration (`openai`, `openrouter`, or `litellm`), per-model realtime settings and the `speech` model type, compatibility `supportsToolUpdates`, video generation `duration`, and experimental flags such as `bifrost`, `portkey`, `session_asset`, `side_threads`, `sidebar_multi_select`, and `tool_updates`. The experimental type drops `identities`, `compaction_jobs`, `env_secrets`, `litellm`, `mcp_skills`, and `opencode_api`, so typed configs referencing those keys need to remove them; top-level `identities` remains supported. The repository verifies `OpenCodeConfig` in exact parity against `@opencode/schema` 2.7.0. [OpenCode Agent](/docs/providers/agents/opencode/)
- **Sandbox v0.8.1 and v0.8.2 ship patched dependencies and deterministic pins** Sandbox image v0.8.1 publishes the previously staged runtime overrides `ws` 8.23.1 to 8.23.4, `minimatch` 11.0.11 to 11.0.31, and `tar` 8.1.5 to 8.2.3, clearing npm audit advisories in the production runtime tree without changing Agent pins, variants, commands, or workflows. Sandbox image v0.8.2 embeds SDK 0.12.1 and CLI 0.3.5, and its release workflow reads the exact CLI and SDK versions from the repository manifests and waits up to 60 seconds for them to appear on npm before Docker checks or Release It can create a commit or tag. The `update:aml` hook installs those exact versions with `--save-exact` instead of resolving `@latest`, recovery runs skip the wait, and a timeout fails with the missing package specifiers so the release can be retried. [Sandbox changelog](/docs/reference/changelog/sandbox/) · [Sandbox images](/docs/sandbox-images/)
- **Next Sandbox release stages refreshed Agent runtimes and Pi failure surfacing** The unreleased Next Sandbox image advances Claude Agent ACP 0.115.1 to 0.120.1 with Claude Agent SDK 0.3.337 to 0.3.355, Codex ACP 2.13.0 to 2.18.0 with Codex 0.174.0 to 0.180.0, Copilot 1.0.122 to 1.0.129, GLM ACP Agent 1.19.0 to 1.21.1, OpenCode 2.5.1 to 2.7.0, and Pi 1.8.0 to 1.12.0 with Pi ACP 0.0.35 to 0.0.36; Pi MCP Adapter remains 7.0.1. Pi ACP 0.0.36 forwards native prompt errors, failed assistant messages, and exhausted retries as ACP request errors, so AML surfaces them on `AcpAgentError.cause` and does not send a structured-output repair prompt for a failed turn; per-prompt token totals remain unavailable because Pi reports context-window occupancy through `usage_update` without prompt-response usage. The staged image keeps embedded CLI 0.3.5, SDK 0.12.1, Node.js 26.15.1, and npm 12.2.3 unchanged. [Pi Agent](/docs/providers/agents/pi/) · [OpenCode Agent](/docs/providers/agents/opencode/) · [Sandbox changelog](/docs/reference/changelog/sandbox/) · [Sandbox images](/docs/sandbox-images/)

### Commits

- docs(sandbox): document next runtime refresh (a300f56)
- fix(agent-opencode): align config with schema 2.7.0 (bde46b2)
- release(sandbox): v0.8.2 (5451304)
- fix(sandbox): pin release to local cli and sdk versions (e829b5b)
- release(sandbox): v0.8.1 (0f8d2d4)

## SDK v0.12.1 — Patched dependency trees and Sandbox image v0.8.0

Released 2026-12-30.

This release advances the SDK's tar dependency and updates shared workspace overrides to clear npm audit advisories. Sandbox image v0.8.0 ships with embedded SDK 0.12.0, patched Node.js 26.15.1, and hono 4.13.27, while further dependency overrides are staged for the next image release.

### Highlights

- **Patched SDK, workspace, and staged image dependencies** The SDK's tar dependency moves from 8.1.5 to 8.2.3, and shared workspace overrides advance ws to 8.23.4, minimatch to 11.0.31, and js-yaml to 4.3.3; the website's tar dev dependency also moves to 8.2.3. These updates clear npm audit advisories in the SDK dependency and shared workspace trees. The repository image package similarly overrides ws to 8.23.4, minimatch to 11.0.31, and tar to 8.2.3 to clear npm audit advisories in the image runtime tree, staged for the next image release and not yet in the published v0.8.0 image. [Sandbox changelog](/docs/reference/changelog/sandbox/)
- **Sandbox image v0.8.0 ships** Sandbox image v0.8.0 embeds SDK 0.12.0, moves every variant from Node.js 26.14.0 to 26.15.1 to fix the critical JSON.parse() memory-corruption vulnerability (CVE-2026-143945), and updates hono from 4.13.23 to 4.13.27 to clear the low-severity AWS Lambda adapter advisory (GHSA-fchq-xxfc-3c5m). This SDK release's dependency patches are not yet in a published image. [Sandbox changelog](/docs/reference/changelog/sandbox/) · [Sandbox images](/docs/sandbox-images/)

### Commits

- fix(sandbox): patch vulnerable image dependencies (5bf611c)
- fix(sdk): patch vulnerable dependency trees (bda49b1)
- release(sandbox): v0.8.0 (5d432b9)

## SDK v0.12.0 — AmlRunError diagnostics, collapsing Block boundaries, and indented multiline values

Released 2026-12-28.

This release adds `AmlRunError` so failed or cancelled `runtime.run()` calls preserve their `runId` and partial `TraceSummary`, a breaking change for `catch` blocks that classify those errors directly. It also collapses `<Block />` prompt boundaries, propagates line indentation through `multiline` interpolations, and lands alongside Sandbox image v0.7.1 with staged Node.js 26.15.1 and `hono` 4.13.27 updates.

### Breaking changes

- **`runtime.run()` post-start rejections now throw `AmlRunError`** Callers catching errors from `runtime.run()` after the root evaluation trace starts now receive an `AmlRunError` carrying `runId`, the completed `status: "error"` `summary`, and the original rejection on `error.cause`. Update `catch` blocks around `runtime.run()` that classify errors directly (such as `error instanceof EvaluationError`, `WorkspaceConflictError.is(error)`, `error instanceof ParallelError`, or direct abort-reason comparisons) to inspect `error.cause` instead. `runtime.evaluate()`, `runtime.run()` success results, and pre-start `runtime.run()` failures (invalid options, an already-aborted `signal`, or a failing `start` listener) are unchanged. [Errors](/docs/errors/) · [Runtime reference](/docs/reference/runtime/)

### Highlights

- **Partial `TraceSummary` on failed `runtime.run()` calls** When `runtime.run()` fails or is cancelled after opening its root evaluation span—including mid-run Agent failures, timeouts, structured-output failures, cancellation, and `finish` listener errors—it now rejects with `AmlRunError`. The error exposes `runId`, the completed `status: "error"` summary (preserving normalized `usage`, `usageByModel`, `providerUsage`, `acpToolCalls`, timings, and cleanup outcomes from completed work), the original failure on `cause`, and a cause-chained `message`; `AmlRunError.is(error)` recognizes it across duplicated SDK copies. Update `catch` blocks that classify errors directly (such as `EvaluationError`, `WorkspaceConflictError`, `ParallelError`, or abort-reason comparisons) to inspect `error.cause`. `runtime.evaluate()`, `runtime.run()` successes, and pre-start failures such as invalid options, an already-aborted signal, or a failing start listener are unchanged. [Errors](/docs/errors/) · [Runtime reference](/docs/reference/runtime/) · [Observability](/docs/observability/)
- **Collapsing `<Block />` boundaries and indented multiline interpolations** `<Block />` collapses adjacent, nested, and `<Parallel />`-crossing boundaries to one blank line (`"\n\n"`) and omits leading or trailing blank lines at the outer edges of evaluations, Agent prompts, `System`, `FollowUp`, and enclosing tagged Blocks; stray horizontal spaces immediately outside boundaries are trimmed while ordinary JSX text stays verbatim. `multiline` propagates line indentation onto continuation lines of multiline interpolated strings and AML values when the interpolation sits on an indented line, keeping indented Markdown lists aligned without stacking blank lines. Empty Blocks act as one separator between content and render empty at outer edges. [Block reference](/docs/reference/primitives/block/)
- **Sandbox image v0.7.1 ships; security runtime updates staged** Sandbox image v0.7.1 embeds SDK 0.11.0 and overrides `semver` to 7.8.6 to clear the production audit gate. The repository image package and next Sandbox release notes now pin Node.js 26.15.1, fixing the critical `JSON.parse()` memory-corruption vulnerability (CVE-2026-143945), and `hono` 4.13.27, clearing the AWS Lambda adapter advisory (GHSA-fchq-xxfc-3c5m). The published v0.7.1 image still ships Node.js 26.14.0 and `hono` 4.13.23, and these SDK changes are not yet in a published image. [Sandbox changelog](/docs/reference/changelog/sandbox/) · [Sandbox images](/docs/sandbox-images/)

### Commits

- feat(sdk)!: #74 wrap failed runtime.run() rejections in aml run error (39b76f9)
- docs(sandbox): list the node 26.15.1 and hono 4.13.27 updates in the release notes (#76) (855ca40)
- feat(sdk): collapse block boundaries and indent multiline interpolations (da2f783)
- release(sandbox): v0.7.1 (c34685a)

## SDK v0.11.0 — Structured loggers, normalized token usage, and runtime run results

Released 2026-12-18.

This release adds built-in JSON and line trace loggers with semantic normalization and granular content controls, normalized token usage summaries with active model attribution, top-level schema evaluation and `runtime.run()` results with per-call trace sinks, and readable `EvaluationError` cause messages. OpenCode now applies headless defaults, and Sandbox image v0.7.0 ships OpenCode 2.5.1 with embedded SDK 0.10.0 while these SDK changes remain unpublished in the image.

### Highlights

- **Structured loggers, trace normalization, and usage attribution** `createJsonLogger()` emits flat NDJSON and `createLineLogger()` emits flat plain-text lines, both built on the run-isolated `createTraceNormalizer()`. The normalizer drops ACP wire noise, correlates tool calls by `toolCallId` with status and duration even when content capture is off, skips JSX wrapper spans by default while honoring `Component.displayName`, and accepts granular `captureContent` controls (`{ prompts, thoughts, messages, tools }`) plus `maxContentLength` (unlimited by default for JSON, 500 characters for line logs, 0 for unlimited). Trace summaries now include provider-agnostic usage totals and `usageByModel` grouped by provider and model, using the active model resolved during ACP session setup; usage is omitted when no provider reports recognized counters, and pricing, currency, and billing are never inferred. Content capture remains off by default. [Observability](/docs/observability/) · [Application observability cookbook](/docs/cookbook/application-observability/) · [Production operations](/docs/production/operations/)
- **Top-level schema evaluation, `runtime.run()`, per-call tracing, and readable errors** `runtime.evaluate(tree, { schema })` resolves to schema-inferred output when the tree resolves to a single outer `<Agent />` with no adjacent text, and `runtime.run()` returns `{ output, runId, summary }` for the same call. Both accept a per-call trace sink scoped exclusively to that evaluation and isolated from concurrent runs. `EvaluationError.message` now appends readable underlying `Error` cause messages while preserving the full `.cause` chain. [Runtime reference](/docs/reference/runtime/) · [Structured output cookbook](/docs/cookbook/structured-output/) · [Errors](/docs/errors/)
- **OpenCode headless configuration defaults** `opencodeAgent()` now starts from defaults that disable OpenCode's hidden title agent, automations, background compaction, session sharing, snapshots, auto-updates, and session warming, avoiding hidden side-model calls and background activity in one-shot evaluations. Caller config settings merge on top, including nested `agents.title` and `compaction` fields, so each feature can be opted back in explicitly. [OpenCode Agent](/docs/providers/agents/opencode/)
- **Sandbox image v0.7.0 ships** The Sandbox image bundles OpenCode 2.5.1 through `@opencode/cli`, embeds SDK 0.10.0, and overrides `protobufjs` to 8.8.1. These SDK changes are not yet included in a published image. [Sandbox changelog](/docs/reference/changelog/sandbox/) · [Sandbox images](/docs/sandbox-images/)

### Commits

- test(sdk): update smoke default image and agent models (427c8df)
- feat(sdk): add granular logger content options and active model tracking (bdbaeda)
- feat(sdk): add normalized token usage, trace normalizer, and json and line loggers (4dbf6c8)
- feat(sdk): add runtime schema, per-call trace, run result, and error cause surfacing (8f65d71)
- feat(agent-opencode): apply headless opencode config defaults (71e74e6)
- release(sandbox): v0.7.0 (0edb2d5)

## SDK v0.10.0 — OpenCode v2 provider and ordered permission rules

Released 2026-12-10.

The SDK moves its built-in OpenCode provider and typed configuration to OpenCode v2, replacing tool and permission tables with ordered last-match-wins rules and changing how native configuration and model variants are expressed. OpenCode v2 permissions, usage, tool names, and Code Mode MCP calls are covered end to end, while the Sandbox line releases v0.6.4 and stages OpenCode 2.5.1 for the next image.

### Highlights

- **OpenCode configuration now targets v2** Existing `opencodeAgent({ config })` values need migration. Top-level `tools` and `permission` tables, including their `agents.aml` counterparts, become ordered `permissions` rules such as `{ action: "subagent", resource: "*", effect: "deny" }`; v2 names `shell` and `subagent` replace `bash` and `task`, and `edit` covers `write` and `patch`. Native sections also move to `agents`, `providers`, `mcp.servers`, string-array `skills`, `commands`, `plugins`, and `snapshots`, and the SDK no longer ships `@opencode-ai/sdk`. [OpenCode Agent](/docs/providers/agents/opencode/)
- **Model variants select ACP model and effort** A `provider/model#variant` shorthand or structured `{ providerID, model, variant? }` selection now sets the base ACP `model` and applies the variant through the separate `effort` option, instead of folding both into one model string. Launch also changes to `opencode acp <args>`, with the working directory passed through ACP `session/new` and explicit `XDG_CACHE_HOME` preserved. [OpenCode Agent](/docs/providers/agents/opencode/) · [Agent reference](/docs/reference/primitives/agent/)
- **OpenCode v2 behavior is covered end to end** Integration tests exercise ordered rules at global and `agents.aml` layers, staged Include and Skill reads under external-directory denial, multi-step usage and tool-call summaries, and v2 tool names and inputs. Kitchen-sink smoke also detects MCP calls inside OpenCode v2's `execute` Code Mode tool through completed `tool_call_update` metadata. [OpenCode Agent](/docs/providers/agents/opencode/) · [Compatibility](/docs/compatibility/)
- **Sandbox v0.6.4 ships; OpenCode 2.5.1 is staged** Sandbox image v0.6.4 embeds SDK 0.9.3 with Node.js 26.14.0, npm 12.2.3, refreshed Agent runtimes, patched dependencies, and safer keyless signing. The repository image package now pins OpenCode 2.5.1 and overrides `protobufjs` to 8.8.1 for the next image release; the published v0.6.4 image still bundles OpenCode 1.19.6, and this SDK release is not yet in a published image. [Sandbox changelog](/docs/reference/changelog/sandbox/) · [Sandbox images](/docs/sandbox-images/)

### Commits

- test(sdk): detect opencode v2 code mode mcp calls in kitchen-sink smoke (368544a)
- build(sandbox): upgrade bundled opencode cli to v2.5.1 (b3ecfa0)
- fix(agent-opencode): split model variants into acp model and effort options (43d72f5)
- fix(sandbox): override protobufjs to clear npm audit gate (2f0e477)
- test(agent-opencode): #70 verify opencode v2 permissions, usage, and tool names (c91241a)
- feat(agent-opencode)!: #70 migrate provider and config to opencode v2 (92e89fb)
- release(sandbox): v0.6.4 (9d8118f)

## SDK v0.9.3 — Daytona SDK v2 migration and refreshed provider runtimes

Released 2026-12-08.

This release migrates the Daytona Sandbox provider to `@daytona/sdk` v2, advances the SDK's ACP and tar runtimes, updates Copilot to its 1.0.122 session-sync flag, and refreshes the OpenCode, Modal, and S3 clients. The Sandbox image reaches v0.6.3 with embedded SDK 0.9.2, while the next image package pins Node.js 26.14.0, npm 12.2.3, and newer Agent runtimes.

### Highlights

- **Daytona Sandbox moves to `@daytona/sdk` v2** `daytonaSandbox()` now targets `@daytona/sdk` 2.9.0 and accepts either a root `Daytona` or a `DaytonaV2Client`. The `DaytonaSandboxCreateOptions` type and its `createOptions` option are removed; creation timing, region, resources, environment, and network policy now belong in `create`, which takes Daytona v2 image, build, or snapshot options. `image` accepts a registry reference, registered image name or ID, or an `ImageBuilder`, and `snapshot` is a name or ID string. Commands and file operations use v2's shell-free argv process APIs and absolute filesystem paths, so the guest Workspace is now the absolute `$HOME/workspace` rather than the previous relative `workspace` root. Spawned processes gain real stdin close, separate stdout and stderr, and a 137 exit code when killed. Code using `createOptions`, the old client shape, or the relative guest root must migrate. [Daytona Sandbox](/docs/providers/sandboxes/daytona/) · [Sandbox images](/docs/sandbox-images/)
- **ACP v2, tar v8, and refreshed provider clients** The SDK now builds against `@agentclientprotocol/sdk` 2.13.0, using its `/unstable` type entrypoint, and `tar` advances to 8.1.5; Workspace archive validation and extraction keep their entry, size, path, and compression-ratio checks. OpenCode advances `@opencode-ai/sdk` to 1.19.6, Modal to 0.12.0, the AWS S3 client to 3.1186.0, and the MCP SDK to 1.32.2. The Copilot provider pins `@github/copilot` 1.0.122 and replaces the removed `--no-remote` and `--no-remote-export` flags with `--sync-session=off`, disabling account-history sync while keeping invocation-private `COPILOT_HOME` behavior and permission bridging unchanged. [Copilot Agent](/docs/providers/agents/copilot/) · [OpenCode Agent](/docs/providers/agents/opencode/) · [Modal Sandbox](/docs/providers/sandboxes/modal/) · [S3 Workspace](/docs/providers/workspaces/s3/) · [Compatibility](/docs/compatibility/)
- **Sandbox image v0.6.3 and refreshed image package** Sandbox image v0.6.3 embeds SDK 0.9.2, bringing the OpenCode `reasoning_options` types and provider client patches to image-hosted workflows. The repository image package now pins Node.js 26.14.0 and npm 12.2.3, updates bundled runtimes (Claude Agent ACP 0.115.1, Codex ACP 2.13.0 with Codex 0.174.0, Copilot 1.0.122, GLM 1.19.0, OpenCode 1.19.6, Pi 1.8.0 with Pi ACP 0.0.35 and Pi MCP Adapter 7.0.1), and adds audit overrides for `@hono/node-server`, `basic-ftp`, `cross-spawn`, `hono`, `minimatch`, `tar`, and `ws`. These pins are staged for the next image release and are not yet in a published image. [Sandbox changelog](/docs/reference/changelog/sandbox/) · [Sandbox images](/docs/sandbox-images/)
- **Safer, more flexible Sandbox releases** Releases can skip only the credentialed live Agent smoke tests with `npm run release:sandbox -- --no-smoke`; dependency audits, builds, offline image checks, SBOM and provenance attestations, and signing still run, and the option works with `--recover`. Keyless signing now waits for both duplicated TTY handles to close before releasing the controlling descriptor, so Cosign no longer starts while terminal input is still open. [Sandbox changelog](/docs/reference/changelog/sandbox/)

### Commits

- build(sandbox): update node 26.14.0, npm 12.2.3, bundled agents, and audit overrides (ff8306d)
- build(provider): update modal, s3, and opencode client dependencies (602f806)
- feat(sdk): upgrade acp sdk to v2 and tar to v8 (b23fef5)
- feat(agent-copilot): use --sync-session=off for copilot cli 1.0.122 (62140ff)
- feat(sandbox-daytona)!: migrate to @daytona/sdk v2 (22aab18)
- fix(sandbox): close signing terminal handles safely (0ce933b)
- release(sandbox): v0.6.3 (64e47d1)
- feat(sandbox): add no-smoke release option (3f831cc)
- build(sandbox): embed sdk 0.9.2 (a624e87)

## SDK v0.9.2 — Provider dependency patches and OpenCode reasoning options

Released 2026-11-10.

This release adds model-level reasoning controls to `OpenCodeConfig` and advances the bundled provider clients: OpenCode to 1.19.4, Modal to 0.11.1, and the Pi MCP adapter to 5.3.2. The OpenCode executable carries the bundled Bun security fixes, the Copilot provider stays on its verified 1.0.98 baseline, and the Sandbox image v0.6.2 embeds SDK 0.9.1, so these SDK changes are not yet in a published image.

### Highlights

- **OpenCode model reasoning controls** Model entries in `OpenCodeConfig` now accept `reasoning_options`, which OpenCode uses to derive a model's selectable reasoning variants. The field supports named effort levels (`{ type: "effort", values }`), on-or-off reasoning (`{ type: "toggle" }`), and a token budget (`{ type: "budget_tokens", min?, max? }`). The value passes through AML's captured JSON-compatible config, and models that omit it keep their existing behavior. [OpenCode Agent](/docs/providers/agents/opencode/)
- **Provider dependency patch updates** OpenCode runtime and SDK advance to 1.19.4 in both `opencode-ai` and `@opencode-ai/sdk`, the Modal client advances to 0.11.1, and the Pi MCP adapter advances to 5.3.2. OpenCode 1.19.4 bundles the Bun security fixes. The Copilot provider remains on its verified CLI 1.0.98 baseline with the `--no-remote` and `--no-remote-export` launch flags; the 1.0.103 flag change was reverted to preserve compatibility with the published SDK. [OpenCode Agent](/docs/providers/agents/opencode/) · [Modal Sandbox](/docs/providers/sandboxes/modal/) · [Pi Agent](/docs/providers/agents/pi/)
- **Sandbox image update and hardening** Sandbox image v0.6.2 embeds SDK 0.9.1, bringing the OpenCode native permission and staged-input fixes to image-hosted workflows. The image's next release also patches bundled agent dependencies, including Pi 1.5.0 and `@hono/node-server` 2.1.5, replaces npm's separately bundled `ip-address`, and makes CI fail when the installed Node.js or npm release diverges from the repository pins. [Sandbox changelog](/docs/reference/changelog/sandbox/) · [Sandbox images](/docs/sandbox-images/)

### Commits

- fix(sandbox): patch bundled agent dependencies (3ee9315)
- test(sandbox): verify patched adapters and npm version (382da67)
- fix(agent-copilot): preserve published sdk compatibility (397ea91)
- docs(sandbox): record http parsing and validation fixes (2a6da17)
- fix(sandbox): patch npm bundled ip-address to 10.7.4 (26efb2b)
- build(sandbox-modal): update client to 0.11.1 (a0cca72)
- build(agent-pi): update mcp adapter to 5.3.2 (ec048d5)
- fix(agent-copilot): update cli and session sync flags (3f36ae9)
- fix(agent-opencode): update runtime and sdk to 1.19.4 (1753f88)
- test(agent-opencode): fix macOS temp paths and hook git leaks in permission tests (#66) (85bfd9e)
- docs(sandbox): seed next release notes for node 26.12.1 (adff312)
- test(sandbox): assert the image node version (a0bae2f)
- test(agent-opencode): allow slower native startup in ci (c072812)
- release(sandbox): v0.6.2 (74b19bb)
- build(sandbox): embed sdk 0.9.1 (2ffd83f)

## SDK v0.9.1 — OpenCode native permissions and staged input access

Released 2026-10-20.

This release preserves caller-supplied OpenCode permissions while keeping AML denials authoritative, makes invocation-staged Includes and Skill packages readable under native external-directory denial, and adds CI coverage for the real OpenCode permission path. The Sandbox image moves through v0.6.0 to v0.6.1, which embeds SDK 0.9.0.

### Highlights

- **OpenCode native policy now survives translation** `opencodeAgent()` folds top-level and `agent.aml` `tools` and `permission` settings into OpenCode's permission rules, covering scalar permission strings, granular rules, `external_directory` maps, and legacy `write`/`patch` aliases. Other native `agent.aml` fields are retained, `prompt` stays unset so OpenCode's coding prompt is preserved, and AML's portable denials are applied last under OpenCode's last-rule-wins behavior; empty native `tools` maps prevent a wildcard or alias from overriding an AML `edit` denial. The real permission integration suite now runs in CI against the pinned binary and a local model instead of being gated behind `AML_OPENCODE_SMOKE`. [OpenCode Agent](/docs/providers/agents/opencode/)
- **Staged Includes and Skills stay readable under external deny** Staged inputs are privately associated with their AgentRequest through a non-enumerable `Symbol.for` registry, adding no public `AgentRequest` field. The OpenCode provider uses that association to allow only the invocation-private directory holding each staged `<Include />` and each staged `<Skill />` package under `permission.external_directory: "deny"`. Unrelated paths stay denied, including files outside a staged Skill package, while JavaScript Tools and structured output continue to work in the same run. [Include reference](/docs/reference/primitives/include/) · [Skill reference](/docs/reference/primitives/skill/)
- **Sandbox image refreshes through v0.6.1** Sandbox v0.6.0 rebuilds every variant on a refreshed Debian Bookworm runtime base and pins transitive `basic-ftp` to 6.2.3 for the release toolchain without changing embedded Agent runtimes or documented workflows. v0.6.1 embeds SDK 0.9.0, bringing the Claude Agent provider, ACP failure diagnostics, and per-prompt usage summaries into image-hosted workflows. The SDK fixes in this entry are not yet part of the published image. [Sandbox changelog](/docs/reference/changelog/sandbox/) · [Sandbox images](/docs/sandbox-images/)

### Commits

- test(agent-opencode): run native permission regressions in ci (1ec24a4)
- fix(agent-opencode): preserve native permission configuration (d2854a4)
- fix(sdk): associate staged inputs with agent requests (32f8af6)
- release(sandbox): v0.6.1 (e07ed9b)
- build(sandbox): embed sdk 0.9.0 (5e0dadb)
- release(sandbox): v0.6.0 (c263d88)

## SDK v0.9.0 — Claude Agent provider, durable ACP diagnostics, and per-prompt usage

Released 2026-10-16.

SDK 0.9.0 adds Claude as a built-in Agent provider, lets custom ACP profiles forward vendor session metadata, and makes ACP failures and provider usage observable end to end: failed invocations now carry ordered prompt snapshots through the exported `AcpAgentError`, and run summaries preserve usage from every completed prompt. Adapter baselines advance and the Sandbox image carries its dependency hardening forward.

### Highlights

- **Claude joins as a built-in Agent provider** `claudeAgent()` launches the maintained `claude-agent-acp` adapter through the shared ACP lifecycle, alongside Codex, Copilot, GLM, OpenCode, and Pi. It resolves `apiKey`/`oauthToken` into `ANTHROPIC_API_KEY`/`CLAUDE_CODE_OAUTH_TOKEN`, writes the effective model as `ANTHROPIC_MODEL`, and keeps `CLAUDE_CONFIG_DIR` and `HOME` invocation-private so AML never reads the operator's `~/.claude` login. System content is appended to Claude Code's preset prompt and narrowed permissions become `disallowedTools`, both sent as `session/new` metadata; ACP permission requests are answered `allow_once` so the adapter never persists an allow-always rule into project settings. The adapter is not open source and ships under Anthropic's legal agreements, so AML does not install it implicitly. The same change adds `AcpAgentLaunch.sessionMeta`, letting any custom ACP profile forward vendor-defined `_meta` unchanged with `session/new`. [Claude Agent reference](/docs/providers/agents/claude/) · [Provider authoring](/docs/reference/provider-authoring/) · [Compatibility](/docs/compatibility/)
- **ACP failures preserve received output and name the fix** A new exported `AcpAgentError`, nested under the Agent's identity-bearing `EvaluationError.cause`, keeps the `sessionId` and immutable `attempts` in execution order, including a failed partial response, with received `text`, `messages` when the adapter supplied boundaries, and `stopReason` once a prompt completed. The original protocol or submission error stays as `AcpAgentError.cause`, caller cancellation keeps its original reason, and attempt text stays out of metadata-only traces. The structured-output repair now runs only after an ACP `end_turn`, so refusal, cancellation, and exhausted limits never trigger another prompt. Mismatched session configuration values now also list the advertised values in the error instead of a bare rejection. [Observability](/docs/observability) · [Error handling](/docs/errors) · [Runtime reference](/docs/reference/runtime)
- **Usage from every completed ACP prompt** `createTraceSummaryCollector()` preserves each completed ACP prompt's serialized provider usage exactly once, including a structured-output repair prompt, and keeps completed samples even when a later repair fails or is cancelled, falling back to the turn span's usage attribute when no prompt-completion usage exists. Missing usage adds no entry, and `providerUsage.length` is neither the authored-turn count nor the underlying model-request count. [Observability](/docs/observability)
- **Refreshed provider baselines and hardened Sandbox image** Adapter baselines advance to `@agentclientprotocol/claude-agent-acp` 0.91.0, `@agentclientprotocol/codex-acp` 2.2.2 with `@openai/codex` 0.162.1, `@github/copilot` 1.0.98, `glm-acp-agent` 1.15.0, `opencode-ai`/`@opencode-ai/sdk` 1.19.0, and `pi-acp` 0.0.34 with `pi-mcp-adapter` 5.3.1, with ACP SDK 1.8.0, MCP SDK 1.32.1, and routine SDK library bumps. The Sandbox image carries the v0.5.1 fixes (patched `fast-uri` and `qs`) and v0.5.2 (embedded OpenCode 1.18.30 and patched transitive `hono`), plus a refreshed Debian Bookworm base image and a `basic-ftp` override to patched 6.2.3. [Sandbox changelog](/docs/reference/changelog/sandbox) · [Sandbox images](/docs/sandbox-images/)

### Commits

- fix(sandbox): override basic-ftp to patched 6.2.3 (0595c98)
- build(sandbox): refresh debian bookworm base image (e63f4b5)
- build(sdk): update vite-plugin-dts to 5.1.2 (0d7c83b)
- build(agent-pi): update pi-mcp-adapter to 5.3.1 (c56a6a7)
- build(agent-pi): update pi-acp to 0.0.34 (61e6e5b)
- build(agent-opencode): update opencode-ai to 1.19.0 (92e70a4)
- build(agent-glm): update glm-acp-agent to 1.15.0 (12147bc)
- build(agent-copilot): update @github/copilot to 1.0.98 (c9a2b02)
- build(agent-codex): update @agentclientprotocol/codex-acp to 2.2.2 (15855cd)
- build(agent-codex): update @openai/codex to 0.162.1 (6dcc8db)
- build(agent-claude): update @agentclientprotocol/claude-agent-acp to 0.91.0 (79ad05d)
- build(agent-opencode): update sdk to 1.19.0 and align config (94d11c7)
- build(sdk): update yaml to 2.9.1 (bb539ac)
- build(sdk): update typebox to 1.3.37 (ffdde07)
- build(sdk): update p-limit to 7.3.3 (18e8cfe)
- build(sdk): update hookable to 6.1.2 (1acfd30)
- build(sdk): update globby to 16.2.4 (dbf12ad)
- build(sdk): update execa to 10.1.1 (0146ebc)
- build(sdk): update @modelcontextprotocol/sdk to 1.32.1 (9cc866f)
- build(sandbox-modal): update modal to 0.11.0 (bf86b75)
- build(sandbox-daytona): update @daytona/sdk to 0.224.1 (cdc55a5)
- build(sdk): update @aws-sdk/client-s3 to 3.1152.0 (897b4bb)
- build(sdk): update agent client protocol sdk to 1.8.0 (cc5daa1)
- feat(agent-claude): add claude agent acp provider (#60) (d1bd44c)
- release(sandbox): v0.5.2 (ba91730)
- build(sandbox): update patched hono lock (facfe37)
- build(sandbox): upgrade opencode to 1.18.30 (9c3b28e)
- fix(sdk): surface advertised acp configuration values (00c0dc9)
- test(sdk): verify process failure messages survive wrapping (4cd1ff9)
- fix(sdk): preserve acp prompt diagnostics on failure (4a3227d)
- fix(sdk): #55 preserve usage from every completed acp prompt (8d697cc)
- release(sandbox): v0.5.1 (938b111)

## SDK v0.8.1 — Typed AML authoring, configurable Tool prefixes, and structural multiline Blocks

Released 2026-09-04.

SDK 0.8.1 rounds out the authoring surface with a type-only AML namespace for declaring application-owned components, makes the model-facing prefix for bridged JavaScript Tools a configurable runtime option, and lets `<Block />` preserve authored multiline prompt structure without leaking TypeScript indentation. The Sandbox image carries the v0.5.0 release improvements and pins patched transitive dependencies.

### Highlights

- **Type-only component authoring with AML** Import type `AML` from `@aml-jsx/sdk` to type application components that return sync or async AML. `AML.Component<Props>` never adds an implicit children prop, so a component with no generic stays a leaf; `AML.PropsWithChildren<Props>` opts into optional nested content and `AML.PropsWithRequiredChildren<Props>` requires it, with explicit AML-empty values (`null`, `undefined`) still valid. The merged namespace is type-only and adds no runtime export, so `AmlRenderable` remains the descriptive equivalent. [AST reference](/docs/ast)
- **Configurable Tool prefixes** A new `toolPrefix` option on `AmlRuntime` sets the invocation-owned MCP server name that qualifies JavaScript Tools bridged to the model, defaulting to `"aml"` (an empty string also selects the default); for example `toolPrefix: "review"` exposes `review_get_pull_request` in OpenCode and `review-get_pull_request` in Copilot. Non-empty prefixes must be trimmed, and a prefix that collides with an MCP server granted to the same Agent now throws instead of silently renaming, with the OpenCode profile reserving its locally configured MCP names so collisions surface loudly. [Runtime reference](/docs/reference/runtime)
- **Structural multiline prompt content** `<Block multiline>` dedents one direct template-literal string child while preserving headings, paragraphs, blank lines, list boundaries, and deeper indentation; the `multiline` template tag applies the same dedentation while keeping interpolated AML values as renderables instead of stringifying them. Because TypeScript collapses whitespace in natural JSX text before AML receives it, the braces and template literal are required to keep line breaks intact. [Block reference](/docs/reference/primitives/block)
- **Hardened Sandbox dependencies** The Sandbox image pins patched transitive dependencies (`fast-uri`, `qs`) and includes the v0.5.0 release improvements for keyless signing and Docker Hub overview synchronization. [Sandbox changelog](/docs/reference/changelog/sandbox)

### Commits

- feat(sdk): add aml component authoring types (5a06641)
- fix(sandbox): update vulnerable transitive dependencies (b468b46)
- fix(sdk): clarify tool prefix validation (97cf6b2)
- feat(sdk): configure the tool prefix (c2588f8)
- fix(sdk): avoid ambient mcp name collisions (fa7ad26)
- fix(sdk): use compact collision-safe tool names (b97bb89)
- docs(sdk): #48 clarify multiline jsx boundary (c8116d6)
- test(sdk): #48 cover multiline edge cases (4e253d0)
- feat(sdk): #48 add multiline block authoring (14d763c)
- feat(sdk): #48 preserve multiline prompt structure (0ae5313)
- release(sandbox): v0.5.0 (b6ad4ab)

## SDK v0.8.0 — Explicit authoring boundaries and real Agent Skills

Released 2026-09-01.

SDK 0.8.0 is a breaking authoring release that separates prompt structure, file inclusion, filesystem materialization, and Agent capabilities into distinct AML primitives. It replaces the old inline-text `<Skill />` contract with staged Agent Skills, adds bounded live file inclusion and exact prompt blocks, and carries the same filesystem behavior across Workspaces and Sandboxes.

### Breaking changes

- **`<Skill />` now declares a package instead of prompt text.** `src` must point to a local Agent Skill package whose root `SKILL.md` supplies its canonical name and description; AML stages the complete package for one Agent session and never inlines its body. Migrate `<Skill src="./review.md" />` to `<Include src="./review.md" />`, and replace inline Skill children with ordinary AML text or `<Block />`. [Skill reference](/docs/reference/primitives/skill/) · [Include reference](/docs/reference/primitives/include/)
- **`<File />` now follows the nearest active filesystem.** A File inside a Sandbox writes the live guest instead of failing because it is not directly owned by a Workspace, while a File outside a Sandbox still uses the active Workspace. Its props now require exactly one of resolved children or a local `src`; code that depended on Sandbox rejection or constructed the old props shape must migrate. [File reference](/docs/reference/primitives/file/) · [Sandbox and Workspace composition](/docs/cookbook/sandboxes-and-workspaces/)
- **Custom provider contracts add Skill and filesystem responsibilities.** `SandboxRuntime` implementations must provide bounded `readFile`, `stat`, `writeFile`, and `createFileStaging` operations, and direct `AgentRequest` fixtures must include `skills`. Every `AgentSkill` carries its owned `.agents` home, package directory, and `SKILL.md` path. Agent providers may opt into staged native discovery with `skillDiscovery: "native"`; providers that do not opt in receive AML's metadata fallback. [Provider authoring](/docs/reference/provider-authoring/) · [Agent provider selection](/docs/providers/agents/)

### Highlights

- **Bounded live file inclusion with `<Include />`** Read an application-owned file with `src` or a file from the active Workspace or Sandbox with `path`. Valid UTF-8 content at or below `maxBytes` is inlined; oversized application and host-Workspace bytes are staged for the Agent without decoding, while an active Sandbox keeps its live file and renders a cwd-relative read instruction. [Include reference](/docs/reference/primitives/include/)
- **Exact prompt separation and named sections with `<Block />`** A Block contributes exactly one blank line before and after its resolved children, including an empty Block's two newline characters. Its optional `tag` wraps content in a kebab-cased XML-style section for the model without creating another capability, instruction-priority, lifecycle, or control-flow scope. TypeScript remains the control language for conditions and mapping. [Block reference](/docs/reference/primitives/block/)
- **Progressively discovered Agent Skills** Codex and OpenCode discover invocation-private staged packages through their native Skill mechanisms; other built-in providers receive the canonical metadata and staged `SKILL.md` path as fallback guidance. Source packages remain immutable and every staging root is released with its Agent session. [Skill reference](/docs/reference/primitives/skill/) · [Codex Agent](/docs/providers/agents/codex/) · [OpenCode Agent](/docs/providers/agents/opencode/)
- **A documented composition and collection model** The guides now distinguish returning AML to compose naturally from awaiting component-local `evaluate(...)` to collect a nested result before later TypeScript runs. A production-shaped code-review example applies that model with materialized evidence, bounded Includes, real Skills, parallel typed reviewers, and final synthesis. [Component bodies descend; results ascend](/docs/concepts/#component-bodies-descend-results-ascend) · [Code-review workflow](/docs/cookbook/code-review-workflow/)

### Commits

- fix(sdk): keep block separators deterministic (303c5f3)
- fix(sdk): keep oversized includes agent-readable (9418950)
- fix(sdk): allow skills after follow-up descriptors (e5c29ba)
- feat(sdk): add named prompt blocks (60ce5e8)
- fix(sandbox-daytona): reject unsafe file destinations (45cc4fc)
- fix(agent-codex): use agent-owned skill home (951ec71)
- fix(sdk): stage oversized includes without decoding (e05acf4)
- refactor(sdk): simplify skill discovery capability (62c6548)
- feat(sdk): expose agent-owned skill home (ef90c65)
- refactor(sdk): make filesystem path ownership explicit (328fde8)
- fix(sandbox-modal): reject directory file destinations (72ca287)
- test(sdk): exercise authoring primitives in kitchen sink (9ee3891)
- feat(sdk): add filesystem authoring primitives (c7e4b6f)
- feat(sandbox): sync Docker Hub overview (02b39dc)
- feat(sandbox): automate release changelogs (3fb9674)
- fix(sandbox): restore browser signing flow (5619a72)
- fix(sandbox): await signing confirmation safely (cbb51ee)
- fix(sandbox): gate keyless image signing (41d9f8a)
- release(sandbox): v0.4.1 (3c821a0)
- release(sandbox): v0.4.0 (2653164)
- feat(sandbox): add per-agent image variants (1246c8c)
- release(sandbox): v0.3.4 (b5e046a)

## SDK v0.7.2 — A documented and verified public API

Released 2026-08-31.

This release requires a documented public contract and backs it with a gate: every declaration `@aml-jsx/sdk` exports, and every locally-owned type shape reachable from it, must carry an adjacent JSDoc block, enforced during the SDK's lint task and guarded by conformance tests.

### Highlights

- **Documented public API contract** Every symbol exported from `@aml-jsx/sdk`, together with every locally-owned type shape reachable from it through references and inheritance, now carries an adjacent JSDoc block that explains its purpose, defaults, and constraints. Coverage spans the package root, `testing`, `jsx-runtime`, and `jsx-dev-runtime` entrypoints across the Agent, Sandbox, Workspace, Tool, MCP, Script, Skill, FollowUp, Loop, Parallel, context, evaluation, observability, and testing surfaces. [Runtime reference](/docs/reference/runtime) · [Testing reference](/docs/reference/testing)
- **A documentation gate on the SDK lint task** A new `docs:check` audit is wired into the SDK's `lint` task. It builds the SDK, walks the resolved public type graph from the public entrypoints, and fails with a location-stamped list of any exported declaration or locally-owned nested shape missing JSDoc. The check follows recursion with cycle protection so a documented public property cannot conceal an undocumented nested type, and references owned by dependencies remain out of scope. Conformance tests guard the checker against both rejecting undocumented shapes and accepting correctly documented ones.

### Commits

- tools(sdk): enforce public api documentation (1917391)
- docs(sdk): document public api contracts (2562b57)
- release(sandbox): v0.3.3 (e964822)
- release(sandbox): v0.3.2 (ae6ca89)
- release(sandbox): v0.3.1 (1a762b1)

## SDK v0.7.1 — Preserved OpenCode native tools and ACP tool-call summaries

Released 2026-08-29.

This patch keeps caller-disabled native OpenCode tools intact while retaining AML's portable permission denials as the final authority, and extends run summaries with a content-free tally of ACP tool-call starts.

### Highlights

- **OpenCode preserves caller-disabled native tools** The OpenCode profile no longer overwrites the tool map with a blanket `*: true` that discarded disabled native tools. It now merges native tool choices from both the top-level `tools` config and the `agent.aml.tools` layer before applying AML's portable permission denials, which remain the final authority. [OpenCode Agent](/docs/providers/agents/opencode/)
- **ACP tool-call summaries** `createTraceSummaryCollector()` now also counts ACP tool-call starts (`acp.session.update` with `tool_call`) from the trace stream, exposing each run's `acpToolCalls` as a content-free total and per-name breakdown alongside the existing span aggregates. [Observability](/docs/observability)

### Commits

- fix(agent-opencode): #36 preserve disabled native tools (96eb4b6)
- feat(sdk): #34 summarize acp tool calls (32560de)
- release(sandbox): v0.3.0 (ca0b7a2)

## SDK v0.7.0 — Parallel branches, callable Tools, and per-Agent timeouts

Released 2026-08-29.

This release introduces an explicit concurrency boundary, makes defined Tools callable from application code, adds per-Agent execution timeouts and diagnostic names, and correlates application work and run summaries in the trace stream. It also keeps structured output reliable for nested Agents and hardens permission inheritance for Codex and OpenCode subagents.

### Highlights

- **Parallel branches with an explicit concurrency boundary** New `<Parallel />` evaluates independent text-producing branches concurrently, so branches may finish in any order but contribute successful text in authored order. It waits for every branch and its Sandbox/Workspace cleanup before resolving, and surfaces any rejection as one exported ParallelError whose failures keep the authored branch index and cause. Caller cancellation still propagates, and maxConcurrentAgents remains the single limit on provider calls. [Parallel reference](/docs/reference/primitives/parallel) · [Explicit concurrency](/docs/concepts/#explicit-concurrency)
- **Defined Tools are now callable from application code** The `defineTool()` result becomes both a model-grantable Tool and a directly callable function usable inside an active component without an enclosing `<Agent />` or `<Tool />`. Calls share the same execution path, schema-validating input and revalidating and snapshotting output while inheriting cancellation and tracing, and never grant the Tool to a model. Granted Tools must reference the exact callable returned by `defineTool()`. [Tool reference](/docs/reference/primitives/tool) · [Tool or MCP](/docs/cookbook/tool-or-mcp)
- **Application observability across the trace stream** Components can time custom phases with `withTraceSpan()`, and `createTraceSummaryCollector()` derives content-free per-run summaries keyed by an explicit `runId`, with `deleteRun()` to release them. Preserved ACP message boundaries and a bounded repair turn keep structured results reliable for nested Agents. Telemetry sink failures stay isolated on `onTraceError` and never change the workflow result. [Observability](/docs/observability) · [Application observability cookbook](/docs/cookbook/application-observability)
- **Per-Agent execution timeouts and diagnostic names** A `timeoutMs` prop bounds a provider session after it acquires a scheduler slot, aborting on the earliest of timeout or enclosing cancellation and surfacing a timeout reason with elapsed `timeoutMs` in the trace. A `name` prop adds optional, non-unique diagnostic metadata for relating traces and failures to workflows, never reaching the prompt or system instructions. [Agent reference](/docs/reference/primitives/agent)
- **Delegated subagents inherit restricted permissions** Codex and OpenCode now deny restricted delegation so native child sessions cannot widen the portable AML permission set. OpenCode maps read-only filesystem, no shell, or no network into inherited edit, bash, and web deny rules; Codex keeps restricted subagents within the single AML-owned session. [OpenCode Agent](/docs/providers/agents/opencode) · [Codex Agent](/docs/providers/agents/codex)

### Commits

- feat(sdk): #30 add application observability (3f12335)
- feat(sdk): #29 make defined tools callable (c0a6a83)
- feat(sdk): #28 preserve acp message boundaries (cc67af7)
- test(sdk): cover parallel cleanup failures (0452df1)
- feat(sdk): #9 add explicit parallel boundary (a01a823)
- fix(sdk): verify acp session configuration (650ad0a)
- feat(sdk): #11 support nested structured output (0dadac0)
- fix(sdk): #22 repair missing structured output (c87e4f8)
- fix(agent-opencode): align acp launch with runtime requests (d1c9a0f)
- test(agent-codex): prove delegated sandbox inheritance (2d8bbaa)
- test(agent-opencode): prove delegated permission inheritance (d862248)
- fix(agent-codex): preserve restricted subagent delegation (d29dc5d)
- fix(agent-opencode): #20 inherit task permissions (e7494cd)
- fix(agent-codex): #20 prevent restricted subagent delegation (b188163)
- fix(agent-opencode): #20 prevent restricted task delegation (24e320b)
- fix(sdk): preserve cancellation during agent cleanup (bca0107)
- feat(sdk): #12 add per-agent execution timeouts (de044a9)
- feat(sdk): add agent diagnostic names (a20447b)
- release(sandbox): v0.2.0 (4f497bd)
- build(sandbox): update aml runtime (b0418e3)
- refactor(sandbox): align source and release lane (ca51b2e)

## SDK v0.6.0 — A portable Agent runtime image

Released 2026-08-18.

This release debuts AML's portable Agent runtime image, which packs the AML runtime and every built-in Agent provider into a published Docker image and becomes the basis for the SDK's sandbox smoke matrix. It also tightens standalone Copilot CLI launches so they never touch the operator's home directory.

### Highlights

- **New `aml-agent-sandbox` runtime image** AML now ships a ready-to-run Docker image, `wearesingular/aml-agent-sandbox`, with Docker Hub as the canonical stable registry for semantic versions and `latest` (each stable release includes provenance and an SBOM) and a mutable `dev` tag on GHCR. It is a Debian Bookworm/glibc runtime with Node.js 26, Python 3, Git, common shell/network/archive tools, and the codex, copilot, glm, opencode, and pi ACP executables pinned to the versions validated by the SDK's smoke matrix. It runs as the unprivileged `aml` user and ships its license and third-party notices. [Sandbox images](/docs/sandbox-images/) · [Image changelog](/docs/reference/changelog/sandbox/)
- **Run clean mounted workflows with the embedded AML runtime** The image embeds the `aml` CLI and `@aml-jsx/sdk`, and points `/node_modules` at the embedded dependency tree so standard ancestor resolution keeps bare imports visible even when a provider bind-mounts over `/workspace`. A clean mounted TypeScript, TSX, or JavaScript workflow can therefore run (for example `aml run /workspace/workflow.tsx`) with no local `package.json`, `node_modules`, or installation. [Sandbox images](/docs/sandbox-images/)
- **Sandbox smoke matrix runs from the AML image** The SDK smoke matrix now exercises the Docker, Daytona, and Modal Sandboxes from the published AML Agent image (a `dev` tag on GHCR during development) instead of installing Agent executables per run, and supports pinning a specific image/tag. This keeps cross-provider compatibility checks aligned with the exact Agent versions the image ships. [Compatibility](/docs/compatibility/)
- **Invocation-private Copilot CLI home** The Copilot profile now also sets `HOME` to AML's invocation-private state directory, alongside `COPILOT_HOME`. Because the standalone `copilot` CLI extracts its bundled runtime through `HOME` before it reads `COPILOT_HOME`, isolating both keeps its credentials, permissions, and session state away from the operator's home directory. [Copilot Agent](/docs/providers/agents/copilot/)

### Commits

- refactor(agent-sandbox): simplify image release contract (77d0c87)
- test(workspace-local): allow slow ci child startup (0696711)
- refactor(agent-sandbox): simplify image checks (2435653)
- feat(agent-sandbox): embed aml runtime (c73a881)
- test(sdk): allow smoke matrix image pinning (71e81b4)
- fix(agent-sandbox): preserve buildx state during releases (571510b)
- test(sdk): use ghcr dev image for sandbox smoke (7516e36)
- release(agent-sandbox): make docker hub canonical (a682373)
- test(sdk): run sandbox matrix from aml image (5cfdc08)
- feat(agent-sandbox): add portable agent runtime image (01032c9)
- fix(agent-copilot): isolate standalone cli home (535f8d8)

## SDK v0.5.2 — Add GLM as a community agent provider

Released 2026-08-17.

GLM joins Codex, Copilot, OpenCode, and Pi as a fifth built-in agent provider. The new `glmAgent()` factory launches Z.ai GLM Coding Plan models through the registry-listed, community-maintained `glm-acp-agent` ACP adapter, with Z.AI Coding Plan authentication and invocation-private session state.

### Highlights

- **New `glmAgent()` factory function** Exported from `@aml-jsx/sdk`, `glmAgent()` creates a GLM agent provider with options for command, args, environment overlay, apiKey, model, baseUrl, maxTokens, and working directory. It launches the configured command (default `glm-acp-agent`), which calls the GLM Coding Plan endpoint directly and provides file, shell, web, and image tools. [GLM Agent reference](/docs/providers/agents/glm/)
- **Z.AI Coding Plan authentication** Passing `apiKey` adds `Z_AI_API_KEY` and selects the adapter's `z-ai-api-key` authentication method; Coding Plan keys bill against plan quota rather than pay-as-you-go API credit. [GLM Agent reference](/docs/providers/agents/glm/)
- **Invocation-private adapter state** The adapter's resumable sessions are kept inside AML's session directory via `ACP_GLM_SESSION_DIR`, so adapter state stays private to each evaluation alongside the rest of the run. [GLM Agent reference](/docs/providers/agents/glm/)
- **Sandbox remains the permission boundary** Because `glm-acp-agent` exposes no portable permission surface beyond ACP protocol requests, the enclosing `<Sandbox />` stays the boundary for filesystem, shell, and network restrictions. The adapter is community-maintained, not the Z.ai ZCode harness (which has no ACP implementation), and AML does not install it implicitly. [GLM Agent reference](/docs/providers/agents/glm/)

### Commits

- feat(agent-glm): add community glm acp provider (c50c865)

## SDK v0.5.1 — Run Scripts on the trusted host with a compacted console tree

Released 2026-08-13.

This release makes `<Script />` usable without a Sandbox by executing on the trusted host, adds a per-execution working directory, and keeps the interactive console trace focused on lifecycle boundaries by omitting repetitive ACP chunk updates. New kitchen-sink smoke coverage exercises the full public surface together.

### Highlights

- **Host execution for `<Script />`** `<Script />` no longer requires an enclosing `<Sandbox />`. When no Sandbox is active, it runs the authored command or interpreted source on the trusted host from the runtime working directory, reusing the same process-tree cleanup, abort signaling, timeout, and cancellation semantics as local Agents. Host output is bounded to 4 MiB per stream. Host runs are deliberately unconfined — they inherit the AML host identity and environment — so AML surfaces them as `environment="host"` and reserves them for trusted authored automation; model-generated or untrusted source should still select an enforcing Sandbox. [Script reference](/docs/reference/primitives/script/)
- **Per-execution working directory** Both `<Script />` forms accept a `cwd` prop, a portable relative forward-slash path resolved against the runtime cwd on the host or the active Sandbox root inside a Sandbox. AML rejects absolute paths, backslashes, and parent traversal. TypeScript now models the literal-`command` and `shell`-source variants as two disjoint prop forms, so `args` is valid only with `command` and the shell form requires child source. [Script reference](/docs/reference/primitives/script/)
- **Compacted ACP console traces** The console tracer omits the repetitive `agent_message_chunk`, `agent_thought_chunk`, and `tool_call_update` ACP point events so the interactive tree stays focused on lifecycle boundaries; these events remain in the trace stream for custom sinks. The initial `tool_call` stays visible and reports the optional programmatic `toolName`. [Observability](/docs/observability)
- **Kitchen sink smoke coverage** The SDK smoke suite gained an end-to-end workflow exercising Agents, Sandboxes, Workspaces, MCP servers, Tools, Skills, Scripts, and structured output together, giving release automation a single pass over the public surface.

### Commits

- fix(sdk): suppress thought chunks in console traces (902906b)
- test(sdk): add kitchen sink smoke workflow (1bb3f3e)
- feat(sdk): compact acp console traces (b164f57)
- feat(sdk): add script working directory (cb49c16)
- feat(sdk): run script on the trusted host (348f27b)

## SDK v0.5.0 — Trace the Agent lifecycle and cancel on process signals

Released 2026-08-12.

This release makes Agent execution observable across its full lifecycle and gives application-owned Node processes a portable way to turn `SIGINT`/`SIGTERM` into a single cancellation signal. It also fixes the OpenCode profile so it no longer overrides OpenCode's native coding prompt, and lets the Copilot provider resolve during clean type-checking.

### Highlights

- **Process signal cancellation** A new `ProcessSignalCancellation` helper, exported from `@aml-jsx/sdk`, installs `SIGINT`/`SIGTERM` listeners and converts the first signal into one caller-owned `AbortSignal`. Constructing the helper explicitly opts the process in — importing the SDK does not. The first signal aborts active evaluations so AML can release Agent sessions, Sandbox leases, and Workspace scopes; a second signal exits immediately. Cleanup is bounded by the default 10-second deadline, and `exitCode` preserves status `130` (`SIGINT`) or `143` (`SIGTERM`) without an early `process.exit()`. Frameworks or supervisors that already own shutdown can pass their existing signal instead. [Runtime reference](/docs/runtime/#process-signals)
- **Agent and ACP lifecycle tracing** Agent execution now emits a dedicated `agent.session` span enclosing setup, turns, and cleanup, alongside new `sandbox.process` and `acp.session.*` point events for process spawn/kill and ACP session creation, prompt submission, streaming updates, and completion. `agent.cleanup` reports teardown explicitly, and the console tracer renders these as a nested tree from the `agent` span down through turns. Metadata-only tracing stays content-free; enabling content capture passes each serialized ACP update object through unchanged. [Observability](/docs/observability)
- **Preserved OpenCode native system prompt** Because OpenCode replaces its model-specific base coding prompt whenever a custom Agent has a non-empty `prompt`, the OpenCode profile no longer sets that field. Non-empty AML System content is instead prepended to the first user turn inside literal `<SYSTEM>` tags, while empty content adds no prelude — preserving OpenCode's native prompt while carrying the AML instructions across ACP. [OpenCode Agent](/docs/providers/agents/opencode/)
- **Clean-checkout Copilot type resolution** The SDK's `tsconfig` now maps `@aml-jsx/agent-copilot` to its source, so consumers and CI can type-check against the Copilot provider without relying on stale build output. [Copilot provider reference](/docs/providers/agents/copilot/)

### Commits

- fix(agent-opencode): preserve native system prompt (f977e1a)
- feat(sdk): trace agent and acp lifecycle (e956aad)
- feat(sdk): add process signal cancellation (11d2a4a)
- fix(sdk): resolve copilot source during type-checking (3cab6be)

## SDK v0.4.4 — Add GitHub Copilot as built-in agent provider

Released 2026-08-11.

This release adds GitHub Copilot to the AML SDK as a first-class agent provider alongside Codex, OpenCode, and Pi, enabling `copilot --acp` launches with AML permission bridging and structured output support.

### Highlights

- **New `copilotAgent()` factory function** Exported from `@aml-jsx/sdk`, the `copilotAgent()` factory creates a Copilot agent provider with options for command, args, environment overlay, model, reasoning effort, and working directory. The provider launches `copilot --acp` with invocation-private state (`COPILOT_HOME`), explicit authentication resolution (`COPILOT_GITHUB_TOKEN > GH_TOKEN > GITHUB_TOKEN`), and AML permission-to-deny-rule mapping (`--deny-tool=write|shell|url`). [Copilot provider reference](/docs/providers/agents/copilot/) · [Agent providers overview](/docs/providers/agents/)
- **Expanded `AcpAgentLaunchContext` interface** Two new optional fields added to the shared ACP agent launch context: `amlMcpServerName?: string` (name of the invocation-owned MCP server hosting AML JavaScript Tools) and `inheritsProcessEnvironment: boolean` (whether the launched process inherits the host's `process.env`). All ACP profiles now pass these to `createLaunch()`, enabling provider-specific behavior like Copilot's environment-aware auth token resolution. [Agent primitives reference](/docs/reference/primitives/agent/)
- **Copilot permission mapping (filesystem, shell, network)** The Copilot profile translates AML permission grants into Copilot CLI deny flags and tool exclusions: `read-only` filesystem excludes edit/write tools and passes `--deny-tool=write`; `shell: false` excludes bash and passes `--deny-tool=shell`; `network: false` excludes web tools and passes `--deny-tool=url`. Deny rules take precedence over ACP approvals, narrowing the model-visible tool set. [Copilot provider reference](/docs/providers/agents/copilot/)
- **Structured output instruction for Copilot** When AML provides an output schema and the MCP server is active, the Copilot profile injects a `structuredOutputInstruction` that names the `aml_submit_result` MCP tool with the correct server prefix, instructing Copilot to call it once with the final result. [Agent primitives reference](/docs/reference/primitives/agent/)
- **Documentation and catalog updates** Added a full Copilot provider reference page and updated the cross-provider capability matrix to include GitHub Copilot as the fourth built-in agent provider alongside Codex, OpenCode, and Pi. [Agent providers overview](/docs/providers/agents/) · [Copilot provider reference](/docs/providers/agents/copilot/)

### Commits

- feat(sdk): add github copilot agent provider (cbbe572)

## SDK v0.4.3 — Recoverable structured output submissions

Released 2026-08-11.

Agents now receive actionable validation errors when submitting invalid structured output, allowing correction and retry within the same turn instead of terminal failure. The first valid submission wins; subsequent submissions are traced but ignored. This release also adds a new <code>agent.output</code> trace event for observability and an automated changelog authoring workflow.

### Highlights

- **Recoverable structured output submissions** The <code>aml_submit_result</code> tool now validates each submission against the output schema before accepting it. Invalid submissions return a tool error with the validation failure, allowing the agent to retry within the same turn. After the first valid submission is accepted, later submissions are silently ignored with a success response. Early submissions (before the final authored turn) are also retriable rather than terminal. [Structured output cookbook](/docs/cookbook/structured-output) · [Agent primitives reference](/docs/reference/primitives/agent)
- **Structured output schema validation** The bridge now calls the application-owned schema's validate method on each submission before accepting it. Validation failures are returned to the agent as tool errors containing the error message and cause. Validation is performed through <code>AgentStructuredOutputServices</code>, a shared registry that uses <code>Symbol.for</code> to work across multiple physical copies of the SDK in one JavaScript realm. [Runtime architecture](/docs/runtime)
- **New <code>agent.output</code> trace event** A new <code>agent.output</code> trace event fires on every <code>aml_submit_result</code> call with a call number and status of 'accepted', 'ignored', or 'invalid'. This provides structured observability into the submission lifecycle: you can see how many attempts an agent made, which attempt was accepted, and whether earlier attempts were rejected by validation or arrived before the turn was ready. [Observability](/docs/observability)
- **Automated changelog authoring workflow** The SDK and CLI release-it configurations now run a changelog generation script as part of the <code>after:bump</code> hook, which produces markdown changelog entries and stages them. The generated changelog is formatted and committed automatically. [SDK changelog](/docs/reference/changelog/sdk) · [CLI changelog](/docs/reference/changelog/cli)

### Commits

- fix(sdk): share structured output services (2b4fa27)
- fix(sdk): recover structured output submissions (261e748)
- fix(sdk): stream release hook traces (1ba1c80)
- fix(sdk): review generated changelog formatting (f494035)
- fix(sdk): trace changelog authoring (a21ad63)
- fix(sdk): preserve authored changelog markdown (dd58489)
- fix(sdk): format generated changelog entries (09be3c1)
- feat(sdk): add aml-authored changelog workflow (a8e9e60)

## SDK v0.4.2 — Independent package release lanes

Released 2026-08-10.

SDK and CLI publishing gained independent release lanes, allowing each package to advance on its own version and tag history without conflating their changes.

### Highlights

- **Package-specific releases.** Release tooling now distinguishes SDK tags from CLI tags and keeps their generated notes scoped to the package being published. [CLI reference](/docs/cli/)

### Commits

- tools: isolate package release lanes (21bca45)

## SDK v0.4.1 — Unified workspace builds

Released 2026-07-31.

The repository consolidated its Turbo task graph so SDK builds and package checks run consistently from both package and root workflows.

### Highlights

- **Consistent build ownership.** Workspace tasks now share the same root orchestration instead of maintaining overlapping build paths. [Deployment](/docs/production/deployment/)

### Commits

- build: unify turbo workspace tasks (4522d7a)

## SDK v0.4.0 — A sharper ACP execution boundary

Released 2026-07-31.

Agent execution was standardized around Agent Client Protocol sessions, with clearer process ownership, capability translation, cleanup, and failure handling across built-in providers.

### Highlights

- **Shared ACP lifecycle.** Agent providers now use one execution architecture for session startup, turns, Tools, MCP, structured output, and teardown. [Agent providers](/docs/providers/agents/)
- **Closed process gaps.** Failure and cleanup behavior was tightened around the provider process boundary. [Runtime reference](/docs/reference/runtime/)
- **More reliable Workspaces.** Local Sandbox resolution and cross-process lock startup gained focused fixes and regression coverage. [Workspace providers](/docs/providers/workspaces/)

### Commits

- fix(sdk): close acp process boundary gaps (2f4d42d)
- refactor(sdk): sharpen acp process architecture (4f8185e)
- refactor(sdk): standardize agent execution on acp (6b2c758)
- test(workspace): allow cross-process lock startup (6b235ec)
- fix(workspace): resolve local sandbox in clean tests (9290668)

## SDK v0.3.1 — S3 Workspace type resolution

Released 2026-07-30.

This patch corrected how the SDK resolves the S3 Workspace implementation during clean typechecking.

### Highlights

- **Clean-checkout type safety.** Consumers and CI can resolve the S3-backed Workspace without relying on stale build output. [S3 Workspace](/docs/providers/workspaces/s3/)

### Commits

- fix(sdk): resolve s3 workspace during typecheck (2d81fdd)

## SDK v0.3.0 — S3-compatible durable Workspaces

Released 2026-07-30.

AML added durable Workspace persistence backed by S3-compatible object storage, including revision data, ownership locks, and cleanup behavior.

### Highlights

- **Remote persistence.** Workflows can materialize and publish durable state through an S3-compatible provider. [S3 Workspace](/docs/providers/workspaces/s3/)

### Commits

- feature(workspace): add s3-compatible persistence (29f6426)

## SDK v0.2.0 — Portable provider lifecycles

Released 2026-07-29.

Provider lifecycle contracts were standardized and the Sandbox catalog expanded with Modal, while Daytona configuration moved to the shared root boundary.

### Highlights

- **Modal Sandboxes.** AML can provision remote Modal execution environments through the built-in provider. [Modal Sandbox](/docs/providers/sandboxes/modal/)
- **Consistent lifecycle contracts.** Providers now share clearer startup, acquisition, release, and failure expectations. [Provider authoring](/docs/reference/provider-authoring/)
- **Simpler Daytona configuration.** Environment selection moved out of nested implementation details. [Daytona Sandbox](/docs/providers/sandboxes/daytona/)

### Commits

- refactor(sandbox-daytona): move environment selection to root (2bf27cb)
- feature(sandbox-modal): add modal sandbox provider (d0fe6c8)
- refactor(sdk): standardize provider lifecycle contracts (6f2882a)

## SDK v0.1.3 — Pi and the portable Sandbox matrix

Released 2026-07-29.

The Agent catalog gained Pi support and AML established a portable Sandbox runtime exercised across every built-in Agent provider.

### Highlights

- **Pi Agent support.** Workflows can select Pi and its extensible MCP/tooling path. [Pi Agent](/docs/providers/agents/pi/)
- **Cross-provider confidence.** The Sandbox smoke matrix now exercises Agent and Sandbox combinations through the same portable contracts. [Compatibility](/docs/compatibility/)

### Commits

- feature(sandbox): run all agents across sandbox providers (a7353de)
- feature(sandbox): add portable runtime and smoke matrix (e3383ca)
- feature(sdk): add pi agent integration (47fadd2)

## SDK v0.1.2 — Reliable OpenCode process output

Released 2026-07-28.

OpenCode process streams are now piped through the provider boundary correctly, and SDK releases keep the root lockfile synchronized.

### Highlights

- **Visible OpenCode output.** Provider process stdout and stderr now follow the expected ACP execution path. [OpenCode Agent](/docs/providers/agents/opencode/)
- **Reproducible publishing.** Release bumps update the shared package lock before the release commit is created.

### Commits

- fix(agent-opencode): pipe opencode process output (00cd62f)
- fix(sdk): keep release lockfile synchronized (6712a41)

## SDK v0.1.1 — The first public AML SDK

Released 2026-07-28.

The first public package established AML's asynchronous JSX runtime and its core Agent, Tool, MCP, Sandbox, Workspace, Skill, FollowUp, Loop, context, evaluation, and observability boundaries.

### Highlights

- **Composable Agent workflows.** JSX became an executable dependency tree with bounded Agent concurrency and structured component evaluation. [Concepts](/docs/concepts/)
- **Scoped capabilities.** Tools, MCP servers, Skills, and same-session FollowUps gained explicit ownership inside an Agent. [Primitives](/docs/reference/primitives/)
- **Execution and durability.** Docker Sandboxes and local Workspaces established separate command and persistence boundaries. [Provider contracts](/docs/reference/providers/)
- **Built-in coding Agents.** The initial package included Codex and OpenCode provider adapters. [Agent providers](/docs/providers/agents/)

### Commits

- release(sdk): prepare unified public package (7efe97d)
- refactor(agent-opencode): separate option capture (d87da81)
- fix(runtime): isolate evaluation event subscribers (3999a92)
- feature(runtime): add evaluation lifecycle events (917894a)
- feature(context): add immutable dependency scope (71e64db)
- feature(observability): add evaluation traces (936ad3b)
- feature(agent-codex): add Codex provider adapter (36a66d6)
- feature(loop): add transactional Agent state (4f1e876)
- feature(follow-up): add same-session Agent turns (6dc0cf9)
- feature(runtime): bound Agent concurrency (91649bb)
- feature(evaluate): add structured component data (4323f1d)
- feature(mcp): add scoped server capabilities (069be42)
- feature(workspace-local): add durable local provider (4902aa4)
- feature(sandbox-docker): attach Workspace materializations (5c78719)
- feature(sdk): add durable Workspace boundary (6559c4c)
- feature(sandbox-docker): add Docker confinement provider (f0bea60)
- feature(sandbox): add provider-neutral execution scope (8ff8840)
- feature(skill): add local and inline instructions (6edc831)
- feature(tool): add scoped JavaScript capabilities (f0c96e6)
- feature(agent-opencode): add OpenCode provider adapter (5be0e73)
- feature(sdk): establish AML evaluation and Agent boundaries (1e5bbfd)
