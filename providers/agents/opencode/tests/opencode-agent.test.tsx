import { agent, methods, ndJsonStream, type SessionConfigOption } from "@agentclientprotocol/sdk/unstable"
import type { Info as OpenCodeSchemaConfig } from "@opencode/schema/config"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

import {
  Agent,
  AmlRuntime,
  defineMcpServer,
  defineTool,
  evaluate,
  FollowUp,
  Mcp,
  Sandbox,
  Skill,
  Tool,
  type SandboxProcess,
} from "@aml-jsx/sdk"
import { DeterministicSandboxProvider } from "@aml-jsx/sdk/testing"
import { describe, expect, expectTypeOf, it } from "vitest"
import { z } from "zod"

import { opencodeAgent, type OpenCodeConfig } from "../src/index.js"

describe("opencodeAgent()", () => {
  it("keeps its documented configuration in exact parity with the bundled OpenCode v2 schema", () => {
    expectTypeOf<OpenCodeConfig>().toEqualTypeOf<typeof OpenCodeSchemaConfig.Encoded>()
  })

  it("launches the native ACP Agent through the Sandbox process boundary", async () => {
    const spawned: Array<{
      readonly args: readonly string[]
      readonly command: string
      readonly options: Readonly<{ cwd?: string; env?: Readonly<Record<string, string>> }>
    }> = []
    const sandboxProvider = new DeterministicSandboxProvider({
      exec: command => ({ exitCode: 0, stderr: "", stdout: command === "pwd" ? "/sandbox/repository\n" : "" }),
      spawn(command, args, _request, options) {
        spawned.push({ args, command, options })
        return completedProcess()
      },
    })
    const providersConfig = {
      custom: {
        models: {
          disabled: { capabilities: { reasoning: { supported: false } } },
          named: {
            capabilities: {
              reasoning: {
                supported: true,
                toggle: true,
                effort: ["low", "high"],
                budget: { min: 1024, max: 8192 },
              },
            },
            compatibility: { reasoningField: "reasoning_text" },
          },
          custom: { compatibility: { reasoningField: "custom_reasoning" } },
        },
        settings: { chunkTimeout: false },
      },
    } satisfies NonNullable<OpenCodeConfig["providers"]>
    const provider = opencodeAgent({
      args: ["--print-logs"],
      command: "custom-opencode",
      config: {
        agents: { aml: { system: "Should not override native prompt" } },
        providers: providersConfig,
        share: "disabled",
      },
      env: {
        PROVIDER_TOKEN: "configured",
        XDG_CACHE_HOME: "/staged/opencode-cache",
        XDG_DATA_HOME: "/staged/opencode-data",
      },
      model: "opencode-go/minimax-m3",
    })

    await expect(
      new AmlRuntime({ agentProvider: provider }).evaluate(
        <Sandbox access="read-write" cwd="repository" provider={sandboxProvider}>
          <Agent model="anthropic/claude-sonnet-4-6" system="Follow the system.">
            Initial
          </Agent>
        </Sandbox>
      )
    ).rejects.toThrow()
    expect(spawned).toHaveLength(1)
    expect(spawned[0]).toMatchObject({
      args: ["acp", "--print-logs"],
      command: "custom-opencode",
      options: {
        cwd: "repository",
        env: expect.objectContaining({
          OPENCODE_DB: expect.stringMatching(/^\/tmp\/aml-acp-[^/]+\/opencode\.db$/),
          PROVIDER_TOKEN: "configured",
          XDG_CACHE_HOME: "/staged/opencode-cache",
          XDG_CONFIG_HOME: expect.stringMatching(/^\/tmp\/aml-acp-[^/]+\/config$/),
          XDG_DATA_HOME: "/staged/opencode-data",
          XDG_STATE_HOME: expect.stringMatching(/^\/tmp\/aml-acp-[^/]+\/state$/),
        }),
      },
    })

    const config = JSON.parse(spawned[0]?.options.env?.OPENCODE_CONFIG_CONTENT ?? "")
    expect(config).toMatchObject({
      agents: {
        aml: {
          mode: "primary",
          permissions: [],
        },
      },
      default_agent: "aml",
      model: "anthropic/claude-sonnet-4-6",
      permissions: [],
      providers: providersConfig,
      share: "disabled",
    })
    expect(config.agents.aml).not.toHaveProperty("system")
    expect(config.agents.title).toEqual({ disabled: true })
  })

  it("applies headless OpenCode defaults while merging nested settings and explicit overrides", async () => {
    const configs: OpenCodeConfig[] = []
    const sandboxProvider = new DeterministicSandboxProvider({
      exec: command => ({ exitCode: 0, stderr: "", stdout: command === "pwd" ? "/sandbox/repository\n" : "" }),
      spawn(_command, _args, _request, options) {
        configs.push(JSON.parse(options.env?.OPENCODE_CONFIG_CONTENT ?? ""))
        return completedProcess()
      },
    })
    const cases: readonly (OpenCodeConfig | undefined)[] = [
      undefined,
      {
        agents: { title: { model: "fixture/title" } },
        compaction: { auto: false },
      },
      {
        agents: { title: { disabled: false } },
        automations: true,
        compaction: { background: true },
        share: "manual",
        snapshots: true,
        update: "notify",
        warming: true,
      },
    ]

    for (const config of cases) {
      await expect(
        new AmlRuntime({ agentProvider: opencodeAgent(config === undefined ? {} : { config }) }).evaluate(
          <Sandbox provider={sandboxProvider}>
            <Agent>Initial</Agent>
          </Sandbox>
        )
      ).rejects.toThrow()
    }

    expect(configs[0]).toMatchObject({
      agents: { title: { disabled: true } },
      automations: false,
      compaction: { background: false },
      share: "disabled",
      snapshots: false,
      update: "disable",
      warming: false,
    })
    expect(configs[1]).toMatchObject({
      agents: { title: { disabled: true, model: "fixture/title" } },
      automations: false,
      compaction: { auto: false, background: false },
      share: "disabled",
      snapshots: false,
      update: "disable",
      warming: false,
    })
    expect(configs[2]).toMatchObject({
      agents: { title: { disabled: false } },
      automations: true,
      compaction: { background: true },
      share: "manual",
      snapshots: true,
      update: "notify",
      warming: true,
    })
  })

  it("isolates XDG_CACHE_HOME and XDG_DATA_HOME by default when unset by the caller", async () => {
    let env: Readonly<Record<string, string>> | undefined
    const sandboxProvider = new DeterministicSandboxProvider({
      exec: command => ({ exitCode: 0, stderr: "", stdout: command === "pwd" ? "/sandbox/repository\n" : "" }),
      spawn(_command, _args, _request, options) {
        env = options.env
        return completedProcess()
      },
    })

    await expect(
      new AmlRuntime({ agentProvider: opencodeAgent() }).evaluate(
        <Sandbox access="read-write" provider={sandboxProvider}>
          <Agent>Initial</Agent>
        </Sandbox>
      )
    ).rejects.toThrow()

    expect(env).toMatchObject({
      XDG_CACHE_HOME: expect.stringMatching(/^\/tmp\/aml-acp-[^/]+\/cache$/),
      XDG_DATA_HOME: expect.stringMatching(/^\/tmp\/aml-acp-[^/]+\/data$/),
    })
  })

  it("prepends non-empty System content to the first ACP turn in literal tags", async () => {
    const prompts: string[] = []
    const sandboxProvider = new DeterministicSandboxProvider({
      exec: command => ({ exitCode: 0, stderr: "", stdout: command === "pwd" ? "/sandbox/repository\n" : "" }),
      spawn() {
        return acpFixtureProcess(prompt => prompts.push(prompt))
      },
    })

    await expect(
      new AmlRuntime({ agentProvider: opencodeAgent() }).evaluate(
        <Sandbox provider={sandboxProvider}>
          <Agent system="Follow the system.">
            Initial
            <FollowUp>Second</FollowUp>
          </Agent>
        </Sandbox>
      )
    ).resolves.toBe("")

    expect(prompts).toEqual(["<SYSTEM>\nFollow the system.\n</SYSTEM>\n\nInitial", "Second"])
  })

  it("adds canonical staged package paths to native Skill discovery", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "aml-opencode-skill-"))
    let config: Record<string, unknown> | undefined
    const sandboxProvider = new DeterministicSandboxProvider({
      exec: command => ({ exitCode: 0, stderr: "", stdout: command === "pwd" ? "/sandbox/repository\n" : "" }),
      spawn(_command, _args, _request, options) {
        config = JSON.parse(options.env?.OPENCODE_CONFIG_CONTENT ?? "")
        return completedProcess()
      },
    })

    try {
      await mkdir(path.join(directory, "review"))
      await writeFile(
        path.join(directory, "review", "SKILL.md"),
        "---\nname: review\ndescription: Review code.\n---\n\n# Review\n"
      )

      await expect(
        new AmlRuntime({
          agentProvider: opencodeAgent({ config: { skills: ["/configured/skills"] } }),
          cwd: directory,
        }).evaluate(
          <Sandbox access="read-write" provider={sandboxProvider}>
            <Agent>
              <Skill src="./review" />
            </Agent>
          </Sandbox>
        )
      ).rejects.toThrow()

      expect(config).toMatchObject({
        skills: ["/configured/skills", expect.stringMatching(/^\/tmp\/aml-agent-[^/]+\/\.agents\/skills\/review$/u)],
      })
      expect(JSON.stringify(config)).not.toContain("Available skill")
    } finally {
      await rm(directory, { force: true, recursive: true })
    }
  })

  it("does not add a first-turn prelude when System content is empty", async () => {
    const prompts: string[] = []
    const sandboxProvider = new DeterministicSandboxProvider({
      exec: command => ({ exitCode: 0, stderr: "", stdout: command === "pwd" ? "/sandbox/repository\n" : "" }),
      spawn() {
        return acpFixtureProcess(prompt => prompts.push(prompt))
      },
    })

    await new AmlRuntime({ agentProvider: opencodeAgent() }).evaluate(
      <Sandbox provider={sandboxProvider}>
        <Agent>Initial</Agent>
      </Sandbox>
    )

    expect(prompts).toEqual(["Initial"])
  })

  it("selects the configured model through the ACP session", async () => {
    const configuredModels: string[] = []
    const fallbackModel = "opencode/big-pickle"
    const model = "opencode/deepseek-v4-flash"
    const sandboxProvider = new DeterministicSandboxProvider({
      exec: command => ({ exitCode: 0, stderr: "", stdout: command === "pwd" ? "/sandbox/repository\n" : "" }),
      spawn() {
        return acpFixtureProcess(() => {}, {
          advertisedModels: [fallbackModel, model],
          currentModel: fallbackModel,
          onModel: configuredModel => configuredModels.push(configuredModel),
        })
      },
    })

    await new AmlRuntime({ agentProvider: opencodeAgent({ model }) }).evaluate(
      <Sandbox provider={sandboxProvider}>
        <Agent>Initial</Agent>
      </Sandbox>
    )

    expect(configuredModels).toEqual([model])
  })

  it("splits structured and shorthand #variant model selections into ACP model and effort options", async () => {
    const fallbackModel = "opencode/big-pickle"
    const targetModel = "opencode/deepseek-v4-flash"

    for (const model of [
      { providerID: "opencode", model: "deepseek-v4-flash", variant: "high" },
      "opencode/deepseek-v4-flash#high",
    ] as const) {
      const configured: Array<{ readonly id: string; readonly value: string }> = []
      const sandboxProvider = new DeterministicSandboxProvider({
        exec: command => ({ exitCode: 0, stderr: "", stdout: command === "pwd" ? "/sandbox/repository\n" : "" }),
        spawn() {
          return acpFixtureProcess(() => {}, {
            advertisedEfforts: ["default", "low", "high"],
            advertisedModels: [fallbackModel, targetModel],
            currentEffort: "default",
            currentModel: fallbackModel,
            onConfig: entry => configured.push(entry),
          })
        },
      })

      await new AmlRuntime({
        agentProvider: opencodeAgent({ config: { model } }),
      }).evaluate(
        <Sandbox provider={sandboxProvider}>
          <Agent>Initial</Agent>
        </Sandbox>
      )

      expect(configured).toEqual([
        { id: "model", value: targetModel },
        { id: "effort", value: "high" },
      ])
    }
  })

  it("rejects a configured model that the ACP Agent does not advertise", async () => {
    const prompts: string[] = []
    const model = "opencode-go/deepseek-flash"
    const advertisedModels = ["opencode-go/deepseek-v4.1-flash", "opencode-go/glm-5.3-flash"]
    const sandboxProvider = new DeterministicSandboxProvider({
      exec: command => ({ exitCode: 0, stderr: "", stdout: command === "pwd" ? "/sandbox/repository\n" : "" }),
      spawn() {
        return acpFixtureProcess(prompt => prompts.push(prompt), {
          advertisedModels,
          currentModel: "opencode-go/deepseek-v4.1-flash",
        })
      },
    })

    await expect(
      new AmlRuntime({ agentProvider: opencodeAgent({ model }) }).evaluate(
        <Sandbox provider={sandboxProvider}>
          <Agent>Initial</Agent>
        </Sandbox>
      )
    ).rejects.toMatchObject({
      cause: {
        message:
          `ACP session configuration "model" does not advertise value "${model}"; ` +
          `advertised values: "${advertisedModels.join('", "')}"`,
      },
    })
    expect(prompts).toEqual([])
  })

  it("rejects an ACP Agent that does not apply the configured model", async () => {
    const prompts: string[] = []
    const fallbackModel = "opencode/big-pickle"
    const model = "opencode/deepseek-v4-flash"
    const sandboxProvider = new DeterministicSandboxProvider({
      exec: command => ({ exitCode: 0, stderr: "", stdout: command === "pwd" ? "/sandbox/repository\n" : "" }),
      spawn() {
        return acpFixtureProcess(prompt => prompts.push(prompt), {
          advertisedModels: [fallbackModel, model],
          applyModel: false,
          currentModel: fallbackModel,
        })
      },
    })

    await expect(
      new AmlRuntime({ agentProvider: opencodeAgent({ model }) }).evaluate(
        <Sandbox provider={sandboxProvider}>
          <Agent>Initial</Agent>
        </Sandbox>
      )
    ).rejects.toMatchObject({
      cause: { message: `ACP session configuration "model" did not apply value "${model}"` },
    })
    expect(prompts).toEqual([])
  })

  it("names generated OpenCode MCP tools in structured turns and reserves configured server names", async () => {
    let mcpServerNames: readonly string[] = []
    const prompts: string[] = []
    const sandboxProvider = new DeterministicSandboxProvider({
      exec: command => ({ exitCode: 0, stderr: "", stdout: command === "pwd" ? "/sandbox/repository\n" : "" }),
      spawn(command) {
        if (command === "node") return relayFixtureProcess()
        return acpFixtureProcess(prompt => prompts.push(prompt), {
          onMcpServers(servers) {
            mcpServerNames = servers.map(server => server.name)
          },
        })
      },
    })
    const projectServer = defineMcpServer({
      name: "project",
      transport: { type: "streamable-http", url: "https://example.test/mcp" },
    })
    const Result = z.object({ proof: z.string() })
    const readEvidence = defineTool({
      description: "Read evidence",
      execute: async () => "evidence",
      input: z.object({}),
      name: "read_evidence",
    })

    async function StructuredResult() {
      return JSON.stringify(
        await evaluate(
          <Agent system="Follow the system.">
            <Mcp use={projectServer} />
            <Tool use={readEvidence} />
            Submit proof.
          </Agent>,
          Result
        )
      )
    }

    await expect(
      new AmlRuntime({
        toolPrefix: "review",
        agentProvider: opencodeAgent({
          config: {
            mcp: {
              servers: { native: { type: "remote", url: "https://example.test/native-mcp" } },
            },
          },
        }),
      }).evaluate(
        <Sandbox provider={sandboxProvider}>
          <StructuredResult />
        </Sandbox>
      )
    ).rejects.toThrow('Agent "opencode"')

    expect(prompts).toHaveLength(2)
    expect(mcpServerNames).toHaveLength(2)
    expect(mcpServerNames).toEqual(["project", "review"])
    const bridgeName = "review"
    expect(prompts[0]).toMatch(
      new RegExp(
        `^<SYSTEM>\\nFollow the system\\.\\n<\\/SYSTEM>\\n\\nAML JavaScript Tools use these OpenCode MCP tool names:\\n- read_evidence: ${bridgeName}_read_evidence\\n\\nSubmit proof\\.\\n\\nCall the OpenCode MCP tool "${bridgeName}_aml_submit_result"`,
        "u"
      )
    )
    expect(prompts[1]).toMatch(
      new RegExp(
        `^The previous turn ended without submitting a valid structured result\\.\\n\\nCall the OpenCode MCP tool "${bridgeName}_aml_submit_result"`,
        "u"
      )
    )
    expect(prompts[1]).toContain('"proof"')
  })

  it("preserves native global and aml profile rules with portable denials ordered last", async () => {
    let config: OpenCodeConfig | undefined
    const sandboxProvider = new DeterministicSandboxProvider({
      exec: command => ({ exitCode: 0, stderr: "", stdout: command === "pwd" ? "/sandbox/repository\n" : "" }),
      spawn(_command, _args, _request, options) {
        config = JSON.parse(options.env?.OPENCODE_CONFIG_CONTENT ?? "")
        return completedProcess()
      },
    })
    const provider = opencodeAgent({
      config: {
        agents: {
          aml: {
            permissions: [
              { action: "shell", resource: "*", effect: "allow" },
              { action: "*", resource: "*", effect: "allow" },
              { action: "external_directory", resource: "/private/*", effect: "deny" },
            ],
            steps: 7,
          },
          helper: {
            mode: "subagent",
            permissions: [{ action: "read", resource: "*", effect: "ask" }],
          },
        },
        permissions: [
          { action: "edit", resource: "*", effect: "allow" },
          { action: "*", resource: "*", effect: "allow" },
          { action: "subagent", resource: "*", effect: "deny" },
          { action: "external_directory", resource: "*", effect: "deny" },
          { action: "external_directory", resource: "/skills/review/*", effect: "allow" },
        ],
      },
    })

    await expect(
      new AmlRuntime({ agentProvider: provider }).evaluate(
        <Sandbox provider={sandboxProvider}>
          <Agent permissions={{ filesystem: "read-only", network: false, shell: false }}>Prompt</Agent>
        </Sandbox>
      )
    ).rejects.toThrow()

    expect(config?.agents?.helper).toEqual({
      mode: "subagent",
      permissions: [{ action: "read", resource: "*", effect: "ask" }],
    })
    const portableDenials = [
      { action: "edit", resource: "*", effect: "deny" },
      { action: "shell", resource: "*", effect: "deny" },
      { action: "webfetch", resource: "*", effect: "deny" },
      { action: "websearch", resource: "*", effect: "deny" },
    ]
    expect(config?.permissions).toEqual([
      { action: "edit", resource: "*", effect: "allow" },
      { action: "*", resource: "*", effect: "allow" },
      { action: "subagent", resource: "*", effect: "deny" },
      { action: "external_directory", resource: "*", effect: "deny" },
      { action: "external_directory", resource: "/skills/review/*", effect: "allow" },
      ...portableDenials,
    ])
    expect(config?.agents?.aml).toMatchObject({
      mode: "primary",
      steps: 7,
      permissions: [
        { action: "shell", resource: "*", effect: "allow" },
        { action: "*", resource: "*", effect: "allow" },
        { action: "external_directory", resource: "/private/*", effect: "deny" },
        ...portableDenials,
      ],
    })
  })

  it("validates process configuration without external work", () => {
    expect(() => opencodeAgent({ command: " opencode " })).toThrow(
      "OpenCode command must be a non-empty normalized string"
    )
  })
})

function completedProcess(): Readonly<SandboxProcess> {
  return Object.freeze({
    id: "opencode-acp-process",
    async kill() {},
    stdin: new WritableStream(),
    stderr: emptyStream(),
    stdout: emptyStream(),
    async wait() {
      return { exitCode: 0 }
    },
  })
}

function acpFixtureProcess(
  onPrompt: (prompt: string) => void,
  options: {
    readonly advertisedEfforts?: readonly string[]
    readonly advertisedModels?: readonly string[]
    readonly applyModel?: boolean
    readonly currentEffort?: string
    readonly currentModel?: string
    readonly onConfig?: (entry: { readonly id: string; readonly value: string }) => void
    readonly onMcpServers?: (servers: readonly { readonly name: string }[]) => void
    readonly onModel?: (value: string) => void
  } = {}
): Readonly<SandboxProcess> {
  const clientToAgent = new TransformStream<Uint8Array, Uint8Array>()
  const agentToClient = new TransformStream<Uint8Array, Uint8Array>()
  let currentModel = options.currentModel
  let currentEffort = options.currentEffort
  const configOptions = (): SessionConfigOption[] => [
    ...(options.advertisedModels === undefined
      ? []
      : [
          {
            currentValue: currentModel ?? options.advertisedModels[0] ?? "opencode/big-pickle",
            id: "model",
            name: "Model",
            options: options.advertisedModels.map(model => ({ name: model, value: model })),
            type: "select" as const,
          },
        ]),
    ...(options.advertisedEfforts === undefined
      ? []
      : [
          {
            category: "thought_level",
            currentValue: currentEffort ?? options.advertisedEfforts[0] ?? "default",
            id: "effort",
            name: "Effort",
            options: options.advertisedEfforts.map(effort => ({ name: effort, value: effort })),
            type: "select" as const,
          },
        ]),
  ]
  const app = agent({ name: "opencode-test" })
    .onRequest(methods.agent.initialize, ({ params }) => ({
      agentCapabilities: { mcpCapabilities: { http: true } },
      protocolVersion: params.protocolVersion,
    }))
    .onRequest(methods.agent.session.new, ({ params }) => {
      options.onMcpServers?.(params.mcpServers)
      return {
        configOptions: configOptions(),
        sessionId: "opencode-test-session",
      }
    })
    .onRequest(methods.agent.session.setConfigOption, ({ params }) => {
      if (typeof params.value === "string") {
        if (params.configId === "model") {
          if (options.applyModel !== false) currentModel = params.value
          options.onModel?.(params.value)
        } else if (params.configId === "effort") {
          currentEffort = params.value
        }
        options.onConfig?.({ id: params.configId, value: params.value })
      }
      return { configOptions: configOptions() }
    })
    .onRequest(methods.agent.session.prompt, ({ params }) => {
      onPrompt(params.prompt.flatMap(block => (block.type === "text" ? [block.text] : [])).join(""))
      return { stopReason: "end_turn" }
    })
  const connection = app.connect(ndJsonStream(agentToClient.writable, clientToAgent.readable))

  return Object.freeze({
    id: "opencode-acp-fixture",
    async kill() {
      connection.close()
    },
    stdin: clientToAgent.writable,
    stderr: emptyStream(),
    stdout: agentToClient.readable,
    async wait() {
      await connection.closed
      return { exitCode: 0 }
    },
  })
}

function relayFixtureProcess(): Readonly<SandboxProcess> {
  let resolveExited: () => void = () => {}
  const exited = new Promise<void>(resolve => {
    resolveExited = resolve
  })
  let closed = false
  let stdoutController: ReadableStreamDefaultController<Uint8Array> | undefined
  const stdout = new ReadableStream<Uint8Array>({
    start(controller) {
      stdoutController = controller
      controller.enqueue(new TextEncoder().encode('{"kind":"ready","port":4567}\n'))
    },
  })

  return Object.freeze({
    id: "opencode-mcp-relay-fixture",
    async kill() {
      if (closed) return
      closed = true
      stdoutController?.close()
      resolveExited()
    },
    stdin: new WritableStream(),
    stderr: emptyStream(),
    stdout,
    async wait() {
      await exited
      return { exitCode: 0 }
    },
  })
}

function emptyStream(): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.close()
    },
  })
}
