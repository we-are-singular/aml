/** Immutable JSON-compatible value accepted by OpenCode request and provider settings. */
type OpenCodeJsonValue = null | number | boolean | string | OpenCodeJsonArray | OpenCodeJsonObject

/** Readonly array of JSON-compatible OpenCode values. */
interface OpenCodeJsonArray extends ReadonlyArray<OpenCodeJsonValue> {}

/** Readonly object of JSON-compatible OpenCode values. */
interface OpenCodeJsonObject {
  /** Supplies one JSON-compatible property value. */
  readonly [name: string]: OpenCodeJsonValue
}

/** Explicit provider, model, and optional variant selection. */
interface OpenCodeModelSelectionObject {
  /** Provider identifier owning the selected model. */
  readonly providerID: string

  /** Model identifier within the selected provider. */
  readonly model: string

  /** Named model variant to select when available. */
  readonly variant?: string
}

/** Shorthand `provider/model` string or structured model selection. */
type OpenCodeModelSelection = string | OpenCodeModelSelectionObject

/** Enterprise service connection used by OpenCode. */
interface OpenCodeEnterpriseConfig {
  /** Base URL of the enterprise OpenCode service. */
  readonly url?: string
}

/** Decision OpenCode applies when a permission rule matches. */
type OpenCodePermissionEffect = "allow" | "deny" | "ask"

/** One ordered tool permission rule evaluated last-match-wins by OpenCode. */
export interface OpenCodePermissionRule {
  /** Tool or permission action name or wildcard pattern. */
  readonly action: string

  /** Resource selector or wildcard pattern matched by this rule. */
  readonly resource: string

  /** Decision applied when both action and resource match. */
  readonly effect: OpenCodePermissionEffect
}

/** Ordered list of tool permission rules applied by OpenCode. */
type OpenCodePermissionRuleset = readonly OpenCodePermissionRule[]

/** Resource policy actions enforced by OpenCode. */
type OpenCodePolicyAction =
  | "provider.use"
  | "tool.use"
  | "experimental.tool.auto"
  | "experimental.permission.save"
  | "experimental.server.pair"
  | "integration.connect"
  | "integration.use"
  | "mcp.use"
  | "skill.use"
  | "plugin.use"
  | "websearch.use"

/** Allow-or-deny rule controlling access to OpenCode providers, tools, or integrations. */
interface OpenCodePolicyConfig {
  /** Policy action governed by this rule. */
  readonly action: OpenCodePolicyAction

  /** Resource selector matched by this policy rule. */
  readonly resource: string

  /** Whether matching access is permitted or denied. */
  readonly effect: "allow" | "deny"
}

/** HTTP headers added to requests made by an Agent, provider, model, or variant. */
interface OpenCodeHeadersConfig {
  /** Supplies one request header value. */
  readonly [name: string]: string
}

/** Provider-native request headers and JSON body overrides for an Agent. */
interface OpenCodeAgentRequestConfig {
  /** HTTP headers merged into requests sent for this Agent. */
  readonly headers?: OpenCodeHeadersConfig

  /** Extra JSON body properties merged into model requests for this Agent. */
  readonly body?: OpenCodeJsonObject
}

/** Configuration for one native OpenCode Agent profile. */
interface OpenCodeAgentConfig {
  /** Default model selected when this Agent runs. */
  readonly model?: OpenCodeModelSelection

  /** Provider-native request headers and body overrides for this Agent. */
  readonly request?: OpenCodeAgentRequestConfig

  /** Custom system prompt replacing OpenCode's default model prompt. */
  readonly system?: string

  /** Human-readable role description used for Agent discovery. */
  readonly description?: string

  /** Whether the Agent is primary, delegated, or available in both roles. */
  readonly mode?: "subagent" | "primary" | "all"

  /** Whether OpenCode hides the Agent from normal selection interfaces. */
  readonly hidden?: boolean

  /** Hex color (`#RRGGBB`) used to display the Agent. */
  readonly color?: string

  /** Maximum number of execution steps allowed for this Agent. */
  readonly steps?: number

  /** Whether OpenCode disables this Agent profile. */
  readonly disabled?: boolean

  /** Ordered permission rules layered on top of top-level permissions for this Agent. */
  readonly permissions?: OpenCodePermissionRuleset
}

/** Named built-in Agent overrides and custom Agent definitions. */
interface OpenCodeAgentProfilesConfig {
  /** Defines or overrides one Agent under its OpenCode identifier. */
  readonly [name: string]: OpenCodeAgentConfig
}

/** File-watcher behavior for the OpenCode project. */
interface OpenCodeWatcherConfig {
  /** Path patterns excluded from filesystem watching. */
  readonly ignore?: readonly string[]
}

/** Environment variables supplied to one formatter, LSP, or MCP process. */
interface OpenCodeEnvironmentConfig {
  /** Supplies one environment variable value. */
  readonly [name: string]: string
}

/** Override for one built-in or custom formatter. */
interface OpenCodeFormatterConfig {
  /** Whether OpenCode disables this formatter. */
  readonly disabled?: boolean

  /** Executable followed by arguments used to format a file. */
  readonly command?: readonly string[]

  /** Environment variables supplied to the formatter process. */
  readonly environment?: OpenCodeEnvironmentConfig

  /** File extensions handled by the formatter. */
  readonly extensions?: readonly string[]
}

/** Formatter overrides keyed by built-in or custom formatter name. */
interface OpenCodeFormattersConfig {
  /** Configures one formatter. */
  readonly [name: string]: OpenCodeFormatterConfig
}

/** Configuration that explicitly disables one language server. */
interface OpenCodeDisabledLspConfig {
  /** Required disable marker for this language-server entry. */
  readonly disabled: true
}

/** JSON-compatible initialization options passed to a language server. */
interface OpenCodeLspInitializationConfig {
  /** Supplies one server-specific initialization option. */
  readonly [name: string]: unknown
}

/** Launch configuration for a built-in or custom language server. */
interface OpenCodeLspLaunchConfig {
  /** Executable followed by arguments used to launch the language server. */
  readonly command: readonly string[]

  /** File extensions handled by the language server. */
  readonly extensions?: readonly string[]

  /** Whether OpenCode disables this language server. */
  readonly disabled?: boolean

  /** Environment variables supplied to the language-server process. */
  readonly env?: OpenCodeEnvironmentConfig

  /** Server-specific initialization options sent during LSP startup. */
  readonly initialization?: OpenCodeLspInitializationConfig
}

/** Language-server overrides keyed by built-in or custom server name. */
interface OpenCodeLanguageServersConfig {
  /** Disables or configures one language server. */
  readonly [name: string]: OpenCodeDisabledLspConfig | OpenCodeLspLaunchConfig
}

/** Image normalization and size limits for OpenCode media attachments. */
interface OpenCodeImageMediaConfig {
  /** Whether OpenCode automatically resizes oversized images. */
  readonly auto_resize?: boolean

  /** Maximum image width in pixels. */
  readonly max_width?: number

  /** Maximum image height in pixels. */
  readonly max_height?: number

  /** Maximum encoded image payload size in bytes. */
  readonly max_base64_bytes?: number
}

/** Media processing configuration used by OpenCode. */
interface OpenCodeMediaConfig {
  /** Image resizing and payload limits. */
  readonly image?: OpenCodeImageMediaConfig
}

/** Retention limits applied to native tool output. */
interface OpenCodeToolOutputConfig {
  /** Maximum number of output lines retained. */
  readonly max_lines?: number

  /** Maximum number of output bytes retained. */
  readonly max_bytes?: number
}

/** Phase-specific MCP timeouts in milliseconds. */
interface OpenCodeMcpTimeoutConfig {
  /** Startup connection timeout in milliseconds. */
  readonly startup?: number

  /** Tool-catalog discovery timeout in milliseconds. */
  readonly catalog?: number

  /** Tool-execution timeout in milliseconds. */
  readonly execution?: number
}

/** MCP protocol version negotiation mode. */
type OpenCodeMcpProtocol = "auto" | "legacy" | "2026-07-28"

/** Native local-process MCP server configuration. */
interface OpenCodeLocalMcpConfig {
  /** Selects local process transport. */
  readonly type: "local"

  /** Executable followed by arguments used to launch the MCP server. */
  readonly command: readonly string[]

  /** Working directory from which the MCP process starts. */
  readonly cwd?: string

  /** Environment variables supplied to the MCP process. */
  readonly environment?: OpenCodeEnvironmentConfig

  /** Whether OpenCode disables this MCP server. */
  readonly disabled?: boolean

  /** Phase-specific MCP timeouts in milliseconds. */
  readonly timeout?: OpenCodeMcpTimeoutConfig

  /** Whether OpenCode exposes this server's tools inside Code Mode. */
  readonly codemode?: boolean

  /** Protocol version negotiation strategy for this server. */
  readonly protocol?: OpenCodeMcpProtocol

  /** Whether OpenCode pools connections to this MCP server. */
  readonly pool?: boolean
}

/** OAuth client settings for a remote MCP server. */
interface OpenCodeMcpOAuthConfig {
  /** OAuth client identifier. */
  readonly client_id?: string

  /** OAuth client secret. */
  readonly client_secret?: string

  /** Space-delimited OAuth scopes requested from the server. */
  readonly scope?: string

  /** Local callback port used during OAuth authorization. */
  readonly callback_port?: number

  /** Explicit OAuth redirect URI. */
  readonly redirect_uri?: string

  /** Explicit OAuth authorization-server metadata URL. */
  readonly auth_server_metadata_url?: string
}

/** Native remote HTTP MCP server configuration. */
interface OpenCodeRemoteMcpConfig {
  /** Selects remote transport. */
  readonly type: "remote"

  /** URL of the remote MCP endpoint. */
  readonly url: string

  /** Whether OpenCode disables this MCP server. */
  readonly disabled?: boolean

  /** HTTP headers supplied to the remote MCP endpoint. */
  readonly headers?: OpenCodeHeadersConfig

  /** OAuth settings, or `false` to disable OAuth auto-detection. */
  readonly oauth?: false | OpenCodeMcpOAuthConfig

  /** Named identity configuration used to acquire bearer tokens for this server. */
  readonly identity?: string

  /** Phase-specific MCP timeouts in milliseconds. */
  readonly timeout?: OpenCodeMcpTimeoutConfig

  /** Whether OpenCode exposes this server's tools inside Code Mode. */
  readonly codemode?: boolean

  /** Protocol version negotiation strategy for this server. */
  readonly protocol?: OpenCodeMcpProtocol

  /** Whether OpenCode pools connections to this MCP server. */
  readonly pool?: boolean
}

/** Named native MCP servers keyed by the name exposed to OpenCode Agents. */
interface OpenCodeMcpServersConfig {
  /** Defines one local or remote MCP server. */
  readonly [name: string]: OpenCodeLocalMcpConfig | OpenCodeRemoteMcpConfig
}

/** Top-level OpenCode MCP timeouts and server definitions. */
interface OpenCodeMcpConfig {
  /** Default phase-specific MCP timeouts in milliseconds. */
  readonly timeout?: OpenCodeMcpTimeoutConfig

  /** Named native MCP servers available to OpenCode. */
  readonly servers?: OpenCodeMcpServersConfig
}

/** Token retention settings applied during conversation compaction. */
interface OpenCodeCompactionKeepConfig {
  /** Recent token count preserved during compaction. */
  readonly tokens?: number
}

/** Automatic conversation compaction behavior. */
interface OpenCodeCompactionConfig {
  /** Whether OpenCode compacts automatically near the context limit. */
  readonly auto?: boolean

  /** Whether compaction runs in the background. */
  readonly background?: boolean

  /** Recent history retained during compaction. */
  readonly keep?: OpenCodeCompactionKeepConfig

  /** Headroom buffer expressed as a token count or percentage string. */
  readonly buffer?: string | number
}

/** One named OpenCode slash command and the prompt it expands to. */
interface OpenCodeCommandDefinition {
  /** Prompt template rendered when the command is invoked. */
  readonly template: string

  /** Human-readable command description shown by OpenCode. */
  readonly description?: string

  /** Agent profile selected when the command runs. */
  readonly agent?: string

  /** Model selected when the command runs. */
  readonly model?: OpenCodeModelSelection

  /** Whether the command runs as a delegated subagent. */
  readonly subagent?: boolean

  /** Legacy alias for running the command as a delegated subagent. */
  readonly subtask?: boolean
}

/** Named slash command definitions keyed by command name. */
interface OpenCodeCommandsConfig {
  /** Defines one command under its OpenCode command name. */
  readonly [name: string]: OpenCodeCommandDefinition
}

/** Git-backed reference content available to OpenCode. */
interface OpenCodeGitReferenceConfig {
  /** Git repository URL or repository identifier. */
  readonly repository: string

  /** Branch selected from the repository; omitted to use its default branch. */
  readonly branch?: string

  /** Human-readable explanation of the reference. */
  readonly description?: string

  /** Whether OpenCode hides the reference from normal discovery. */
  readonly hidden?: boolean
}

/** Filesystem-backed reference content available to OpenCode. */
interface OpenCodeLocalReferenceConfig {
  /** Local path containing the reference content. */
  readonly path: string

  /** Human-readable explanation of the reference. */
  readonly description?: string

  /** Whether OpenCode hides the reference from normal discovery. */
  readonly hidden?: boolean
}

/** A direct reference string, Git source, or local filesystem source. */
type OpenCodeReferenceConfig = string | OpenCodeGitReferenceConfig | OpenCodeLocalReferenceConfig

/** Named OpenCode references keyed by the name exposed to Agents. */
interface OpenCodeReferencesConfig {
  /** Defines one reference under its OpenCode-visible name. */
  readonly [name: string]: OpenCodeReferenceConfig
}

/** Web search provider selection. */
interface OpenCodeWebSearchConfig {
  /** Identifier of the active web search provider. */
  readonly provider: string
}

/** Provider-native settings passed to an OpenCode plugin. */
interface OpenCodePluginOptions {
  /** Supplies one plugin-defined option value. */
  readonly [name: string]: unknown
}

/** External OpenCode plugin package declaration with optional settings. */
interface OpenCodePluginPackageConfig {
  /** Package name or specifier of the plugin to load. */
  readonly package: string

  /** Plugin-specific configuration options. */
  readonly options?: OpenCodePluginOptions
}

/** Ordered plugin enablement directive or external package declaration. */
type OpenCodePluginConfig = string | OpenCodePluginPackageConfig

/** Directory defaults for local worktree creation. */
interface OpenCodeWorktreeConfig {
  /** Base directory where OpenCode creates worktrees. */
  readonly directory: string
}

/** Periodic warming settings used to keep recently active sessions warm. */
interface OpenCodeWarmingConfig {
  /** Prompt text used for transient warming requests. */
  readonly prompt?: string

  /** Duration string controlling the interval between warming requests. */
  readonly interval?: string

  /** Duration string controlling how long warming stays active. */
  readonly duration?: string
}

/** Compaction mode supported by a provider, model, or variant. */
type OpenCodeProviderCompactionConfig =
  | {
      /** Uses OpenCode summary-based compaction. */
      readonly type: "summary"
    }
  | {
      /** Uses provider-native compaction. */
      readonly type: "native"
    }

/** Cache warming configuration for a provider or model. */
type OpenCodeProviderCacheWarmingConfig = {
  /** Duration string controlling cache-warming cadence. */
  readonly interval?: string

  /** Duration string controlling how long cache warming stays active. */
  readonly duration?: string
}

/** Prompt-cache time-to-live duration string accepted by OpenCode. */
type OpenCodeProviderCacheTtl = `${number}ms` | `${number}s` | `${number}m` | `${number}h` | `${number}d`

/** Prompt-cache settings for a provider or model. */
type OpenCodeProviderCacheConfig = {
  /** Prompt-cache time-to-live duration. */
  readonly ttl?: OpenCodeProviderCacheTtl

  /** Whether or how OpenCode keeps the prompt cache warm. */
  readonly warming?: boolean | OpenCodeProviderCacheWarmingConfig
}

/** HTTP request content encoding used by a provider, model, or variant. */
type OpenCodeProviderEncoding = "zstd" | "gzip" | "none"

/** Mutual TLS credentials used by a provider connection. */
type OpenCodeProviderTlsConfig = {
  /** Client certificate PEM or path. */
  readonly cert: string

  /** Client private key PEM or path. */
  readonly key: string

  /** Optional passphrase for an encrypted client private key. */
  readonly passphrase?: string
}

/** Provider connection, transport, timeout, and custom adapter settings. */
interface OpenCodeProviderSettingsConfig {
  /** Supplies one adapter-specific setting value. */
  readonly [name: string]: OpenCodeJsonValue | undefined

  /** Compaction strategy for models on this provider. */
  readonly compaction?: OpenCodeProviderCompactionConfig

  /** Prompt-cache TTL and warming settings. */
  readonly cache?: OpenCodeProviderCacheConfig

  /** Request compression encoding. */
  readonly encoding?: OpenCodeProviderEncoding

  /** Full-request timeout in milliseconds, or `false` to disable it. */
  readonly timeout?: number | false

  /** Response-header timeout in milliseconds, or `false` to disable it. */
  readonly headerTimeout?: number | false

  /** Maximum delay in milliseconds between streamed chunks, or `false` to disable it. */
  readonly chunkTimeout?: number | false

  /** Underlying network transport used for model requests. */
  readonly transport?: "http" | "websocket"

  /** Mutual TLS client certificate configuration. */
  readonly tls?: OpenCodeProviderTlsConfig
}

/** Assistant-message field carrying reasoning output for OpenAI-compatible endpoints. */
type OpenCodeReasoningField = "reasoning" | "reasoning_content" | "reasoning_text" | (string & {})

/** Compatibility flags shared by OpenCode providers and models. */
interface OpenCodeProviderCompatibilityConfig {
  /** Assistant-message field that carries reasoning for OpenAI Chat endpoints. */
  readonly reasoningField?: OpenCodeReasoningField

  /** Whether to send the reasoning field on every prior assistant message. */
  readonly requireReasoning?: boolean

  /** Body field name used for the output token limit. */
  readonly maxTokensField?: "max_completion_tokens" | "max_tokens"

  /** Whether to fail streams that end without `finish_reason`. */
  readonly requireFinishReason?: boolean

  /** Whether to insert an assistant message between a tool result and next user message. */
  readonly requireAssistantAfterTool?: boolean

  /** Whether the endpoint accepts `prompt_cache_key`. */
  readonly supportsPromptCacheKey?: boolean

  /** Whether to request usage in streams via `stream_options.include_usage`. */
  readonly streamUsage?: boolean

  /** Prompt-cache marker syntax accepted by the endpoint. */
  readonly cacheFormat?: "anthropic" | "alibaba"

  /** Whether to drop prior thinking blocks that lack a signature. */
  readonly requireSignature?: boolean

  /** Where a System One decision host reads media inputs. */
  readonly mediaInput?: "assets" | "state" | "root"
}

/** Model-level compatibility flags extending provider compatibility settings. */
interface OpenCodeModelCompatibilityConfig extends OpenCodeProviderCompatibilityConfig {
  /** Whether the model supports Anthropic thinking-prefix mismatch controls. */
  readonly supportsThinkingBlockBinding?: boolean

  /** Whether the model supports per-message reasoning effort updates. */
  readonly supportsEffortUpdates?: boolean

  /** Whether the model supports mid-conversation system message updates. */
  readonly supportsSystemUpdates?: boolean

  /** Mid-conversation tool changes the endpoint accepts in place without breaking the prompt cache. */
  readonly supportsToolUpdates?: readonly ("add" | "remove" | "replace")[]
}

/** Open-ended model category reported by OpenCode. */
type OpenCodeModelType =
  | "chat"
  | "decision"
  | "image"
  | "video"
  | "realtime"
  | "embedding"
  | "transcription"
  | "speech"
  | (string & {})

/** Model-level adapter settings overriding provider defaults. */
interface OpenCodeModelSettingsConfig {
  /** Supplies one adapter-specific model setting value. */
  readonly [name: string]: OpenCodeJsonValue | undefined

  /** Compaction strategy for this model. */
  readonly compaction?: OpenCodeProviderCompactionConfig

  /** Prompt-cache TTL and warming settings for this model. */
  readonly cache?: OpenCodeProviderCacheConfig

  /** Request compression encoding for this model. */
  readonly encoding?: OpenCodeProviderEncoding
}

/** Reasoning token budget bounds advertised for a model. */
interface OpenCodeModelReasoningBudgetConfig {
  /** Minimum reasoning token budget accepted by this model. */
  readonly min?: number

  /** Maximum reasoning token budget accepted by this model. */
  readonly max?: number
}

/** Reasoning capability metadata advertised for a model. */
type OpenCodeModelReasoningCapabilityConfig =
  | {
      /** Marks the model as not supporting reasoning controls. */
      readonly supported: false
    }
  | {
      /** Marks the model as supporting reasoning controls. */
      readonly supported: true

      /** Whether reasoning can be toggled on or off. */
      readonly toggle?: boolean

      /** Named effort levels accepted by this model. */
      readonly effort?: readonly string[]

      /** Token budget bounds accepted by this model. */
      readonly budget?: OpenCodeModelReasoningBudgetConfig
    }

/** Capability flags advertised for a configured model. */
interface OpenCodeModelCapabilitiesConfig {
  /** Input modalities accepted by the model. */
  readonly input?: readonly string[]

  /** Output modalities produced by the model. */
  readonly output?: readonly string[]

  /** Reasoning support and control metadata. */
  readonly reasoning?: OpenCodeModelReasoningCapabilityConfig

  /** Whether the model supports tool calls. */
  readonly tools?: boolean

  /** Freeform grammar formats supported by the model. */
  readonly freeform?: readonly ("lark" | "regex" | "text")[]

  /** Whether callers may configure sampling temperature. */
  readonly temperature?: boolean
}

/** Variant-level adapter settings overriding model defaults. */
interface OpenCodeModelVariantSettingsConfig {
  /** Supplies one adapter-specific variant setting value. */
  readonly [name: string]: OpenCodeJsonValue | undefined

  /** Compaction strategy for this variant. */
  readonly compaction?: OpenCodeProviderCompactionConfig

  /** Request compression encoding for this variant. */
  readonly encoding?: OpenCodeProviderEncoding
}

/** Named variant override attached to a configured model. */
interface OpenCodeModelVariantConfig {
  /** Selectable identifier for this model variant. */
  readonly id: string

  /** HTTP headers added for requests using this variant. */
  readonly headers?: OpenCodeHeadersConfig

  /** Extra JSON body properties merged into requests using this variant. */
  readonly body?: OpenCodeJsonObject

  /** Adapter settings applied for this variant. */
  readonly settings?: OpenCodeModelVariantSettingsConfig
}

/** Context threshold selecting one tiered model pricing entry. */
interface OpenCodeModelCostTierConfig {
  /** Selects context-window size tiering. */
  readonly type: "context"

  /** Context token threshold at which this pricing tier applies. */
  readonly size: number
}

/** Cache-token pricing rates within a model cost tier. */
interface OpenCodeModelCacheCostConfig {
  /** Price assigned to cached input reads. */
  readonly read?: number

  /** Price assigned to cached input writes. */
  readonly write?: number
}

/** Provider-reported pricing entry for one model or context tier. */
interface OpenCodeModelCostConfig {
  /** Optional threshold defining when this pricing tier applies. */
  readonly tier?: OpenCodeModelCostTierConfig

  /** Price assigned to input tokens. */
  readonly input: number

  /** Price assigned to output tokens. */
  readonly output: number

  /** Optional pricing assigned to cached input reads and writes. */
  readonly cache?: OpenCodeModelCacheCostConfig
}

/** Context, input, and output token limits for a configured model. */
interface OpenCodeModelLimitConfig {
  /** Maximum context-window size in tokens. */
  readonly context?: number

  /** Optional maximum input size in tokens. */
  readonly input?: number

  /** Maximum output size in tokens. */
  readonly output?: number
}

/** Realtime voice protocol, transports, and authentication for a configured model. */
interface OpenCodeModelRealtimeConfig {
  /** Voice protocol identifier such as `openai-realtime` or `gemini-live`. */
  readonly protocol: string

  /** Transports supported when connecting to the realtime model. */
  readonly transports?: readonly ("webrtc" | "websocket")[]

  /** How the realtime model authenticates its WebSocket session. */
  readonly auth?: "ephemeral" | "none" | "direct"
}

/** One model added to or overridden within an OpenCode provider. */
interface OpenCodeProviderModelConfig {
  /** Underlying provider model identifier when different from the map key. */
  readonly modelID?: string

  /** Human-readable model name displayed by OpenCode. */
  readonly name?: string

  /** Model family used for grouping and compatibility behavior. */
  readonly family?: string

  /** Model release date string understood by OpenCode. */
  readonly releaseDate?: string

  /** Model output category such as chat, image, or realtime. */
  readonly type?: OpenCodeModelType

  /** Whether OpenCode excludes this model from selection. */
  readonly disabled?: boolean

  /** Adapter package specifier overriding the provider's adapter. */
  readonly package?: string

  /** Realtime voice protocol, transports, and authentication settings. */
  readonly realtime?: OpenCodeModelRealtimeConfig

  /** Adapter settings overriding provider settings for this model. */
  readonly settings?: OpenCodeModelSettingsConfig

  /** HTTP headers added to requests for this model. */
  readonly headers?: OpenCodeHeadersConfig

  /** Extra JSON body properties merged into requests for this model. */
  readonly body?: OpenCodeJsonObject

  /** Model-specific protocol compatibility overrides. */
  readonly compatibility?: OpenCodeModelCompatibilityConfig

  /** Capabilities advertised for this model. */
  readonly capabilities?: OpenCodeModelCapabilitiesConfig

  /** Named selectable variants exposed for this model. */
  readonly variants?: readonly OpenCodeModelVariantConfig[]

  /** Flat or tiered pricing entries for this model. */
  readonly cost?: OpenCodeModelCostConfig | readonly OpenCodeModelCostConfig[]

  /** Context, input, and output token limits for this model. */
  readonly limit?: OpenCodeModelLimitConfig
}

/** Named model definitions owned by one provider. */
interface OpenCodeProviderModelsConfig {
  /** Defines one model under its OpenCode-visible identifier. */
  readonly [model: string]: OpenCodeProviderModelConfig
}

/** Gateway model-list discovery settings for a provider. */
interface OpenCodeProviderDiscoveryConfig {
  /** Gateway model-list format to read. */
  readonly format: "openai" | "openrouter" | "litellm"

  /** Model-list URL path on the `settings.baseURL` host. */
  readonly path?: string
}

/** Native configuration for one OpenCode model provider. */
interface OpenCodeProviderConfig {
  /** Human-readable provider name. */
  readonly name?: string

  /** Environment-variable names from which credentials may be discovered. */
  readonly env?: readonly string[]

  /** Adapter package specifier implementing this provider. */
  readonly package?: string

  /** Canonical provider identifier used for catalog matching. */
  readonly canonical?: string

  /** Named identity configuration used to acquire provider tokens. */
  readonly identity?: string

  /** Discover the provider's models from its gateway's model list. */
  readonly discovery?: OpenCodeProviderDiscoveryConfig

  /** Provider connection, timeout, cache, and adapter settings. */
  readonly settings?: OpenCodeProviderSettingsConfig

  /** HTTP headers added to requests sent to this provider. */
  readonly headers?: OpenCodeHeadersConfig

  /** Extra JSON body properties merged into requests sent to this provider. */
  readonly body?: OpenCodeJsonObject

  /** Protocol compatibility overrides applied to this provider. */
  readonly compatibility?: OpenCodeProviderCompatibilityConfig

  /** Models added to or overridden for this provider. */
  readonly models?: OpenCodeProviderModelsConfig
}

/** Named OpenCode providers keyed by provider identifier. */
interface OpenCodeProvidersConfig {
  /** Configures one provider under its OpenCode identifier. */
  readonly [provider: string]: OpenCodeProviderConfig
}

/** OIDC identity provider configuration used to acquire bearer tokens. */
interface OpenCodeOidcIdentityConfig {
  /** Selects OIDC token acquisition. */
  readonly type: "oidc"

  /** Display name for this identity configuration. */
  readonly name: string

  /** OIDC issuer URL. */
  readonly issuer: string

  /** OIDC client identifier. */
  readonly client_id: string

  /** Optional OIDC client secret. */
  readonly client_secret?: string

  /** Space-delimited OIDC scopes requested during login. */
  readonly scope?: string

  /** Local callback port used during interactive OIDC authorization. */
  readonly callback_port?: number

  /** Explicit OIDC redirect URI. */
  readonly redirect_uri?: string

  /** Token type returned from the OIDC flow. */
  readonly token?: "access" | "id"
}

/** Command-based identity provider configuration used to acquire bearer tokens. */
interface OpenCodeCommandIdentityConfig {
  /** Selects command execution for token acquisition. */
  readonly type: "command"

  /** Display name for this identity configuration. */
  readonly name: string

  /** Executable followed by arguments that prints a bearer token. */
  readonly command: readonly string[]
}

/** Named identity providers referenced by providers or remote MCP servers. */
interface OpenCodeIdentitiesConfig {
  /** Configures one named identity provider. */
  readonly [name: string]: OpenCodeOidcIdentityConfig | OpenCodeCommandIdentityConfig
}

/** Model override for experimental image generation tools. */
interface OpenCodeMediaGenerationConfig {
  /** Model used for media generation. */
  readonly model?: OpenCodeModelSelection
}

/** Model and duration override for the experimental video generation tool. */
interface OpenCodeVideoGenerationConfig extends OpenCodeMediaGenerationConfig {
  /** Default video length in seconds when the configured model is used. */
  readonly duration?: number
}

/** Unstable settings and feature flags whose behavior may change between OpenCode versions. */
interface OpenCodeExperimentalConfig {
  /** Experimental resource policies evaluated by OpenCode. */
  readonly policies?: readonly OpenCodePolicyConfig[]

  /** Enables the portable shell command permission scanner. */
  readonly portable_shell_scanner?: boolean

  /** Enables the Code Mode VM backend. */
  readonly codemode_vm?: boolean

  /** Deprecated: session tools are always available in local sessions. */
  readonly session_tools?: boolean

  /** Enables all experimental feature flags. */
  readonly all_flags?: boolean

  /** Enables or configures the video generation tool. */
  readonly video_generate?: boolean | OpenCodeVideoGenerationConfig

  /** Enables normalized part-row database storage. */
  readonly part_rows?: boolean

  /** Enables or configures the image generation tool. */
  readonly image_generate?: boolean | OpenCodeMediaGenerationConfig

  /** Maximum nested subagent recursion depth. */
  readonly subagent_depth?: number

  /** Idle timeout duration string before unloading a location, or `false` to disable. */
  readonly location_idle_timeout?: string | false

  /** Explicit machine relay URLs, or `false` to disable relays. */
  readonly machine_relays?: false | readonly string[]

  /** Enables session artifact tools. */
  readonly artifacts?: boolean

  /** Enables Bifrost provider integration. */
  readonly bifrost?: boolean

  /** Enables browser stream tunneling. */
  readonly browser_stream_tunnel?: boolean

  /** Enables Code Mode subagent APIs. */
  readonly codemode_agents?: boolean

  /** Enables the persistent Code Mode REPL. */
  readonly codemode_repl?: boolean

  /** Enables console watch triggers. */
  readonly console_watches?: boolean

  /** Enables full Code Mode tool exposure. */
  readonly full_codemode?: boolean

  /** Enables home-directory memory persistence. */
  readonly home_memory?: boolean

  /** Enables paired remote machine support. */
  readonly machines?: boolean

  /** Enables MCP Apps UI views. */
  readonly mcp_apps?: boolean

  /** Enables blob-backed media storage. */
  readonly media_blob?: boolean

  /** Enables model promotion notices. */
  readonly model_promotions?: boolean

  /** Enables model speed metrics. */
  readonly model_speeds?: boolean

  /** Enables Portkey provider integration. */
  readonly portkey?: boolean

  /** Enables personal per-project config overlays. */
  readonly project_overlay?: boolean

  /** Enables rich media attachment handling. */
  readonly rich_media?: boolean

  /** Enables session asset listing. */
  readonly session_asset?: boolean

  /** Enables side threads for `/btw` questions. */
  readonly side_threads?: boolean

  /** Enables sidebar multi-select in desktop and web apps. */
  readonly sidebar_multi_select?: boolean

  /** Enables SQLite full-text session search. */
  readonly sqlite_fts?: boolean

  /** Enables the todo list tool. */
  readonly todo?: boolean

  /** Sends mid-conversation tool updates in place on supporting models. */
  readonly tool_updates?: boolean
}

/**
 * Native OpenCode v2 configuration accepted by {@link opencodeAgent}.
 *
 * Every top-level property is optional. Optional nested properties remain
 * absent unless authored, leaving the installed OpenCode v2 runtime to apply
 * its native defaults. AML requires a finite, acyclic JSON graph, captures it
 * before process acquisition, then overlays the effective AML model, `aml`
 * Agent profile, staged Skill paths, and portable permission denials.
 */
export interface OpenCodeConfig {
  /** JSON Schema URL used by editors to validate a serialized config file. */
  readonly $schema?: string

  /** Default shell used by OpenCode for terminal and shell tool execution. */
  readonly shell?: string

  /** Default model used when no session or Agent model is selected. */
  readonly model?: OpenCodeModelSelection

  /** Default primary Agent used when no session Agent is selected. */
  readonly default_agent?: string

  /** Automatic update policy for OpenCode. */
  readonly update?: "disable" | "notify" | "auto"

  /** Session sharing policy: manual, automatic, or disabled. */
  readonly share?: "auto" | "manual" | "disabled"

  /** Enterprise sharing service connection. */
  readonly enterprise?: OpenCodeEnterpriseConfig

  /** Username displayed in conversations and telemetry identity. */
  readonly username?: string

  /** IANA time zone used for scheduled automations. */
  readonly timezone?: string

  /** Whether OpenCode allows scheduled and event-driven automations. */
  readonly automations?: boolean

  /** Ordered top-level tool permission rules applied to all Agents. */
  readonly permissions?: OpenCodePermissionRuleset

  /** Ordered policies controlling access to providers, tools, and integrations. */
  readonly policies?: readonly OpenCodePolicyConfig[]

  /** Named built-in Agent overrides and custom Agent definitions. */
  readonly agents?: OpenCodeAgentProfilesConfig

  /** Whether OpenCode records filesystem snapshots for undo and revert behavior. */
  readonly snapshots?: boolean

  /** File-watcher settings, including ignored path patterns. */
  readonly watcher?: OpenCodeWatcherConfig

  /** Enables built-in formatters, disables them, or configures per-formatter overrides. */
  readonly formatter?: boolean | OpenCodeFormattersConfig

  /** Enables built-in language servers, disables them, or configures per-server overrides. */
  readonly lsp?: boolean | OpenCodeLanguageServersConfig

  /** Media processing configuration, including image normalization limits. */
  readonly media?: OpenCodeMediaConfig

  /** Native tool output truncation thresholds. */
  readonly tool_output?: OpenCodeToolOutputConfig

  /** Native MCP timeouts and server definitions. */
  readonly mcp?: OpenCodeMcpConfig

  /** Automatic conversation compaction behavior. */
  readonly compaction?: OpenCodeCompactionConfig

  /** Additional filesystem paths or URLs from which OpenCode discovers Skills. */
  readonly skills?: readonly string[]

  /** Named custom slash command definitions. */
  readonly commands?: OpenCodeCommandsConfig

  /** Additional instruction file paths or URLs loaded by OpenCode. */
  readonly instructions?: readonly string[]

  /** Named local or Git reference definitions available as external context. */
  readonly references?: OpenCodeReferencesConfig

  /** Web search provider selection, or `false` to disable web search. */
  readonly websearch?: false | OpenCodeWebSearchConfig

  /** Ordered plugin enablement directives and external package declarations. */
  readonly plugins?: readonly OpenCodePluginConfig[]

  /** Directory defaults for local worktree creation. */
  readonly worktree?: OpenCodeWorktreeConfig

  /** Whether or how OpenCode keeps recently active sessions warm. */
  readonly warming?: boolean | OpenCodeWarmingConfig

  /** Provider-native model, endpoint, and credential definitions. */
  readonly providers?: OpenCodeProvidersConfig

  /** Named identity providers referenced by providers or remote MCP servers. */
  readonly identities?: OpenCodeIdentitiesConfig

  /** Experimental OpenCode settings and feature flags. */
  readonly experimental?: OpenCodeExperimentalConfig
}
