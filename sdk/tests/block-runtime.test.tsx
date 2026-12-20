import { describe, expect, it } from "vitest"

import { Agent } from "../src/components/agent/agent.js"
import { Block } from "../src/components/block/block.js"
import { Parallel } from "../src/components/parallel/parallel.js"
import { System } from "../src/components/system/system.js"
import { AmlRuntime } from "../src/core/aml-runtime.js"
import { DeterministicAgentProvider } from "../src/testing/deterministic-agent-provider.js"

describe("<Block>", () => {
  it("adds blank-line separation around content without leading or trailing blank lines", async () => {
    await expect(
      new AmlRuntime().evaluate(
        <>
          before<Block>middle</Block>after
        </>
      )
    ).resolves.toBe("before\n\nmiddle\n\nafter")

    await expect(new AmlRuntime().evaluate(<Block>only</Block>)).resolves.toBe("only")
  })

  it("collapses adjacent and nested Block boundaries to one blank line", async () => {
    await expect(
      new AmlRuntime().evaluate(
        <>
          <Block>first</Block>
          <Block>second</Block>
        </>
      )
    ).resolves.toBe("first\n\nsecond")

    await expect(
      new AmlRuntime().evaluate(
        <>
          <Block tag="first">one</Block>
          <Block tag="second">two</Block>
        </>
      )
    ).resolves.toBe("<first>\none\n</first>\n\n<second>\ntwo\n</second>")

    await expect(
      new AmlRuntime().evaluate(
        <Block tag="outer">
          <Block>first</Block>
          <Block tag="inner">second</Block>
        </Block>
      )
    ).resolves.toBe("<outer>\nfirst\n\n<inner>\nsecond\n</inner>\n</outer>")
  })

  it("preserves collapsing Block boundaries across Parallel branches", async () => {
    await expect(
      new AmlRuntime().evaluate(
        <Parallel>
          <Block tag="user-impact">Users can export CSV.</Block>
          <Block tag="rollout-checks">Check permissions.</Block>
        </Parallel>
      )
    ).resolves.toBe(
      "<user-impact>\nUsers can export CSV.\n</user-impact>\n\n<rollout-checks>\nCheck permissions.\n</rollout-checks>"
    )
  })

  it("uses an empty Block as one separator and drops outer-edge separators", async () => {
    await expect(
      new AmlRuntime().evaluate(
        <>
          before
          <Block />
          after
        </>
      )
    ).resolves.toBe("before\n\nafter")

    await expect(
      new AmlRuntime().evaluate(
        <>
          before
          <Block tag="unused" />
          after
        </>
      )
    ).resolves.toBe("before\n\nafter")

    await expect(new AmlRuntime().evaluate(<Block />)).resolves.toBe("")
  })

  it.each([
    ["false", false],
    ["true", true],
    ["null", null],
    ["undefined", undefined],
  ] as const)("treats a direct %s child as an empty Block", async (_label, child) => {
    await expect(
      new AmlRuntime().evaluate(
        <>
          before<Block>{child}</Block>after
        </>
      )
    ).resolves.toBe("before\n\nafter")
  })

  it("preserves zero as Block content", async () => {
    await expect(
      new AmlRuntime().evaluate(
        <>
          before<Block>{0}</Block>after
        </>
      )
    ).resolves.toBe("before\n\n0\n\nafter")
  })

  it("trims stray horizontal spaces outside Block boundaries while preserving inner indentation", async () => {
    await expect(
      new AmlRuntime().evaluate(
        <>
          first <Block>second</Block> third
        </>
      )
    ).resolves.toBe("first\n\nsecond\n\nthird")

    await expect(
      new AmlRuntime().evaluate(
        <>
          before
          <Block>{"  const x = 1\n  const y = 2"}</Block>
        </>
      )
    ).resolves.toBe("before\n\n  const x = 1\n  const y = 2")
  })

  it("wraps content in a kebab-cased section tag", async () => {
    await expect(
      new AmlRuntime().evaluate(
        <>
          before<Block tag="Personal Data">middle</Block>after
        </>
      )
    ).resolves.toBe("before\n\n<personal-data>\nmiddle\n</personal-data>\n\nafter")
  })

  it("neutralizes tag syntax in section names", async () => {
    await expect(new AmlRuntime().evaluate(<Block tag="Review <Data/Raw">middle</Block>)).resolves.toBe(
      "<review-data-raw>\nmiddle\n</review-data-raw>"
    )
  })

  it("keeps the Block untagged when normalization removes the whole name", async () => {
    await expect(new AmlRuntime().evaluate(<Block tag="<///">middle</Block>)).resolves.toBe("middle")
  })

  it("remains transparent to Agent ownership and collapses descriptor-only Blocks cleanly", async () => {
    const provider = new DeterministicAgentProvider({
      respond(request) {
        expect(request.prompt).toBe("first\n\n<review-context>\nsecond\n</review-context>\n\nthird")
        expect(request.system).toBe("Block descriptors retain their Agent owner.")
        return { text: "done" }
      },
    })

    await expect(
      new AmlRuntime().evaluate(
        <Agent provider={provider}>
          first
          <Block tag="Review Context">
            <System>Block descriptors retain their Agent owner.</System>
            second
          </Block>
          third
        </Agent>
      )
    ).resolves.toBe("done")

    const descriptorOnlyProvider = new DeterministicAgentProvider({
      respond(request) {
        expect(request.prompt).toBe("first\n\nsecond")
        expect(request.system).toBe("Only system text.")
        return { text: "ok" }
      },
    })

    await expect(
      new AmlRuntime().evaluate(
        <Agent provider={descriptorOnlyProvider}>
          first
          <Block>
            <System>Only system text.</System>
          </Block>
          second
        </Agent>
      )
    ).resolves.toBe("ok")
  })
})
