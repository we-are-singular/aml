import { agent, methods, ndJsonStream } from "@agentclientprotocol/sdk/unstable"
import { describe, expect, it } from "vitest"
import { z } from "zod"

import { AbstractAgentProvider } from "../src/components/agent/abstract-agent-provider.js"
import { openAcpSession } from "../src/components/agent/acp-agent-session.js"
import type { AgentExecutionContext } from "../src/components/agent/agent-execution-context.js"
import { agentObservabilityServices } from "../src/components/agent/agent-observability-services.js"
import type { AgentProviderSession } from "../src/components/agent/agent-provider-session.js"
import type { AgentRequest } from "../src/components/agent/agent-request.js"
import { Agent } from "../src/components/agent/agent.js"
import { Parallel } from "../src/components/parallel/parallel.js"
import { defineTool } from "../src/components/tool/define-tool.js"
import { Tool } from "../src/components/tool/tool.js"
import { AmlRuntime } from "../src/core/aml-runtime.js"
import { createJsonLogger } from "../src/observability/create-json-logger.js"
import { createLineLogger } from "../src/observability/create-line-logger.js"
import { createTraceNormalizer } from "../src/observability/create-trace-normalizer.js"
import type { AmlTraceEvent } from "../src/observability/trace-event.js"
import { DeterministicAgentProvider } from "../src/testing/deterministic-agent-provider.js"

describe("createTraceNormalizer()", () => {
  it("drops ACP wire noise, correlates OpenCode tool updates, and coalesces streamed chunks", () => {
    const normalizer = createTraceNormalizer()
    const runId = "run-opencode-1"
    const events: AmlTraceEvent[] = [
      {
        attributes: { model: "opencode/deepseek-v4.1-flash", provider: "opencode" },
        kind: "agent",
        name: "agent.session",
        parentSpanId: "span-1",
        runId,
        sequence: 1,
        spanId: "span-2",
        timestamp: 1_000,
        type: "span.start",
      },
      {
        attributes: { index: 1, kind: "initial" },
        kind: "agent",
        name: "agent.turn",
        parentSpanId: "span-2",
        runId,
        sequence: 2,
        spanId: "span-3",
        timestamp: 1_010,
        type: "span.start",
      },
      // ACP boilerplate updates that should be dropped
      {
        attributes: { sessionId: "s-1", sessionUpdate: "available_commands_update" },
        name: "acp.session.update",
        parentSpanId: "span-2",
        runId,
        sequence: 3,
        spanId: "span-3",
        timestamp: 1_015,
        type: "event",
      },
      {
        attributes: { sessionId: "s-1", sessionUpdate: "config_option_update" },
        name: "acp.session.update",
        parentSpanId: "span-2",
        runId,
        sequence: 4,
        spanId: "span-3",
        timestamp: 1_016,
        type: "event",
      },
      // Streamed thought chunks that should coalesce into one event
      {
        attributes: {
          sessionId: "s-1",
          sessionUpdate: "agent_thought_chunk",
          update: JSON.stringify({
            content: { text: "Checking ", type: "text" },
            sessionUpdate: "agent_thought_chunk",
          }),
        },
        name: "acp.session.update",
        parentSpanId: "span-2",
        runId,
        sequence: 5,
        spanId: "span-3",
        timestamp: 1_020,
        type: "event",
      },
      {
        attributes: {
          sessionId: "s-1",
          sessionUpdate: "agent_thought_chunk",
          update: JSON.stringify({
            content: { text: "README.md", type: "text" },
            sessionUpdate: "agent_thought_chunk",
          }),
        },
        name: "acp.session.update",
        parentSpanId: "span-2",
        runId,
        sequence: 6,
        spanId: "span-3",
        timestamp: 1_025,
        type: "event",
      },
      // OpenCode quirk: pending with empty rawInput and locations -> deferred
      {
        attributes: {
          sessionId: "s-1",
          sessionUpdate: "tool_call",
          toolName: "read",
          update: JSON.stringify({
            locations: [],
            rawInput: {},
            sessionUpdate: "tool_call",
            status: "pending",
            title: "read",
            toolCallId: "call-1",
          }),
        },
        name: "acp.session.update",
        parentSpanId: "span-2",
        runId,
        sequence: 7,
        spanId: "span-3",
        timestamp: 1_030,
        type: "event",
      },
      // Real in_progress update carries the target path -> emits acp.tool.start
      {
        attributes: {
          sessionId: "s-1",
          sessionUpdate: "tool_call_update",
          update: JSON.stringify({
            locations: [{ path: "README.md" }],
            rawInput: { path: "README.md" },
            sessionUpdate: "tool_call_update",
            status: "in_progress",
            title: "read",
            toolCallId: "call-1",
          }),
        },
        name: "acp.session.update",
        parentSpanId: "span-2",
        runId,
        sequence: 8,
        spanId: "span-3",
        timestamp: 1_040,
        type: "event",
      },
      // Terminal failed update -> correlates duration and marks level="error"
      {
        attributes: {
          sessionId: "s-1",
          sessionUpdate: "tool_call_update",
          update: JSON.stringify({
            rawOutput: { error: "permission denied" },
            sessionUpdate: "tool_call_update",
            status: "failed",
            title: "read",
            toolCallId: "call-1",
          }),
        },
        name: "acp.session.update",
        parentSpanId: "span-2",
        runId,
        sequence: 9,
        spanId: "span-3",
        timestamp: 1_085,
        type: "event",
      },
      {
        attributes: {
          sessionId: "s-1",
          stopReason: "end_turn",
          usage: JSON.stringify({
            cachedReadTokens: 10,
            inputTokens: 100,
            outputTokens: 20,
            totalTokens: 130,
          }),
        },
        name: "acp.session.prompt.completed",
        parentSpanId: "span-2",
        runId,
        sequence: 10,
        spanId: "span-3",
        timestamp: 1_100,
        type: "event",
      },
    ]

    const normalized = events.flatMap(event => normalizer.ingest(event))

    expect(normalized.map(item => item.event)).toEqual([
      "agent.session.start",
      "agent.turn.start",
      "agent.thought",
      "acp.tool.start",
      "acp.tool.end",
      "acp.prompt.completed",
    ])

    expect(normalized[2]).toMatchObject({
      content: "Checking README.md",
      event: "agent.thought",
      model: "opencode/deepseek-v4.1-flash",
      provider: "opencode",
    })
    expect(normalized[3]).toMatchObject({
      event: "acp.tool.start",
      level: "info",
      name: "read",
      target: "README.md",
      toolCallId: "call-1",
    })
    expect(normalized[4]).toMatchObject({
      durationMs: 55,
      error: "permission denied",
      event: "acp.tool.end",
      level: "error",
      name: "read",
      status: "error",
      target: "README.md",
      toolCallId: "call-1",
    })
    expect(normalized[5]).toMatchObject({
      event: "acp.prompt.completed",
      model: "opencode/deepseek-v4.1-flash",
      provider: "opencode",
      usage: {
        cachedReadTokens: 10,
        cachedWriteTokens: 0,
        inputTokens: 100,
        outputTokens: 20,
        thoughtTokens: 0,
        totalTokens: 130,
      },
    })
  })
})

describe("createJsonLogger() and createLineLogger()", () => {
  it("emits flat NDJSON records ready for Grafana/OpenObserve without leaking content by default", async () => {
    const lines: string[] = []
    const search = defineTool({
      description: "Search records",
      execute: ({ query }) => ({ matches: [query] }),
      input: z.object({ query: z.string() }),
      name: "search_records",
    })
    const provider = new DeterministicAgentProvider({
      name: "fixture",
      async respond(request, context) {
        const tool = request.tools.find(candidate => candidate.name === "search_records")
        if (tool?.kind === "javascript") {
          await tool.execute({ query: "SECRET_QUERY" }, { signal: context.signal, trace: context.trace })
        }
        return { text: "SECRET_OUTPUT" }
      },
    })

    function MinifiedWrapper() {
      return (
        <Agent model="fixture/model-1" provider={provider}>
          <Tool use={search} />
          SECRET_PROMPT
        </Agent>
      )
    }
    MinifiedWrapper.displayName = "ArticleWorkflow"

    const result = await new AmlRuntime().run(<MinifiedWrapper />, {
      trace: createJsonLogger({
        fields: { env: "test", runId: "should-not-overwrite", service: "worker" },
        write: line => lines.push(line),
      }),
    })

    expect(lines.length).toBeGreaterThanOrEqual(4)
    const serialized = lines.join("\n")
    expect(serialized).not.toContain("SECRET_PROMPT")
    expect(serialized).not.toContain("SECRET_OUTPUT")
    expect(serialized).not.toContain("SECRET_QUERY")

    const records = lines.map(line => JSON.parse(line) as Record<string, unknown>)
    // Component wrapper spans are excluded by default
    expect(records.some(record => record.kind === "component")).toBe(false)
    // Core fields are never overwritten by static fields
    expect(records.every(record => record.runId === result.runId)).toBe(true)
    expect(records.every(record => record.service === "worker" && record.env === "test")).toBe(true)
    expect(
      records.some(record => record.event === "tool.end" && record.name === "search_records" && record.status === "ok")
    ).toBe(true)
    expect(
      records.some(
        record => record.event === "evaluation.end" && record.level === "info" && typeof record.durationMs === "number"
      )
    ).toBe(true)
  })

  it("emits straight single-line logs with error levels and static fields in createLineLogger()", async () => {
    const lines: string[] = []
    const failing = new DeterministicAgentProvider({
      name: "broken",
      respond() {
        throw new Error("upstream 502\nmultiline detail")
      },
    })

    await expect(
      new AmlRuntime({
        trace: createLineLogger({
          captureContent: true,
          fields: { service: "worker" },
          write: line => lines.push(line),
        }),
      }).evaluate(<Agent provider={failing}>prompt</Agent>)
    ).rejects.toThrow("upstream 502")

    expect(lines.length).toBeGreaterThanOrEqual(3)
    for (const line of lines) {
      expect(line).not.toContain("\n")
      expect(line).toMatch(/^\d{4}-\d{2}-\d{2}T.* (INFO|ERROR) /u)
      expect(line).toContain("service=worker")
    }

    expect(
      lines.some(line => line.includes(" ERROR agent.end ") && line.includes("upstream 502 multiline detail"))
    ).toBe(true)
    expect(lines.some(line => line.includes(" ERROR evaluation.end "))).toBe(true)
  })

  it("includes normalized token usage on ACP JSON and line logs across concurrent runs", async () => {
    const jsonLines: string[] = []
    const textLines: string[] = []
    const provider = new MinimalUsageAcpProvider()
    const runtime = new AmlRuntime()

    runtime.on("trace", createJsonLogger({ write: line => jsonLines.push(line) }))
    runtime.on("trace", createLineLogger({ write: line => textLines.push(line) }))

    await runtime.run(
      <Parallel>
        <Agent model="fixture/a" provider={provider}>
          first
        </Agent>
        <Agent model="fixture/b" provider={provider}>
          second
        </Agent>
      </Parallel>
    )

    const parsed = jsonLines.map(line => JSON.parse(line) as Record<string, unknown>)
    const completed = parsed.filter(record => record.event === "acp.prompt.completed")
    expect(completed).toHaveLength(2)
    expect(completed.map(record => record.model).sort()).toEqual(["fixture/a", "fixture/b"])
    expect(completed[0]?.usage).toEqual({
      cachedReadTokens: 5,
      cachedWriteTokens: 0,
      inputTokens: 50,
      outputTokens: 10,
      thoughtTokens: 0,
      totalTokens: 65,
    })
    expect(
      textLines.filter(line => line.includes("acp.prompt.completed") && line.includes("in=50 out=10 total=65"))
    ).toHaveLength(2)
  })

  it("isolates throwing and rejecting logger writers through onTraceError", async () => {
    const errors: unknown[] = []
    let calls = 0

    await expect(
      new AmlRuntime({
        onTraceError: error => errors.push(error),
        trace: createJsonLogger({
          write() {
            calls += 1
            if (calls === 1) throw new Error("sync json write error")
            return Promise.reject(new Error("async json write error"))
          },
        }),
      }).evaluate("stable")
    ).resolves.toBe("stable")

    await new Promise(resolve => setImmediate(resolve))
    expect(errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ message: "sync json write error" }),
        expect.objectContaining({ message: "async json write error" }),
      ])
    )
  })

  it("validates logger options synchronously", () => {
    expect(() => createJsonLogger({ captureContent: "yes" as never })).toThrow("captureContent must be a boolean")
    expect(() => createJsonLogger({ fields: { bad: Number.NaN } })).toThrow("finite number")
    expect(() => createLineLogger({ write: 123 as never })).toThrow("write must be a function")
    expect(() => createTraceNormalizer({ includeComponents: 1 as never })).toThrow(
      "includeComponents must be a boolean"
    )
  })
})

class MinimalUsageAcpProvider extends AbstractAgentProvider<"minimal-acp"> {
  constructor() {
    super("minimal-acp")
  }

  protected async openSession(_request: AgentRequest, context: AgentExecutionContext): Promise<AgentProviderSession> {
    const clientToAgent = new TransformStream<Uint8Array, Uint8Array>()
    const agentToClient = new TransformStream<Uint8Array, Uint8Array>()
    let markExited: () => void = () => undefined
    const exited = new Promise<void>(resolve => {
      markExited = resolve
    })
    const app = agent({ name: "minimal-acp" })
      .onRequest(methods.agent.initialize, ({ params }) => ({ protocolVersion: params.protocolVersion }))
      .onRequest(methods.agent.session.new, () => ({ sessionId: "s-1" }))
      .onRequest(methods.agent.session.prompt, () => ({
        stopReason: "end_turn",
        usage: { cachedReadTokens: 5, inputTokens: 50, outputTokens: 10, totalTokens: 65 },
      }))
    const connection = app.connect(ndJsonStream(agentToClient.writable, clientToAgent.readable))

    return await openAcpSession({
      cwd: "/workspace",
      observability: agentObservabilityServices(context),
      process: {
        id: "minimal-process",
        async kill() {
          connection.close()
          markExited()
        },
        stderr: new ReadableStream({ start: controller => controller.close() }),
        stdin: clientToAgent.writable,
        stdout: agentToClient.readable,
        async wait() {
          await exited
          return { exitCode: 0 }
        },
      },
      signal: context.signal,
    })
  }
}
