# Changelog

## 0.8.3

Refreshed Agent runtimes and OpenCode config parity.

The Sandbox image advances its bundled Agent and ACP adapter packages to the current verified baseline and embeds AML SDK 0.12.2. The embedded AML CLI 0.3.5, Node.js 26.15.1, and npm 12.2.3 remain unchanged. Pi ACP 0.0.36 now reports native prompt failures as ACP request errors, while Pi usage remains limited to context-window occupancy. Image variants, commands, and documented workflows are otherwise unchanged.

- **Refreshed Agent runtimes across all variants.** Claude Agent ACP advances from 0.115.1 to 0.120.1 with Claude Agent SDK 0.3.355, Codex ACP from 2.13.0 to 2.18.0 with Codex from 0.174.0 to 0.180.0, Copilot from 1.0.122 to 1.0.129, GLM ACP Agent from 1.19.0 to 1.21.1, OpenCode from 2.5.1 to 2.7.0, and Pi from 1.8.0 to 1.12.0 with Pi ACP from 0.0.35 to 0.0.36. Pi MCP Adapter remains at 7.0.1. The `full` variant includes every updated runtime, while each single-Agent variant includes only its matching packages. See [Sandbox images](/docs/sandbox-images/).
- **Pi failures surface instead of silent completion.** `pi-acp` 0.0.36 forwards native prompt errors, failed assistant messages, and exhausted retries as ACP request errors, so AML no longer treats those failures as normal `end_turn` completions or sends a structured-output repair prompt after a protocol error. Per-prompt token totals remain unavailable because the adapter reports context-window occupancy through `usage_update` without prompt-response usage. See [Pi Agent](/docs/providers/agents/pi/).
- **OpenCode 2.7.0 runtime and config types stay aligned.** The image package allows the `@opencode/cli@2.7.0` install script so its postinstall step runs, and embedded SDK 0.12.2 carries OpenCode provider types matching `@opencode/schema` 2.7.0. Typed OpenCode configs gain newer schema fields, while configs that reference removed experimental keys (`identities` under `experimental`, `compaction_jobs`, `env_secrets`, `litellm`, `mcp_skills`, and `opencode_api`) must remove them; top-level `identities` remains supported. See [OpenCode Agent](/docs/providers/agents/opencode/), [Sandbox images](/docs/sandbox-images/), and [SDK changelog](/docs/reference/changelog/sdk/).

### Commits

- `docs(sandbox): document next runtime refresh` (a300f56)

## 0.8.2

Deterministic AML CLI and SDK pins for Sandbox releases.

Sandbox releases now pin the AML CLI and SDK versions declared in the repository and wait for those exact versions to reach npm before release work begins, preventing an in-flight SDK publish from leaving the image on the previous release. Image contents, Agent pins, commands, and documented workflows are otherwise unchanged.

- **Release pinning uses local CLI and SDK versions.** The `update:aml` hook reads `apps/cli/package.json` and `sdk/package.json` and installs `@aml-jsx/cli` and `@aml-jsx/sdk` with `--save-exact` instead of resolving `@latest`. In this checkout, that pins CLI 0.3.5 and SDK 0.12.1. See [Sandbox images](/docs/sandbox-images/).
- **Releases wait for npm publication before release work.** Normal Sandbox releases poll npm for both exact versions before Docker checks or Release It can create a commit or tag. If either version is still missing after 60 seconds, the release fails with the pending package specifiers so the publish can be completed and the release retried; release recovery skips the wait. See [Sandbox images](/docs/sandbox-images/).

### Commits

- `fix(sandbox): pin release to local cli and sdk versions` (e829b5b)

## 0.8.1

Patched runtime dependencies.

The Sandbox image patches its `minimatch`, `tar`, and `ws` overrides so the production runtime tree clears `npm audit` advisories. Agent runtimes, image variants, commands, and documented workflows are otherwise unchanged.

- **Patched `minimatch`, `tar`, and `ws` in the shipped runtime.** The image package moves `ws` from 8.23.1 to 8.23.4, `minimatch` from 11.0.11 to 11.0.31, and `tar` from 8.1.5 to 8.2.3. The `minimatch` update also brings `brace-expansion` 5.1.6 and `@isaacs/nonrecursive-glob-match` 1.1.14. The production tree installed by `npm ci --omit=dev` resolves these patched releases and clears the image's `npm audit` advisories. See [Sandbox images](/docs/sandbox-images/).
- **Runtime-only change with the same Agent pins and workflows.** `tar` resolves through the embedded AML SDK and its Daytona client in every variant, `ws` resolves through SDK and Agent WebSocket clients, and `minimatch` resolves through Pi's coding agent in the `full` and `pi` variants. No AML command, portable API, or bundled Agent pin changes. See [Sandbox images](/docs/sandbox-images/).

### Commits

- `fix(sandbox): patch vulnerable image dependencies` (5bf611c)

## 0.8.0

Patched Node.js and Hono security runtime.

The Sandbox image moves from Node.js 26.14.0 to 26.15.1, so every variant ships the fix for a critical [`JSON.parse()`](https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability) memory-corruption vulnerability. The shipped runtime also moves `hono` from 4.13.23 to 4.13.27 to clear a low-severity AWS Lambda adapter advisory. Agent runtimes, image variants, commands, and documented workflows are unchanged.

- **Patched Node.js runtime across all variants.** The Dockerfile build stage is pinned to the `node:26.15.1-bookworm-slim` digest, and the runtime stage copies Node.js from it, so `full`, `claude`, `codex`, `copilot`, `glm`, `opencode`, and `pi` all receive the patched runtime. Node.js 26.15.0 and earlier can corrupt memory inside `JSON.parse()` on a malformed document, allowing a crash or remote code execution even when the caller catches the error (CVE-2026-143945).
- **Patched `hono` in the shipped runtime.** The image package overrides `hono` from 4.13.23 to 4.13.27 to clear the production `npm audit` gate. The advisory concerns the AWS Lambda adapters (GHSA-fchq-xxfc-3c5m, low severity). See [Sandbox images](/docs/sandbox-images/).

### Commits

- `docs(sandbox): list the node 26.15.1 and hono 4.13.27 updates in the release notes (#76)` (855ca40)

## 0.7.1

Embedded SDK observability and patched semver.

The Sandbox image now embeds AML SDK 0.11.0, bringing structured trace loggers, normalized token usage, schema-inferred runtime results with per-call tracing, readable error cause chains, and headless OpenCode defaults to image-hosted workflows. The image package also overrides `semver` to 7.8.6 to clear the production `npm audit` gate. Node.js, npm, bundled Agent pins, image variants, commands, and layout are otherwise unchanged.

- **Structured loggers, token usage, and runtime results.** SDK 0.11.0 adds `createJsonLogger()` NDJSON and `createLineLogger()` plain-text loggers built on a run-isolated trace normalizer with granular content capture and truncation controls. Trace summaries include provider-agnostic usage totals and `usageByModel` attributed to the active model resolved during ACP setup, omitting usage when no counters are reported and never inferring pricing or billing. `runtime.evaluate(tree, { schema })` resolves schema-inferred output for a single outer Agent with no adjacent text, `runtime.run()` returns `{ output, runId, summary }`, and both accept a per-call trace sink isolated from concurrent runs. `EvaluationError` messages now include readable underlying `Error` causes while preserving the full cause chain. Content capture remains off by default. See [Observability](/docs/observability/), [Application observability cookbook](/docs/cookbook/application-observability/), [Runtime reference](/docs/reference/runtime/), and [Errors](/docs/errors/).
- **Headless OpenCode defaults.** `opencodeAgent()` now starts from defaults that disable OpenCode's hidden title agent, automations, background compaction, session sharing, snapshots, auto-updates, and session warming so one-shot evaluations avoid hidden side-model calls and background activity. Caller config settings merge on top, including nested `agents.title` and `compaction` fields, so each feature can be opted back in explicitly. See [OpenCode Agent](/docs/providers/agents/opencode/).
- **Patched `semver` in the shipped runtime.** The image package overrides `semver` from 7.8.5 to 7.8.6 to clear the production `npm audit` gate. The override applies to the runtime tree installed by `npm ci --omit=dev` in the `full` and `pi` variants, where `semver` resolves through Pi's coding agent. No AML command, portable API, or Agent pin changes. See [Sandbox images](/docs/sandbox-images/).

### Commits

- `fix(deps): override semver to 7.8.6 to clear npm audit gate` (1cdf6dd)

## 0.7.0

Bundled OpenCode 2.5.1 and a patched protobufjs override.

The Sandbox image now bundles OpenCode 2.5.1 through the renamed `@opencode/cli` package and pairs it with embedded AML SDK 0.10.0, which targets OpenCode v2 configuration. The `opencode` command, variant tags, and image layout are unchanged, but image-hosted `opencodeAgent({ config })` values need the v2 migration. A new `protobufjs` override also moves the shipped dependency to 8.8.1 so the production audit gate passes.

- **OpenCode 2.5.1 and the embedded SDK 0.10.0 v2 baseline.** The `full` and `opencode` variants move from `opencode-ai` 1.19.6 to `@opencode/cli` 2.5.1, and the image embeds SDK 0.10.0 in place of 0.9.3. The `opencode` command and variant tags stay the same—`opencode --version` reports 2.5.1—while the Dockerfile cleanup, README, third-party notices, and variant dependency checks track the renamed package. Because SDK 0.10.0's `opencodeAgent()` targets OpenCode v2, existing `opencodeAgent({ config })` values that use v1 `tools` and `permission` tables must migrate to ordered `permissions` rules (`shell` and `subagent` replace `bash` and `task`, and `edit` covers `write` and `patch`); native configuration moves to v2 sections such as `agents`, `providers`, and `mcp.servers`, and the embedded tree stops shipping `@opencode-ai/sdk`. Node.js, npm, and the other Agent pins are unchanged. See [OpenCode Agent](/docs/providers/agents/opencode/), [Sandbox images](/docs/sandbox-images/), and [SDK changelog](/docs/reference/changelog/sdk/).
- **Patched `protobufjs` in the shipped runtime.** The image package overrides `protobufjs` 7.6.5 with 8.8.1, replacing the release that the production `npm audit` gate flagged. The override applies to the runtime tree installed by `npm ci --omit=dev` in every variant: `protobufjs` resolves through the embedded SDK's Modal client and, in the `full` and `pi` variants, through Pi's Google GenAI client. No AML command or portable API changes. See [Sandbox images](/docs/sandbox-images/).

### Commits

- `build(sandbox): upgrade bundled opencode cli to v2.5.1` (b3ecfa0)
- `fix(sandbox): override protobufjs to clear npm audit gate` (2f0e477)

## 0.6.4

Runtime refresh, patched dependencies, and safer signing.

The Sandbox image now runs on Node.js 26.14.0 LTS with npm 12.2.3 and updated bundled Agent runtimes, embeds AML SDK 0.9.3, and pins patched transitive dependencies. Keyless image signing also closes its duplicated terminal handles before Cosign reads the terminal, removing a signing race. Image variants, commands, and the runtime contract are otherwise unchanged.

- **Refreshed runtime and Agent baselines.** Every variant moves from Node.js 26.13.0 to 26.14.0 LTS and npm 12.2.2 to 12.2.3. Bundled Agents advance to Claude Agent ACP 0.115.1 with Claude Agent SDK 0.3.337, Codex ACP 2.13.0 with Codex 0.174.0, Copilot 1.0.122, GLM 1.19.0, OpenCode 1.19.6, and Pi 1.8.0 with Pi ACP 0.0.35 and Pi MCP Adapter 7.0.1. Existing workflows keep the same commands and image layout; only the pinned versions that ship change. See [Sandbox images](/docs/sandbox-images/) and [Pi Agent](/docs/providers/agents/pi/).
- **Patched overrides and embedded SDK 0.9.3.** The image package pins Hono 4.13.23, `@hono/node-server` 2.1.11, basic-ftp 6.2.6, cross-spawn 7.1.2, minimatch 11.0.11, tar 8.1.5, and ws 8.23.1 so the locked runtime resolves patched releases. npm 12.2.3 still bundles vulnerable `glob` and `minimatch` copies, so the image keeps `glob` 14.0.2, advances npm's bundled `minimatch` to 11.0.11, and verifies `ip-address` stays at 10.7.5. The package also embeds SDK 0.9.3, bringing the Daytona `@daytona/sdk` v2 provider, ACP v2 and `tar` 8.1.5 updates, Copilot's `--sync-session=off` behavior, and refreshed OpenCode, Modal, and S3 clients to image-hosted workflows. See [SDK changelog](/docs/reference/changelog/sdk/) and [Sandbox images](/docs/sandbox-images/).
- **Safer keyless signing.** The release publisher now opens `/dev/tty` with paired TTY streams and waits for both duplicated handles to close before releasing the original descriptor. Cosign no longer starts reading the terminal while AML still owns an open input or output stream, removing a race that could stall or fail keyless signing. The change is limited to release tooling and adds a controlling-terminal cleanup test; the published image runtime is unchanged. See [Sandbox changelog](/docs/reference/changelog/sandbox/).

### Commits

- `build(sandbox): update node 26.14.0, npm 12.2.3, bundled agents, and audit overrides` (ff8306d)
- `fix(sandbox): close signing terminal handles safely` (0ce933b)

## 0.6.3

Embedded SDK 0.9.2 and security runtime updates.

Sandbox images include AML SDK 0.9.2, Node.js 26.13.0 LTS, OpenCode 1.19.4, patched Hono, and updates to npm and Pi. Sandbox releases can skip only credentialed Agent smoke tests when credentials are unavailable, and image checks now catch version and adapter drift before publication.

- **Embedded SDK 0.9.2.** Every variant updates from SDK 0.9.1 to 0.9.2, adding OpenCode model `reasoning_options` types and updating the OpenCode SDK to 1.19.4 and Modal client to 0.11.1. See [SDK changelog](/docs/reference/changelog/sdk/), [OpenCode Agent](/docs/providers/agents/opencode/), and [Modal Sandbox](/docs/providers/sandboxes/modal/).
- **Patched Node.js runtime.** Every variant uses Node.js 26.13.0 LTS, retaining the fixes from 26.12.1. The [October 21 security release](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases) fixes the Brotli decoder remote-code-execution vulnerability (CVE-2026-111497), TLS hostname-verification bypasses (CVE-2026-105483, CVE-2026-106069), and DNS name truncation at NUL characters (CVE-2026-105482).
- **Patched Hono.** Hono 4.13.13 fixes a static-file path decoding issue that could bypass middleware checks (CVE-2026-111757).
- **Patched HTTP parsing and validation.** The image uses body-parser 2.4.0 and Zod 4.6.7, fixing compressed-request denial of service (CVE-2026-111181) and excessive memory consumption during validation (CVE-2023-54404).
- **Patched OpenCode runtime.** OpenCode moves from 1.19.0 to 1.19.4 in the full and OpenCode variants. Its bundled Bun runtime advances to 1.4.4 with security fixes for Brotli, TLS, HTTP, WebSocket, and `fetch`, plus refreshed root certificates. See the [OpenCode 1.19.4 release notes](https://github.com/anomalyco/opencode/releases/tag/v1.19.4).
- **Updated supporting tools.** Every variant uses npm 12.2.2, which bundles patched `ip-address` 10.7.5 and fixes CVE-2026-111997 without a separate package replacement. Pi advances to 1.5.0, and the Pi variant uses Pi MCP Adapter 5.3.2. See [Sandbox images](/docs/sandbox-images/) and [Pi Agent](/docs/providers/agents/pi/).
- **Patched npm utilities and Debian base.** npm's separately bundled `glob` and `minimatch` use 14.0.2 and 11.0.3, addressing traversal cancellation and pattern-expansion denial of service. The pinned Debian Bookworm base is refreshed to include available security updates.
- **Patched November dependencies.** The locked runtime uses `fast-uri` 3.1.9, `follow-redirects` 1.16.2, and `@hono/node-server` 2.1.5. Pi advances to 1.5.0 with patched `minimatch` and `undici`; the GLM and Pi MCP adapters use `undici` 6.29.1. These updates address URI parsing, credential forwarding, static-file middleware bypass, and denial-of-service vulnerabilities.
- **No-smoke release option.** Run `npm run release:sandbox -- --no-smoke` to skip only the credentialed live Agent smoke tests when model credentials are unavailable. Dependency audits, image builds, offline image checks, SBOM and provenance attestations, and signing still run, including with `--recover`. Live smoke tests run by default, and authenticated Agent behavior remains unverified for a release that skips them.
- **Stronger release verification.** Image checks compare `node --version` with the release pinned in `.nvmrc`, compare `npm --version` with the root `packageManager`, verify npm's bundled `ip-address`, and initialize the installed GLM and Pi adapters offline. CI runs the same adapter startup probe, so a drifted base image or adapter dependency fails before publication. See [Sandbox images](/docs/sandbox-images/).

### Commits

- `feat(sandbox): add no-smoke release option` (3f831cc)
- `build(sandbox): embed sdk 0.9.2` (a624e87)
- `fix(sandbox): patch bundled agent dependencies` (3ee9315)
- `test(sandbox): verify patched adapters and npm version` (382da67)
- `docs(sandbox): record http parsing and validation fixes` (2a6da17)
- `fix(sandbox): patch npm bundled ip-address to 10.7.4` (26efb2b)
- `docs(sandbox): seed next release notes for node 26.12.1` (adff312)
- `test(sandbox): assert the image node version` (a0bae2f)

## 0.6.2

Embedded SDK 0.9.1.

The Sandbox image now embeds AML SDK 0.9.1 in place of 0.9.0. Image-hosted OpenCode workflows keep their native permission configuration while AML denials remain authoritative, and staged Includes and Skill packages stay readable when native external-directory access is denied. The image's installed Agent runtimes, image contract, and documented workflows are otherwise unchanged.

- **OpenCode native permissions are preserved.** The embedded SDK folds top-level and `agent.aml` `tools` and `permission` settings into OpenCode's permission rules, including scalar permission strings, granular rules, `external_directory` maps, and the legacy `write`/`patch` aliases. Other native `agent.aml` fields are retained and OpenCode's coding prompt stays intact, while AML's portable denials are applied last under OpenCode's last-rule-wins behavior. Empty native `tools` maps prevent a wildcard or alias from overriding an AML `edit` denial. See [OpenCode Agent](/docs/providers/agents/opencode/).
- **Staged Includes and Skills remain readable under external deny.** Staged inputs are associated with their `AgentRequest` through a non-enumerable `Symbol.for` registry, adding no public `AgentRequest` field. The OpenCode provider uses that association to allow only the invocation-private directory holding each staged `<Include />` and each staged `<Skill />` package when `permission.external_directory` is `deny`. Unrelated paths remain denied, including files outside a staged Skill package, while JavaScript Tools and structured output continue to work in the same run. See [Include reference](/docs/reference/primitives/include/) and [Skill reference](/docs/reference/primitives/skill/).
- **Release scope and history.** The embedded SDK release also adds CI coverage for the real OpenCode permission path against the pinned binary. This entry contains no other dependency changes, so the image's installed Agent runtimes and image contract remain unchanged. See [SDK changelog](/docs/reference/changelog/sdk/) and [Sandbox images](/docs/sandbox-images/).

### Commits

- `build(sandbox): embed sdk 0.9.1` (2ffd83f)

## 0.6.1

Embedded AML SDK 0.9.0.

The Sandbox image now embeds AML SDK 0.9.0, replacing 0.8.1. Image-hosted workflows gain the built-in Claude Agent provider, ACP failure diagnostics that survive to the caller, structured-output repair that runs only after a normal completion, and per-prompt usage in run summaries. The image's installed Agent runtimes, image contract, and documented workflows are unchanged.

- **Claude Agent provider available to image-hosted workflows.** The embedded SDK exports the built-in `claudeAgent()` provider, so workflows inside the image can launch the maintained `claude-agent-acp` adapter through the shared ACP lifecycle alongside Codex, Copilot, GLM, OpenCode, and Pi; the image already installs `@agentclientprotocol/claude-agent-acp` 0.91.0. SDK 0.9.0 also adds `AcpAgentLaunch.sessionMeta`, letting custom ACP profiles forward vendor-defined `_meta` unchanged with `session/new`. See [Claude Agent](/docs/providers/agents/claude/), [Provider authoring](/docs/reference/provider-authoring/), and [Compatibility](/docs/compatibility/).
- **ACP failures now preserve received output.** The exported `AcpAgentError` retains the ACP `sessionId` and every prompt attempt in execution order, including text and messages received before a failure and the `stopReason` once a prompt completed, while the original protocol or submission error stays as its cause. The structured-output repair prompt now runs only after a normal `end_turn`, so refusal, cancellation, and exhausted limits never trigger another prompt, and mismatched session-configuration values list the advertised values. See [Error handling](/docs/errors/), [Observability](/docs/observability/), and [Runtime reference](/docs/reference/runtime/).
- **Usage from every completed ACP prompt.** Run summaries produced inside the image preserve each completed ACP prompt's provider usage exactly once, including a structured-output repair prompt, and keep completed samples even when a later repair fails or is cancelled. Providers without prompt usage fall back to the turn's usage attribute, and missing usage adds no entry. See [Observability](/docs/observability/).
- **Refreshed SDK dependency baselines.** Embedding SDK 0.9.0 also advances the clients bundled inside the image: ACP SDK 1.3.0 to 1.8.0, MCP SDK to 1.32.1, AWS S3 client to 3.1152.0, Daytona to 0.224.1, Modal to 0.11.0, and OpenCode SDK to 1.19.0, plus routine library bumps for execa, globby, hookable, p-limit, typebox, and yaml. See [Sandbox images](/docs/sandbox-images/) and [SDK changelog](/docs/reference/changelog/sdk/).

### Commits

- `build(sandbox): embed sdk 0.9.0` (5e0dadb)

## 0.6.0

Base image refresh and release-tooling dependency patch.

The Sandbox image is rebuilt on a freshly pinned Debian Bookworm runtime base and pins its release toolchain's transitive basic-ftp client to a patched version. Neither change alters the embedded Agent runtimes, image behavior, or documented workflows.

- **Refreshed Debian Bookworm runtime base.** The sandbox Dockerfile pins its runtime stage to a newer `debian:bookworm-slim` digest, moving it off the previous pin. Because every variant image (`full`, `codex`, `copilot`, `glm`, `opencode`, and `pi`) builds from that stage, each is rebuilt on the current base packages. The Node.js build stage and the installed Agent/tooling versions are untouched, so existing deployments see no runtime or interface change.
- **Patched transitive `basic-ftp` in the release toolchain.** The image package now declares an npm `overrides` entry pinning the transitive `basic-ftp` FTP client to patched 6.2.3, replacing the 5.3.1 resolved through `get-uri` and the proxy-agent chain. That dependency belongs to the image's dev/release tooling and is excluded from the published image (`npm ci --omit=dev`), so the shipped runtime is unchanged while the stale transitive client is patched for builds and releases.

### Commits

- `fix(sandbox): override basic-ftp to patched 6.2.3` (0595c98)
- `build(sandbox): refresh debian bookworm base image` (e63f4b5)

## 0.5.2

OpenCode runtime bump and patched transitive locks.

The Sandbox image upgrades its embedded OpenCode runtime from 1.18.18 to 1.18.30 and advances a patched transitive hono dependency in its locked dependency tree. The bump carries the OpenCode fix line forward across the full and opencode variants as well as the repository's pinned integration baseline and related docs, while the lock change needs no direct dependency or behavioral adjustment.

- **OpenCode 1.18.18 → 1.18.30.** The full and opencode image variants now embed `opencode-ai` 1.18.30. The repository's pinned OpenCode integration baseline is bumped to match, and the getting-started guide, the OpenCode provider page, and the image variant table are updated so the documented executable version matches what ships in the image.
- **Patched transitive hono lock.** The sandbox image's lockfile advances the transitive hono HTTP library 4.13.2 → 4.13.7 to pull in upstream patches, with no direct dependency or behavioral change required.

### Commits

- `build(sandbox): upgrade opencode to 1.18.30` (9c3b28e)
- `build(sandbox): update patched hono lock` (facfe37)

## 0.5.1

Dependency security fixes.

- **Patch vulnerable transitive dependencies.** The sandbox image's locked dependency tree now uses patched versions of the vulnerable transitive utilities `fast-uri` and `qs`, so no direct dependency, API, or behavioral change is required. `fast-uri` advances 3.1.5 → 3.1.7 and `qs` advances 6.15.3 → 6.16.0, both address/query-string utilities pulled in through the runtime's HTTP stack, closing known security holes in the bundled transitive tree while existing workflows run unchanged.

### Commits

- `fix(sandbox): update vulnerable transitive dependencies` (b468b46)

## 0.5.0

Sandbox release pipeline polish.

- **Releases now publish their own overview and changelog.** Each release pushes `DOCKERHUB.md` as the Docker Hub repository overview through Docker Hub's metadata API, using a read/write personal access token from the caller's normal Docker configuration that is kept separate from the temporary browser login used for image publication. The token is verified before building and the pushed overview is confirmed afterward; `npm run sync:description --prefix images/sandbox` resynchronizes just the overview. The release-it `after:bump` hook also drafts and writes the sandbox changelog entry straight into `images/sandbox/CHANGELOG.md`.
- **Keyless signing is gated and safely awaited.** Keyless Cosign signing now waits for the maintainer to press Enter before each signature, so device-flow links are not opened until you are ready. Publication pauses once before the signing batch and Cosign's normal browser flow is restored so logins return through the local callback, with a Windows URL-handler shim under WSL to avoid File Explorer windows.
- **Signing can resume without rebuilding.** If signing fails after every image and smoke completed, `npm run release:sandbox -- --recover-signing` resumes from the already-pushed digests without rebuilding or rerunning smoke, and accepts the matching release tag anywhere in current `main` history.

### Commits

- `feat(sandbox): sync Docker Hub overview` (02b39dc)
- `feat(sandbox): automate release changelogs` (3fb9674)
- `fix(sandbox): restore browser signing flow` (5619a72)
- `fix(sandbox): await signing confirmation safely` (cbb51ee)
- `fix(sandbox): gate keyless image signing` (41d9f8a)

## 0.4.1

- Publish `full`, `codex`, `copilot`, `glm`, `opencode`, and `pi` images from one Dockerfile. Versioned and moving tags keep the existing unqualified image as the full variant while allowing deployments to select a smaller single-Agent runtime.
- Keep Node.js and npm, Python and pip, Git, jq, AML, and the selected Agent runtime in every variant while removing general-purpose build and diagnostic packages that Agents do not require by default.
- Build and check every variant independently, run each Agent's live smoke against its pushed digest, sign every digest, and move stable aliases only after the complete matrix succeeds.
- Retain `ghcr.io/we-are-singular/aml-agent-sandbox:dev` as the mutable, unpruned full image built from `main`. This is the first completed variant release after the interrupted 0.4.0 publication.

## 0.3.0

- Update the embedded AML runtime to CLI 0.3.2 and SDK 0.7.0.
- Bring per-Agent execution timeouts, structured-output recovery and nesting, callable JavaScript tools, explicit parallel boundaries, and application observability into image-hosted AML workflows through the updated SDK.

## 0.2.0

- Embed AML CLI 0.3.1 and SDK 0.6.0 with bare-import resolution that remains visible behind mounted Workspaces.
- Smoke deterministic AML execution from a clean Workspace without local dependencies.
- Publish stable Docker Hub images as the version and `latest`, while GHCR `dev` tracks pushes to `main`.
- Rename the source and GitHub release lane to Sandbox while retaining the `aml-agent-sandbox` image name.

## 0.1.0

- Establish a Debian Bookworm/glibc runtime with Node.js 26, npm, Python 3, Git, and common Agent shell/network utilities.
- Remove duplicated OpenCode payloads and Pi's unused optional interactive assets from the headless ACP runtime.
- Run as the unprivileged `aml` user with writable runtime and Workspace directories.
- Pin the Codex, GitHub Copilot, GLM, OpenCode, Pi, and ACP executable versions used by AML's smoke matrix.
- Add local non-root conformance checks and package/version verification.
- Validate all five AML Agent providers through the Docker Sandbox and Workspace contract.
