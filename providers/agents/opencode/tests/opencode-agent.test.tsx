import { agent, methods, ndJsonStream, type SessionConfigOption } from "@agentclientprotocol/sdk/unstable"
import type { Config as OpenCodeSdkConfig } from "@opencode-ai/sdk/v2"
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
  it("keeps its documented configuration in exact parity with the bundled OpenCode SDK", () => {
    expectTypeOf<OpenCodeConfig>().toEqualTypeOf<OpenCodeSdkConfig>()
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
    const providerConfig = {
      custom: {
        models: {
          disabled: { interleaved: false },
          named: {
            interleaved: "reasoning_text",
            reasoning_options: [
              { type: "effort", values: ["low", "high"] },
              { type: "toggle" },
              { type: "budget_tokens", min: 1024, max: 8192 },
            ],
          },
          custom: { interleaved: { field: "custom_reasoning" } },
        },
        options: { chunkTimeout: false },
      },
    } satisfies NonNullable<OpenCodeConfig["provider"]>
    const provider = opencodeAgent({
      args: ["--print-logs"],
      command: "custom-opencode",
      config: { provider: providerConfig, share: "disabled" },
      env: { PROVIDER_TOKEN: "configured", XDG_DATA_HOME: "/staged/opencode-data" },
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
      args: ["acp", "--pure", "--cwd", "/sandbox/repository", "--print-logs"],
      command: "custom-opencode",
      options: {
        cwd: "repository",
        env: expect.objectContaining({
          OPENCODE_DB: expect.stringMatching(/^\/tmp\/aml-acp-[^/]+\/opencode\.db$/),
          PROVIDER_TOKEN: "configured",
          XDG_DATA_HOME: "/staged/opencode-data",
        }),
      },
    })

    const config = JSON.parse(spawned[0]?.options.env?.OPENCODE_CONFIG_CONTENT ?? "")
    expect(config).toMatchObject({
      agent: {
        aml: {
          mode: "primary",
          permission: {},
          tools: {},
        },
      },
      default_agent: "aml",
      model: "anthropic/claude-sonnet-4-6",
      provider: providerConfig,
      share: "disabled",
    })
    expect(config.agent.aml).not.toHaveProperty("prompt")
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
          agentProvider: opencodeAgent({ config: { skills: { paths: ["/configured/skills"] } } }),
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
        skills: {
          paths: ["/configured/skills", expect.stringMatching(/^\/tmp\/aml-agent-[^/]+\/\.agents\/skills\/review$/u)],
        },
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

  it("names generated OpenCode MCP tools in structured turns", async () => {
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
            mcp: { native: { type: "remote", url: "https://example.test/native-mcp" } },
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

  it("merges caller-disabled native tools before portable permission denials", async () => {
    let config: Record<string, unknown> | undefined
    const sandboxProvider = new DeterministicSandboxProvider({
      exec: command => ({ exitCode: 0, stderr: "", stdout: command === "pwd" ? "/sandbox/repository\n" : "" }),
      spawn(_command, _args, _request, options) {
        config = JSON.parse(options.env?.OPENCODE_CONFIG_CONTENT ?? "")
        return completedProcess()
      },
    })
    const provider = opencodeAgent({
      config: {
        agent: { aml: { tools: { edit: true, question: false, write: true } } },
        permission: { bash: "allow", question: "deny" },
        tools: { question: true, task: false },
      },
    })

    await expect(
      new AmlRuntime({ agentProvider: provider }).evaluate(
        <Sandbox provider={sandboxProvider}>
          <Agent permissions={{ filesystem: "read-only", network: false, shell: false }}>Prompt</Agent>
        </Sandbox>
      )
    ).rejects.toThrow()

    if (config === undefined) throw new Error("OpenCode configuration was not captured")
    expect(config).toMatchObject({
      agent: {
        aml: {
          permission: {
            bash: "deny",
            edit: "deny",
            webfetch: "deny",
            websearch: "deny",
            write: "deny",
            question: "deny",
          },
          tools: {},
        },
      },
      permission: {
        bash: "deny",
        edit: "deny",
        question: "deny",
        task: "deny",
        webfetch: "deny",
        websearch: "deny",
      },
    })
    expect(config).not.toHaveProperty("agent.aml.permission.task")
    expect(config).not.toHaveProperty("instructions")
    expect((config.agent as { aml: unknown }).aml).not.toHaveProperty("prompt")
  })

  it("preserves native global and aml profile rules with portable denials ordered last", async () => {
    let config: OpenCodeSdkConfig | undefined
    const sandboxProvider = new DeterministicSandboxProvider({
      exec: command => ({ exitCode: 0, stderr: "", stdout: command === "pwd" ? "/sandbox/repository\n" : "" }),
      spawn(_command, _args, _request, options) {
        config = JSON.parse(options.env?.OPENCODE_CONFIG_CONTENT ?? "")
        return completedProcess()
      },
    })
    const provider = opencodeAgent({
      config: {
        agent: {
          aml: {
            permission: { bash: "allow", "*": "allow", external_directory: { "/private/*": "deny" } },
            steps: 7,
            tools: { "*": true, write: true },
          },
          helper: { mode: "subagent", permission: { read: "ask" } },
        },
        permission: { edit: "allow", "*": "allow", external_directory: { "*": "deny", "/skills/review/*": "allow" } },
        tools: { "*": true, task: false },
      },
    })

    await expect(
      new AmlRuntime({ agentProvider: provider }).evaluate(
        <Sandbox provider={sandboxProvider}>
          <Agent permissions={{ filesystem: "read-only", network: false, shell: false }}>Prompt</Agent>
        </Sandbox>
      )
    ).rejects.toThrow()

    expect(config?.tools).toEqual({})
    expect(config?.agent?.helper).toEqual({ mode: "subagent", permission: { read: "ask" } })
    expect(config?.permission).toEqual({
      "*": "allow",
      task: "deny",
      external_directory: { "*": "deny", "/skills/review/*": "allow" },
      edit: "deny",
      bash: "deny",
      webfetch: "deny",
      websearch: "deny",
    })
    expect(config?.agent?.aml).toMatchObject({
      steps: 7,
      tools: {},
      permission: {
        "*": "allow",
        external_directory: { "/private/*": "deny" },
        edit: "deny",
        write: "deny",
        bash: "deny",
        webfetch: "deny",
        websearch: "deny",
      },
    })
    expect(Object.keys(config?.agent?.aml?.permission ?? {}).slice(-5)).toEqual([
      "edit",
      "write",
      "bash",
      "webfetch",
      "websearch",
    ])
    expect(Object.keys(config?.permission ?? {}).slice(-4)).toEqual(["edit", "bash", "webfetch", "websearch"])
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
    readonly advertisedModels?: readonly string[]
    readonly applyModel?: boolean
    readonly currentModel?: string
    readonly onMcpServers?: (servers: readonly { readonly name: string }[]) => void
    readonly onModel?: (value: string) => void
  } = {}
): Readonly<SandboxProcess> {
  const clientToAgent = new TransformStream<Uint8Array, Uint8Array>()
  const agentToClient = new TransformStream<Uint8Array, Uint8Array>()
  let currentModel = options.currentModel
  const configOptions = (): SessionConfigOption[] =>
    options.advertisedModels === undefined
      ? []
      : [
          {
            currentValue: currentModel ?? options.advertisedModels[0] ?? "opencode/big-pickle",
            id: "model",
            name: "Model",
            options: options.advertisedModels.map(model => ({ name: model, value: model })),
            type: "select",
          },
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
      if (params.configId === "model" && typeof params.value === "string") {
        if (options.applyModel !== false) currentModel = params.value
        options.onModel?.(params.value)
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
