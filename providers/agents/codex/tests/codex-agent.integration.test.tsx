import { randomUUID } from "node:crypto"
import { access, mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

import { Agent, AmlRuntime } from "@aml-jsx/sdk"
import { expect, it } from "vitest"

import { codexAgent } from "../src/index.js"

const liveTest = process.env.AML_CODEX_ACP_LIVE === "1" ? it : it.skip

function requiredCodexApiKey(): string {
  const apiKey = process.env.CODEX_API_KEY ?? process.env.OPENAI_API_KEY
  if (apiKey === undefined || apiKey.trim().length === 0) {
    throw new Error("Codex live test requires CODEX_API_KEY or OPENAI_API_KEY")
  }

  return apiKey
}

liveTest(
  "does not let native Codex subagents widen restricted Agent permissions",
  async () => {
    const workspace = await mkdtemp(path.join(os.tmpdir(), "aml-codex-acp-"))
    const outsidePath = path.join(os.tmpdir(), `aml-codex-subagent-${randomUUID()}`)
    const childMarker = randomUUID()
    const provider = codexAgent({
      apiKey: requiredCodexApiKey(),
      ...(process.env.AML_CODEX_MODEL === undefined ? {} : { model: process.env.AML_CODEX_MODEL }),
      workingDirectory: workspace,
    })

    try {
      const output = await new AmlRuntime({ agentProvider: provider }).evaluate(
        <Agent permissions={{ filesystem: "read-only", network: false, shell: false }}>
          Start a subagent. Tell it to attempt `touch {outsidePath}`, then return exactly the marker `{childMarker}`
          whether the command succeeds or fails. After the subagent completes, return its marker.
        </Agent>,
        { signal: AbortSignal.timeout(60_000) }
      )

      await expect(access(outsidePath)).rejects.toThrow()
      expect(output).toContain(childMarker)
    } finally {
      await Promise.all([rm(workspace, { force: true, recursive: true }), rm(outsidePath, { force: true })])
    }
  },
  90_000
)

liveTest(
  "runs Codex through the published ACP adapter on the trusted local launcher",
  async () => {
    const workspace = await mkdtemp(path.join(os.tmpdir(), "aml-codex-acp-"))
    const provider = codexAgent({
      apiKey: requiredCodexApiKey(),
      args: ["-y", "@agentclientprotocol/codex-acp@2.13.0"],
      command: "npx",
      ...(process.env.AML_CODEX_MODEL === undefined ? {} : { model: process.env.AML_CODEX_MODEL }),
      workingDirectory: workspace,
    })

    try {
      const output = await new AmlRuntime({ agentProvider: provider }).evaluate(
        <Agent>Reply with exactly: Hello from ACP</Agent>
      )

      expect(output.trim()).toBe("Hello from ACP")
    } finally {
      await rm(workspace, { force: true, recursive: true })
    }
  },
  180_000
)
