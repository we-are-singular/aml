import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import process from "node:process"
import { setTimeout } from "node:timers"
import { pathToFileURL, URL } from "node:url"

/** Maximum time to wait for a local CLI or SDK version to appear on npm. */
export const npmPublishTimeoutMs = 60_000

/** Delay between npm registry checks while waiting for a publish. */
export const npmPublishPollMs = 5_000

const localPackages = [
  {
    name: "@aml-jsx/cli",
    manifestPath: "apps/cli/package.json",
    manifestUrl: new URL("../../../apps/cli/package.json", import.meta.url),
  },
  {
    name: "@aml-jsx/sdk",
    manifestPath: "sdk/package.json",
    manifestUrl: new URL("../../../sdk/package.json", import.meta.url),
  },
]

/** Reads the CLI and SDK versions pinned by this repository checkout. */
export function readLocalAmlVersions() {
  return localPackages.map(({ name, manifestPath, manifestUrl }) => {
    const manifest = JSON.parse(readFileSync(manifestUrl, "utf8"))
    if (manifest.name !== name) {
      throw new Error(`${manifestPath} must declare package name ${name}`)
    }
    if (typeof manifest.version !== "string" || manifest.version.trim() === "") {
      throw new Error(`${manifestPath} must declare a package version`)
    }
    return { name, version: manifest.version }
  })
}

/**
 * Waits until every requested package version is visible on npm. A sandbox
 * release can start while the matching SDK or CLI publish is still in flight.
 */
export async function waitForPublishedPackages({
  packages = readLocalAmlVersions(),
  isPublished = isVersionPublished,
  timeoutMs = npmPublishTimeoutMs,
  pollMs = npmPublishPollMs,
  sleep = defaultSleep,
  now = () => Date.now(),
  log = defaultLog,
} = {}) {
  const deadline = now() + timeoutMs
  let previousMessage
  for (;;) {
    const missing = []
    for (const pkg of packages) {
      if (!(await isPublished(pkg.name, pkg.version))) missing.push(pkg)
    }
    if (missing.length === 0) return

    if (now() >= deadline) {
      const specs = missing.map(formatPackage).join(", ")
      throw new Error(
        `Timed out after ${Math.round(timeoutMs / 1000)}s waiting for npm publish of ${specs}. ` +
          "Finish the npm publish, then retry the sandbox release."
      )
    }

    const message = `Waiting for npm publish: ${missing.map(formatPackage).join(", ")}`
    if (message !== previousMessage) {
      log(message)
      previousMessage = message
    }
    await sleep(Math.min(pollMs, deadline - now()))
  }
}

/** Checks one exact package version against the configured npm registry. */
export function isVersionPublished(name, version) {
  const result = spawnSync(process.execPath, [npmCli(), "view", `${name}@${version}`, "version", "--json"], {
    encoding: "utf8",
  })
  if (result.error) {
    throw new Error(`Could not run npm to verify ${name}@${version}: ${result.error.message}`)
  }
  if (result.status === 0) return true
  if (/\bE404\b|\b404 Not Found\b/.test(result.stderr)) return false
  throw new Error(
    `Could not query npm for ${name}@${version}: ${result.stderr.trim() || `npm exited with status ${result.status}`}`
  )
}

/** Updates the image manifest to the exact local CLI and SDK releases. */
export async function updateAmlPackages(options = {}) {
  const packages = readLocalAmlVersions()
  await waitForPublishedPackages({ ...options, packages })

  const specs = packages.map(formatPackage)
  const result = spawnSync(process.execPath, [npmCli(), "install", "--save-exact", "--ignore-scripts", ...specs], {
    stdio: "inherit",
  })
  if (result.error) {
    throw new Error(`Could not run npm install for the local AML packages: ${result.error.message}`)
  }
  if (result.status !== 0) {
    throw new Error(`npm install failed with status ${result.status}`)
  }
  process.stdout.write(`Pinned image dependencies to ${specs.join(" and ")}\n`)
}

function formatPackage({ name, version }) {
  return `${name}@${version}`
}

function npmCli() {
  return (
    process.env.npm_execpath ??
    join(
      dirname(process.execPath),
      process.platform === "win32" ? "node_modules/npm/bin/npm-cli.js" : "../lib/node_modules/npm/bin/npm-cli.js"
    )
  )
}

function defaultSleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function defaultLog(message) {
  process.stdout.write(`${message}\n`)
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await updateAmlPackages()
  } catch (error) {
    process.stderr.write(`AML dependency update failed: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  }
}
