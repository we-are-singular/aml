import assert from "node:assert/strict"
import test from "node:test"

import { readLocalAmlVersions, waitForPublishedPackages } from "./update-aml.mjs"

test("reads the local CLI and SDK package versions", () => {
  const packages = readLocalAmlVersions()
  assert.deepEqual(
    packages.map(pkg => pkg.name),
    ["@aml-jsx/cli", "@aml-jsx/sdk"]
  )
  assert.ok(packages.every(pkg => typeof pkg.version === "string" && pkg.version.length > 0))
})

test("waits for pending local package versions without sleeping in real time", async () => {
  let elapsed = 0
  let sdkAttempts = 0
  const logs = []

  await waitForPublishedPackages({
    packages: [
      { name: "@aml-jsx/cli", version: "0.3.5" },
      { name: "@aml-jsx/sdk", version: "0.12.1" },
    ],
    isPublished: async name => {
      if (name === "@aml-jsx/cli") return true
      sdkAttempts += 1
      return sdkAttempts >= 3
    },
    timeoutMs: 60_000,
    pollMs: 5_000,
    sleep: async ms => {
      elapsed += ms
    },
    now: () => elapsed,
    log: message => logs.push(message),
  })

  assert.equal(sdkAttempts, 3)
  assert.equal(elapsed, 10_000)
  assert.deepEqual(logs, ["Waiting for npm publish: @aml-jsx/sdk@0.12.1"])
})

test("fails with the pending package versions when the publish wait times out", async () => {
  let elapsed = 0

  await assert.rejects(
    waitForPublishedPackages({
      packages: [{ name: "@aml-jsx/sdk", version: "0.12.1" }],
      isPublished: async () => false,
      timeoutMs: 12_000,
      pollMs: 5_000,
      sleep: async ms => {
        elapsed += ms
      },
      now: () => elapsed,
      log: () => {},
    }),
    /Timed out after 12s waiting for npm publish of @aml-jsx\/sdk@0\.12\.1\. Finish the npm publish, then retry the sandbox release\./
  )
  assert.equal(elapsed, 12_000)
})
