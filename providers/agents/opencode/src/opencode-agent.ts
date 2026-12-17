import {
  defineAcpAgentProvider,
  type AcpAgentLaunch,
  type AcpAgentLaunchContext,
  type AcpAgentProfile,
  type AgentProvider,
} from "@aml-jsx/sdk"
import path from "node:path"

import {
  captureOpenCodeAgentOptions,
  type CapturedOpenCodeAgentOptions,
  type OpenCodeAgentOptions,
} from "./opencode-agent-options.js"
import type { OpenCodeConfig, OpenCodePermissionRule } from "./opencode-config.js"

// Only OpenCode needs these native directory exceptions. The runtime owns the
// private request association; other providers keep their existing behavior.
const AML_AGENT_STAGED_FILES = Symbol.for("@aml-jsx/sdk/agent-staged-files")

// AML requests are one-shot headless evaluations, so disable interactive or
// background OpenCode features that spend side-model calls, check for updates,
// share sessions, or write undo snapshots. Callers can opt back in via `config`.
const OPENCODE_CONFIG_DEFAULTS = {
  agents: {
    title: {
      disabled: true,
    },
  },
  automations: false,
  compaction: {
    background: false,
  },
  share: "disabled",
  snapshots: false,
  update: "disable",
  warming: false,
} as const satisfies OpenCodeConfig

interface OpenCodeStagingGlobal {
  [AML_AGENT_STAGED_FILES]?: WeakMap<object, readonly string[]>
}

/** Agent provider returned by {@link opencodeAgent}. */
export interface OpenCodeAgentProvider extends AgentProvider {
  /** Stable provider identifier reported in Agent requests and traces. */
  readonly name: "opencode"
}

class OpenCodeAcpProfile implements AcpAgentProfile<"opencode"> {
  readonly name = "opencode"
  readonly skillDiscovery = "native"
  readonly #options: Readonly<CapturedOpenCodeAgentOptions>

  constructor(options: Readonly<CapturedOpenCodeAgentOptions>) {
    this.#options = options
  }

  get workingDirectory(): string | undefined {
    return this.#options.directory
  }

  get reservedMcpServerNames(): readonly string[] {
    return Object.keys(configTable(this.#options.config.mcp?.servers))
  }

  createLaunch(context: Readonly<AcpAgentLaunchContext>): Readonly<AcpAgentLaunch> {
    const configuration: NonNullable<AcpAgentLaunch["configuration"]>[number][] = []
    const initialPromptSections: string[] = []
    const deniedPermissions: OpenCodePermissionRule[] = []

    // OpenCode exposes more granular controls than ACP. Translate the portable
    // request into v2 last-match-wins permission rules while the outer Sandbox
    // remains the hard boundary.
    if (context.request.permissions.filesystem === "read-only") {
      // OpenCode v2 maps write, edit, and patch tools to the `edit` permission action.
      deniedPermissions.push({ action: "edit", resource: "*", effect: "deny" })
    }

    if (!context.request.permissions.shell) {
      deniedPermissions.push({ action: "shell", resource: "*", effect: "deny" })
    }

    if (!context.request.permissions.network) {
      deniedPermissions.push(
        { action: "webfetch", resource: "*", effect: "deny" },
        { action: "websearch", resource: "*", effect: "deny" }
      )
    }

    if (context.request.system.length > 0) {
      initialPromptSections.push(`<SYSTEM>\n${context.request.system}\n</SYSTEM>`)
    }

    if (context.amlMcpServerName !== undefined && context.request.tools.length > 0) {
      // OpenCode exposes MCP tools as <server>_<tool>. Name every generated
      // bridge Tool so the model can reliably address the authored capability.
      const toolMappings = context.request.tools
        .map(tool => `- ${tool.name}: ${context.amlMcpServerName}_${tool.name}`)
        .join("\n")
      initialPromptSections.push(`AML JavaScript Tools use these OpenCode MCP tool names:\n${toolMappings}`)
    }

    const configuredAgents = configTable(this.#options.config.agents)
    const configuredCompaction = { ...this.#options.config.compaction }
    const configuredTitleAgent = { ...this.#options.config.agents?.title }
    const configuredAmlAgent = { ...this.#options.config.agents?.aml }
    // A custom system prompt replaces OpenCode's model-specific coding prompt.
    // AML System text instead travels in the initial ACP user turn.
    delete configuredAmlAgent.system
    const stagedFiles =
      (globalThis as typeof globalThis & OpenCodeStagingGlobal)[AML_AGENT_STAGED_FILES]?.get(context.request) ?? []
    const stagedDirectories = new Set([
      ...stagedFiles.map(file => path.posix.dirname(file.replaceAll("\\", "/"))),
      ...context.request.skills.map(skill => skill.directory.replaceAll("\\", "/")),
    ])
    // OpenCode asks for the containing directory's glob, even for one read.
    // Includes have unique directories; skills grant only their staged package.
    const stagedExternalRules: OpenCodePermissionRule[] = [...stagedDirectories].map(directory => ({
      action: "external_directory",
      resource: path.posix.join(directory, "*"),
      effect: "allow",
    }))

    const configuredPermissions = permissionRules(this.#options.config.permissions)
    const configuredAmlPermissions = permissionRules(configuredAmlAgent.permissions)
    const configuredSkills = Array.isArray(this.#options.config.skills)
      ? this.#options.config.skills.filter((entry): entry is string => typeof entry === "string")
      : []

    const overrideModel = context.request.model ?? this.#options.model
    const effectiveModel = parseModelSelection(overrideModel ?? this.#options.config.model)
    if (effectiveModel !== undefined) {
      // OpenCode ACP owns the session model after launch and advertises model
      // variants under the separate `effort` option once `model` is selected.
      configuration.push({ id: "model", value: effectiveModel.model })
      if (effectiveModel.variant !== undefined) {
        configuration.push({ id: "effort", value: effectiveModel.variant })
      }
    }

    const config: OpenCodeConfig = {
      ...OPENCODE_CONFIG_DEFAULTS,
      ...this.#options.config,
      agents: {
        ...OPENCODE_CONFIG_DEFAULTS.agents,
        ...configuredAgents,
        title: {
          ...OPENCODE_CONFIG_DEFAULTS.agents.title,
          ...configuredTitleAgent,
        },
        aml: {
          ...configuredAmlAgent,
          mode: "primary",
          // Agent rules run after top-level permissions in OpenCode v2, so append
          // staged directory allowances first and portable denials last.
          permissions: [...configuredAmlPermissions, ...stagedExternalRules, ...deniedPermissions],
        },
      },
      compaction: {
        ...OPENCODE_CONFIG_DEFAULTS.compaction,
        ...configuredCompaction,
      },
      default_agent: "aml",
      // OpenCode applies top-level permissions to every native Agent profile,
      // so delegated subagents inherit the same portable AML restrictions.
      permissions: [...configuredPermissions, ...deniedPermissions],
      ...(context.request.skills.length === 0
        ? {}
        : {
            skills: [...configuredSkills, ...context.request.skills.map(skill => skill.directory)],
          }),
      ...(overrideModel === undefined ? {} : { model: overrideModel }),
    }

    return Object.freeze({
      args: ["acp", ...this.#options.args],
      command: this.#options.command,
      configuration: Object.freeze(configuration),
      env: {
        ...this.#options.env,
        OPENCODE_CONFIG_CONTENT: JSON.stringify(config),
        OPENCODE_DB: `${context.stateDirectory}/opencode.db`,
        // Preserve caller-provided cache and data directories so deployments can
        // share a warm model catalog or request-local login while AML still owns
        // the invocation database, config, and state directories.
        XDG_CACHE_HOME: this.#options.env.XDG_CACHE_HOME ?? `${context.stateDirectory}/cache`,
        XDG_CONFIG_HOME: `${context.stateDirectory}/config`,
        XDG_DATA_HOME: this.#options.env.XDG_DATA_HOME ?? `${context.stateDirectory}/data`,
        XDG_STATE_HOME: `${context.stateDirectory}/state`,
      },
      ...(initialPromptSections.length === 0 ? {} : { initialPromptPrefix: initialPromptSections.join("\n\n") }),
      permissionPolicy: "allow_always",
      ...(context.amlMcpServerName === undefined || context.request.output === undefined
        ? {}
        : {
            structuredOutputInstruction:
              `Call the OpenCode MCP tool "${context.amlMcpServerName}_aml_submit_result" once with the final value ` +
              "in its result field. If the tool returns an error, correct the result and retry the call. " +
              "After the tool accepts a result, do not call it again. Do not return substitute JSON only as message text.",
          }),
    })
  }
}

/**
 * Creates an OpenCode Agent through its native ACP server.
 *
 * The selected host or Sandbox must contain the configured OpenCode v2 command.
 * Options are validated and captured before process acquisition. AML translates
 * portable permissions into OpenCode v2 permission rules, while the enclosing
 * Sandbox remains the process-level enforcement boundary.
 *
 * @param options Native configuration, command, environment, model, and directory.
 */
export function opencodeAgent(options: OpenCodeAgentOptions = {}): Readonly<OpenCodeAgentProvider> {
  const profile = new OpenCodeAcpProfile(captureOpenCodeAgentOptions(options))
  return defineAcpAgentProvider(profile)
}

function configTable<Value>(value: Readonly<Record<string, Value>> | undefined): Readonly<Record<string, Value>> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value : {}
}

function permissionRules(rules: OpenCodeConfig["permissions"]): readonly OpenCodePermissionRule[] {
  return Array.isArray(rules) ? rules : []
}

function parseModelSelection(
  model: OpenCodeConfig["model"]
): Readonly<{ readonly model: string; readonly variant?: string }> | undefined {
  if (model === undefined) return undefined
  if (typeof model === "string") {
    const hash = model.lastIndexOf("#")
    if (hash > 0 && hash < model.length - 1) {
      return { model: model.slice(0, hash), variant: model.slice(hash + 1) }
    }
    return { model }
  }
  const base = `${model.providerID}/${model.model}`
  return model.variant === undefined || model.variant.length === 0
    ? { model: base }
    : { model: base, variant: model.variant }
}
