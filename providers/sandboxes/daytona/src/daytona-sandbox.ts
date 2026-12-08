import { execFile } from "node:child_process"
import { randomUUID } from "node:crypto"
import { cp, mkdir, mkdtemp, readdir, realpath, rm, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"

import { Daytona, DaytonaNotFoundError, type DaytonaConfig, type DaytonaV2Client } from "@daytona/sdk"
import {
  ImageBuilder,
  type CreateFromBuildOptions,
  type CreateSandboxFromSnapshotOptions,
  type CreateSandboxOptions,
  type ProcessHandle,
  type Sandbox as DaytonaSdkSandbox,
  type WaitResult,
} from "@daytona/sdk/v2"
import {
  AbstractSandboxProvider,
  defineSandboxProvider,
  SandboxCommand,
  type ProvisionedSandbox,
  type SandboxAcquireRequest,
  type SandboxFileOptions,
  type SandboxProcess,
  type SandboxProcessExit,
  type SandboxProvider,
  type SandboxRuntime,
} from "@aml-jsx/sdk"

const DEFAULT_MAX_OUTPUT_BYTES = 4 * 1024 * 1024
const DEFAULT_IMAGE = "wearesingular/aml-agent-sandbox:latest"
const execFileAsync = promisify(execFile)

/** Options shared by image- and snapshot-backed Daytona Sandboxes. */
interface DaytonaSandboxSharedOptions {
  /**
   * Preconstructed Daytona root or v2 client to use for every acquisition.
   *
   * Omitted by default and mutually exclusive with `config`.
   */
  readonly client?: Daytona | DaytonaV2Client

  /**
   * Daytona SDK configuration used to construct a client lazily.
   *
   * Omitted by default and mutually exclusive with `client`.
   */
  readonly config?: DaytonaConfig

  /**
   * Maximum combined command output and Workspace transfer budget.
   *
   * Defaults to `4 * 1024 * 1024` bytes and must be a positive safe integer.
   */
  readonly maxOutputBytes?: number

  /**
   * Shell source run through `sh -lc` after Workspace hydration and before the
   * lease is returned. Omitted by default; a non-zero exit rejects acquisition.
   */
  readonly setup?: string

  /**
   * Fallback local Workspace directory when no active `<Workspace>` exists.
   *
   * Omitted by default. An active Workspace materialization takes precedence.
   */
  readonly workspace?: string
}

/**
 * Provider-native Daytona v2 configuration plus AML lifecycle conveniences.
 *
 * The environment identity is selected at the factory root. `create` retains
 * Daytona v2's remaining image-, build-, or snapshot-specific creation options.
 */
export type DaytonaSandboxOptions = DaytonaSandboxSharedOptions &
  (
    | {
        /**
         * Additional Daytona v2 image- or build-creation options.
         *
         * `image` and `snapshot` remain root options and cannot appear here.
         */
        readonly create?: CreateFromBuildOptions

        /**
         * Registry image reference, registered Daytona image name or ID, or
         * declarative Daytona `ImageBuilder` used to create the environment.
         */
        readonly image: string | ImageBuilder

        /** Snapshot creation is unavailable when an explicit image is selected. */
        readonly snapshot?: never
      }
    | {
        /**
         * Additional Daytona v2 snapshot-creation options.
         *
         * `image` and `snapshot` remain root options and cannot appear here.
         */
        readonly create?: CreateSandboxFromSnapshotOptions

        /** Image selection is unavailable on the snapshot branch. */
        readonly image?: never

        /** Existing Daytona snapshot name or ID used for the environment. */
        readonly snapshot: string
      }
    | {
        /**
         * Additional Daytona v2 creation options applied to AML's default image.
         *
         * `image` and `snapshot` remain root options and cannot appear here.
         */
        readonly create?: CreateFromBuildOptions

        /** Omitted to use `wearesingular/aml-agent-sandbox:latest`. */
        readonly image?: undefined

        /** Omitted to use `wearesingular/aml-agent-sandbox:latest`. */
        readonly snapshot?: undefined
      }
  )

interface ParsedDaytonaSandboxOptions extends DaytonaSandboxSharedOptions {
  readonly create?: CreateFromBuildOptions | CreateSandboxFromSnapshotOptions
  readonly image?: string | ImageBuilder
  readonly maxOutputBytes: number
  readonly snapshot?: string
}

/** Provider-specific handle exposed through a Daytona Sandbox lease. */
export interface DaytonaSandboxHandle {
  /** Stable provider-handle discriminant. */
  readonly kind: "daytona"

  /** Live Daytona v2 SDK Sandbox object for provider-native inspection or APIs. */
  readonly sandbox: DaytonaSdkSandbox
}

interface DaytonaSandboxResource {
  readonly client: DaytonaV2Client
  readonly guestRoot: string
  released: boolean
  readonly sandbox: DaytonaSdkSandbox
  readonly source: string
}

/**
 * Creates disposable Daytona v2 environments and transfers one Workspace into
 * an absolute `workspace` directory under the Sandbox user's writable home for
 * each acquisition.
 *
 * Omitting both `image` and `snapshot` selects
 * `wearesingular/aml-agent-sandbox:latest`. Writable release reconciles the
 * remote Workspace back to its local materialization before destroying the
 * environment; read-only release skips reconciliation.
 *
 * @param options Environment identity, Daytona v2 client configuration, and lifecycle controls.
 */
export function daytonaSandbox(options: DaytonaSandboxOptions = {}): Readonly<SandboxProvider<DaytonaSandboxHandle>> {
  return defineSandboxProvider(new DaytonaSandboxProvider(parseOptions(options)))
}

class DaytonaSandboxProvider
  extends AbstractSandboxProvider<"daytona", DaytonaSandboxHandle, DaytonaSandboxResource>
  implements SandboxProvider<DaytonaSandboxHandle>
{
  #client: DaytonaV2Client | undefined
  readonly #options: Readonly<ParsedDaytonaSandboxOptions>

  constructor(options: Readonly<ParsedDaytonaSandboxOptions>) {
    super("daytona")
    this.#options = options
    this.#client = options.client === undefined ? undefined : resolveDaytonaV2Client(options.client)
  }

  protected async provision(
    request: SandboxAcquireRequest
  ): Promise<Readonly<ProvisionedSandbox<DaytonaSandboxHandle, DaytonaSandboxResource>>> {
    const client = this.#getClient()
    const source = await resolveSource(request, this.#options.workspace)
    const sandbox = await this.#createSandbox(client, request.signal)

    try {
      const guestRoot = await hydrateWorkspace(sandbox, source, this.#options.maxOutputBytes, request.signal)
      request.signal.throwIfAborted()
      const resource: DaytonaSandboxResource = {
        client,
        guestRoot,
        released: false,
        sandbox,
        source,
      }
      return Object.freeze({
        handle: Object.freeze({
          kind: "daytona" as const,
          sandbox,
        }),
        id: sandbox.id,
        resource,
      })
    } catch (cause) {
      try {
        await client.delete(sandbox)
      } catch (cleanupError) {
        throw new AggregateError([cause, cleanupError], "Daytona Sandbox acquisition and cleanup failed")
      }

      throw cause
    }
  }

  protected createRuntime(
    provisioned: Readonly<ProvisionedSandbox<DaytonaSandboxHandle, DaytonaSandboxResource>>,
    request: SandboxAcquireRequest
  ): Readonly<SandboxRuntime> {
    return createRuntime(
      request,
      provisioned.resource.sandbox,
      provisioned.resource.guestRoot,
      async () => await this.#destroy(provisioned.resource),
      this.#options.maxOutputBytes
    )
  }

  protected override async initialize(
    _provisioned: Readonly<ProvisionedSandbox<DaytonaSandboxHandle, DaytonaSandboxResource>>,
    runtime: Readonly<SandboxRuntime>,
    request: SandboxAcquireRequest
  ): Promise<void> {
    if (this.#options.setup === undefined) {
      return
    }

    const setup = await runtime.exec("sh", ["-lc", this.#options.setup], {
      cwd: request.cwd,
      signal: request.signal,
    })

    if (setup.exitCode !== 0) {
      const detail = (setup.stderr.trim() || setup.stdout.trim()).trim()
      throw new Error(`Daytona Sandbox setup failed with exit code ${setup.exitCode}: ${detail}`)
    }
  }

  protected override async cleanupProvisioned(
    provisioned: Readonly<ProvisionedSandbox<DaytonaSandboxHandle, DaytonaSandboxResource>>
  ): Promise<void> {
    await this.#destroy(provisioned.resource)
  }

  protected async releaseResource(
    provisioned: Readonly<ProvisionedSandbox<DaytonaSandboxHandle, DaytonaSandboxResource>>,
    request: SandboxAcquireRequest
  ): Promise<void> {
    const resource = provisioned.resource

    if (resource.released) {
      return
    }

    let reconciliationError: unknown

    if (request.access === "read-write") {
      try {
        await reconcileWorkspace(resource.sandbox, resource.guestRoot, resource.source, this.#options.maxOutputBytes)
      } catch (cause) {
        reconciliationError = cause
      }
    }

    try {
      await this.#destroy(resource)
    } catch (cleanupError) {
      if (reconciliationError !== undefined) {
        throw new AggregateError(
          [reconciliationError, cleanupError],
          "Daytona Sandbox Workspace reconciliation and cleanup failed"
        )
      }

      throw cleanupError
    }

    if (reconciliationError !== undefined) {
      throw reconciliationError
    }
  }

  #getClient(): DaytonaV2Client {
    this.#client ??= new Daytona(this.#options.config).v2
    return this.#client
  }

  async #createSandbox(client: DaytonaV2Client, signal: AbortSignal): Promise<DaytonaSdkSandbox> {
    const creation = createDaytonaSandbox(client, this.#options)

    try {
      const sandbox = await abortable(creation, signal)
      // Daytona v2 create*() may return a handle before the sandbox finishes
      // starting when waitSeconds is 0 or its server hold window expires.
      if (sandbox.state !== "started") {
        await abortable(sandbox.wait(), signal)
      }
      return sandbox
    } catch (cause) {
      // Creation itself does not accept an AbortSignal. If it finishes after
      // cancellation or a failed wait, reclaim the otherwise leaked Sandbox.
      void creation.then(
        async sandbox => await client.delete(sandbox),
        () => undefined
      )
      throw cause
    }
  }

  async #destroy(resource: DaytonaSandboxResource): Promise<void> {
    if (resource.released) {
      return
    }

    resource.released = true
    await resource.client.delete(resource.sandbox)
  }
}

function resolveDaytonaV2Client(client: Daytona | DaytonaV2Client): DaytonaV2Client {
  return "v2" in client ? client.v2 : client
}

function createRuntime(
  request: SandboxAcquireRequest,
  sandbox: DaytonaSdkSandbox,
  guestRoot: string,
  destroy: () => Promise<void>,
  maxOutputBytes: number
): Readonly<SandboxRuntime> {
  const getFileDetails = async (remotePath: string, signal: AbortSignal) => {
    try {
      return await abortable(sandbox.fs.stat(remotePath), signal)
    } catch (cause) {
      signal.throwIfAborted()

      if (cause instanceof DaytonaNotFoundError) {
        return undefined
      }

      throw cause
    }
  }

  const prepareDirectory = async (directory: string, signal: AbortSignal): Promise<void> => {
    signal.throwIfAborted()
    const metadata = await getFileDetails(directory, signal)

    if (metadata !== undefined) {
      if (!metadata.isDir || isDaytonaSymlink(metadata.mode)) {
        throw new TypeError(`Daytona Sandbox file parent "${directory}" is not a directory`)
      }

      return
    }

    const parent = path.posix.dirname(directory)

    if (parent === directory) {
      throw new TypeError(`Daytona Sandbox file parent "${directory}" does not exist`)
    }

    await prepareDirectory(parent, signal)
    await abortable(sandbox.fs.mkdir(directory, { mode: "0755" }), signal)
  }

  const replaceFile = async (destination: string, content: Uint8Array, signal: AbortSignal): Promise<void> => {
    signal.throwIfAborted()
    const parent = path.posix.dirname(destination)
    await prepareDirectory(parent, signal)
    const existing = await getFileDetails(destination, signal)

    if (existing !== undefined && (existing.isDir || !isDaytonaRegularFile(existing.mode))) {
      throw new TypeError("Daytona Sandbox file destination must be a regular file")
    }

    await abortable(sandbox.fs.writeBytes(destination, content, { atomic: true }), signal)
  }

  const runtime: SandboxRuntime = {
    access: request.access,
    async createFileStaging(options = {}) {
      const signal = options.signal ?? request.signal
      signal.throwIfAborted()
      const stagingRoot = `/tmp/aml-agent-${randomUUID()}`
      await prepareDirectory(stagingRoot, signal)
      let releasePromise: Promise<void> | undefined

      return Object.freeze({
        release: () => (releasePromise ??= sandbox.fs.remove(stagingRoot, { recursive: true })),
        root: stagingRoot,
        writeFile: async (filePath: string, content: Uint8Array, writeOptions: Readonly<SandboxFileOptions> = {}) => {
          await replaceFile(path.posix.join(stagingRoot, filePath), content, writeOptions.signal ?? signal)
        },
      })
    },
    cwd: request.cwd,
    async exec(command, args = [], options = {}) {
      if (request.access !== "read-write") {
        throw new Error(
          "Daytona Sandbox cannot execute under read-only access because its transferred Workspace is not mounted read-only"
        )
      }

      const captured = SandboxCommand.from(request, command, args, options)
      const cwd = guestPath(guestRoot, request.root, captured.cwd)
      const timeout = timeoutSeconds(captured.timeoutMs)
      const execution = sandbox.process.run(
        { argv: [captured.command, ...captured.args] },
        {
          cwd,
          ...(Object.keys(captured.env).length === 0 ? {} : { env: { ...captured.env } }),
          ...(timeout === undefined ? {} : { executionTimeoutSeconds: timeout }),
          signal: captured.signal,
        }
      )

      let result

      try {
        result = await abortable(execution, captured.signal)
      } catch (cause) {
        // Aborting `process.run()` cancels the client call while leaving the
        // remote process running. Tear down the disposable Sandbox to contain it.
        try {
          await destroy()
        } catch (cleanupError) {
          throw new AggregateError([cause, cleanupError], "Daytona Sandbox command and cleanup failed")
        }

        throw cause
      }

      if (Buffer.byteLength(result.stdout) + Buffer.byteLength(result.stderr) > maxOutputBytes) {
        const cause = new RangeError(`Daytona Sandbox command output exceeded ${maxOutputBytes} bytes`)

        try {
          await destroy()
        } catch (cleanupError) {
          throw new AggregateError([cause, cleanupError], "Daytona Sandbox output limit and cleanup failed")
        }

        throw cause
      }

      return Object.freeze({
        exitCode: resolveExitCode(result, false),
        stderr: result.stderr,
        stdout: result.stdout,
      })
    },
    async readFile(filePath, options = {}) {
      const signal = options.signal ?? request.signal
      const remotePath = guestPath(guestRoot, request.root, filePath)
      const info = await abortable(sandbox.fs.stat(remotePath), signal)

      if (info.isDir || !isDaytonaRegularFile(info.mode)) {
        throw new TypeError("Daytona Sandbox file path must identify a regular file")
      }

      return Uint8Array.from(await abortable(sandbox.fs.readBytes(remotePath), signal))
    },
    root: request.root,
    async spawn(command, args = [], options = {}) {
      if (request.access !== "read-write") {
        throw new Error(
          "Daytona Sandbox cannot execute under read-only access because its transferred Workspace is not mounted read-only"
        )
      }

      const captured = SandboxCommand.from(request, command, args, options)
      const timeout = timeoutSeconds(captured.timeoutMs)
      const handle = await abortable(
        sandbox.process.start(
          { argv: [captured.command, ...captured.args] },
          {
            cwd: guestPath(guestRoot, request.root, captured.cwd),
            ...(Object.keys(captured.env).length === 0 ? {} : { env: { ...captured.env } }),
            ...(timeout === undefined ? {} : { executionTimeoutSeconds: timeout }),
            keepLogs: "on_exit_ttl",
            stdin: "open",
          }
        ),
        captured.signal
      )

      return new DaytonaSandboxProcess(handle, captured.signal, captured.timeoutMs, maxOutputBytes)
    },
    async stat(filePath, options = {}) {
      const signal = options.signal ?? request.signal
      const info = await abortable(sandbox.fs.stat(guestPath(guestRoot, request.root, filePath)), signal)

      if (isDaytonaSymlink(info.mode)) {
        throw new TypeError("Daytona Sandbox file path must not identify a symbolic link")
      }

      if (!info.isDir && !isDaytonaRegularFile(info.mode)) {
        throw new TypeError("Daytona Sandbox file path must identify a regular file or directory")
      }

      const modifiedAtMs = Date.parse(info.modifiedAt)
      const stat = {
        kind: info.isDir ? ("directory" as const) : ("file" as const),
        size: info.isDir ? 0 : info.size,
      }
      return Number.isFinite(modifiedAtMs) && modifiedAtMs >= 0
        ? Object.freeze({ ...stat, modifiedAtMs })
        : Object.freeze(stat)
    },
    async writeFile(filePath, content, options = {}) {
      if (request.access !== "read-write") {
        throw new Error("Daytona Sandbox filesystem is read-only")
      }

      await replaceFile(guestPath(guestRoot, request.root, filePath), content, options.signal ?? request.signal)
    },
  }

  return Object.freeze(runtime)
}

function isDaytonaSymlink(mode: string): boolean {
  return mode.startsWith("L") || mode.startsWith("l")
}

function isDaytonaRegularFile(mode: string): boolean {
  return mode.startsWith("-")
}

class DaytonaSandboxProcess implements SandboxProcess {
  readonly #completion: Promise<Readonly<SandboxProcessExit>>
  #finished = false
  readonly #handle: ProcessHandle
  #killPromise: Promise<void> | undefined
  #killed = false
  readonly id: string
  readonly stdin: WritableStream<Uint8Array>
  readonly stderr: ReadableStream<Uint8Array>
  readonly stdout: ReadableStream<Uint8Array>

  constructor(handle: ProcessHandle, signal: AbortSignal, timeoutMs: number | undefined, maxOutputBytes: number) {
    this.#handle = handle
    this.id = `daytona:${handle.sandboxId}:${handle.id}`
    this.stdin = new WritableStream({
      abort: async () => await this.kill(),
      close: async () => {
        if (!this.#finished) {
          await this.#handle.closeStdin().catch(error => {
            if (!this.#finished && !isMissingOrTerminalDaytonaProcess(error)) throw error
          })
        }
      },
      write: async data => {
        if (this.#finished) throw new Error("Daytona Sandbox process input is closed")
        await this.#handle.writeStdin(new Uint8Array(data))
      },
    })

    let stdoutController!: ReadableStreamDefaultController<Uint8Array>
    let stderrController!: ReadableStreamDefaultController<Uint8Array>
    let stdoutOpen = true
    let stderrOpen = true
    this.stdout = new ReadableStream({
      cancel: () => {
        stdoutOpen = false
      },
      start: controller => (stdoutController = controller),
    })
    this.stderr = new ReadableStream({
      cancel: () => {
        stderrOpen = false
      },
      start: controller => (stderrController = controller),
    })

    let bufferedBytes = 0
    const enqueue = (
      controller: ReadableStreamDefaultController<Uint8Array>,
      open: () => boolean,
      bytes: Uint8Array
    ): void => {
      if (!open()) return
      bufferedBytes += bytes.byteLength
      if (bufferedBytes > maxOutputBytes) {
        const error = new RangeError(`Daytona Sandbox process output exceeded ${maxOutputBytes} bytes`)
        if (stdoutOpen) {
          stdoutOpen = false
          stdoutController.error(error)
        }
        if (stderrOpen) {
          stderrOpen = false
          stderrController.error(error)
        }
        void this.kill()
        return
      }
      controller.enqueue(bytes)
    }
    const finishStreams = (error?: unknown): void => {
      if (stdoutOpen) {
        stdoutOpen = false
        if (error === undefined) stdoutController.close()
        else stdoutController.error(error)
      }
      if (stderrOpen) {
        stderrOpen = false
        if (error === undefined) stderrController.close()
        else stderrController.error(error)
      }
    }

    this.#completion = (async () => {
      let stateResult: WaitResult | undefined

      try {
        for await (const event of handle.streamLogs({ encoding: "base64" })) {
          if (event.type === "log") {
            const bytes = Uint8Array.from(Buffer.from(event.frame.data, "base64"))
            if (event.frame.channel === "stderr") {
              enqueue(stderrController, () => stderrOpen, bytes)
            } else if (event.frame.channel === "stdout") {
              enqueue(stdoutController, () => stdoutOpen, bytes)
            }
          } else if (event.type === "state") {
            stateResult = event.result
          }
        }

        finishStreams()
        const finalResult = stateResult ?? (await handle.wait())
        return Object.freeze({ exitCode: resolveExitCode(finalResult, this.#killed) })
      } catch (error) {
        if (this.#killed && isMissingOrTerminalDaytonaProcess(error)) {
          finishStreams()
          return Object.freeze({ exitCode: 137 })
        }

        finishStreams(error)
        throw error
      } finally {
        this.#finished = true
      }
    })()
    void this.#completion.catch(() => undefined)

    signal.addEventListener("abort", () => void this.kill(), { once: true })
    if (signal.aborted) void this.kill()
    if (timeoutMs !== undefined) {
      setTimeout(() => void this.kill(), timeoutMs).unref()
    }
  }

  async kill(): Promise<void> {
    if (this.#finished) return
    this.#killed = true
    this.#killPromise ??= this.#handle.kill({ signal: "KILL" }).catch(error => {
      if (!this.#finished && !isMissingOrTerminalDaytonaProcess(error)) throw error
    })
    await this.#killPromise
  }

  async wait(): Promise<Readonly<SandboxProcessExit>> {
    return await this.#completion
  }
}

function resolveExitCode(result: WaitResult, killed: boolean): number {
  if (result.exitCode !== undefined) {
    return result.exitCode
  }

  if (killed || result.reason === "signaled") {
    return 137
  }

  throw new Error(`Daytona Sandbox process completed without an exit code (${result.reason})`)
}

function isMissingOrTerminalDaytonaProcess(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false
  const code = Reflect.get(error, "code")
  const statusCode = Reflect.get(error, "statusCode")
  return code === "PROCESS_NOT_FOUND" || code === "PROCESS_TERMINAL" || statusCode === 404
}

/**
 * Uploads an exact archive because file transfer is a provider lifecycle
 * concern, not part of the Agent-facing SandboxRuntime. Resolves and returns
 * the absolute remote Workspace root required by Daytona v2's filesystem API.
 */
async function hydrateWorkspace(
  sandbox: DaytonaSdkSandbox,
  source: string,
  maxOutputBytes: number,
  signal: AbortSignal
): Promise<string> {
  const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "aml-daytona-upload-"))
  const archive = path.join(temporaryDirectory, "workspace.tar")
  const remoteArchive = `/tmp/aml-workspace-${randomUUID()}.tar`

  try {
    await runLocal("tar", ["-C", source, "-cf", archive, "."], maxOutputBytes)
    await sandbox.fs.uploadFile(archive, remoteArchive, { signal })
    const result = await abortable(
      sandbox.process.run(
        {
          argv: [
            "sh",
            "-lc",
            'root="${HOME:-/tmp}/workspace"; rm -rf -- "$root" && mkdir -p -- "$root" && tar -xf "$1" -C "$root" && rm -f -- "$1" && cd "$root" && pwd',
            "aml-hydrate",
            remoteArchive,
          ],
        },
        { signal }
      ),
      signal
    )

    if (result.exitCode !== 0) {
      const detail = (result.stderr.trim() || result.stdout.trim()).trim()
      throw new Error(`Daytona Sandbox Workspace hydration failed: ${detail}`)
    }

    const guestRoot = path.posix.normalize(result.stdout.trim())
    if (!path.posix.isAbsolute(guestRoot)) {
      throw new Error(`Daytona Sandbox Workspace hydration returned non-absolute root "${guestRoot}"`)
    }

    return guestRoot
  } finally {
    await rm(temporaryDirectory, { force: true, recursive: true })
  }
}

/**
 * Downloads the complete remote tree and mirrors additions, modifications,
 * and deletions into the active local Workspace materialization.
 */
async function reconcileWorkspace(
  sandbox: DaytonaSdkSandbox,
  guestRoot: string,
  destination: string,
  maxOutputBytes: number
): Promise<void> {
  const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "aml-daytona-download-"))
  const archive = path.join(temporaryDirectory, "workspace.tar")
  const extracted = path.join(temporaryDirectory, "workspace")
  const remoteArchive = `/tmp/aml-workspace-${randomUUID()}.tar`

  try {
    const result = await sandbox.process.run({
      argv: ["tar", "-C", guestRoot, "-cf", remoteArchive, "."],
    })

    if (result.exitCode !== 0) {
      const detail = (result.stderr.trim() || result.stdout.trim()).trim()
      throw new Error(`Daytona Sandbox Workspace reconciliation failed: ${detail}`)
    }

    await sandbox.fs.downloadFile(remoteArchive, archive)
    await sandbox.fs.remove(remoteArchive)
    await mkdir(extracted, { recursive: true })
    await runLocal("tar", ["-C", extracted, "-xf", archive], maxOutputBytes)

    for (const entry of await readdir(destination)) {
      await rm(path.join(destination, entry), { force: true, recursive: true })
    }

    for (const entry of await readdir(extracted)) {
      await cp(path.join(extracted, entry), path.join(destination, entry), {
        preserveTimestamps: true,
        recursive: true,
      })
    }
  } finally {
    await rm(temporaryDirectory, { force: true, recursive: true })
  }
}

async function resolveSource(request: SandboxAcquireRequest, configuredWorkspace?: string): Promise<string> {
  const workspaceDirectory = request.workspace?.directory ?? configuredWorkspace

  if (workspaceDirectory === undefined) {
    throw new TypeError("Daytona Sandbox requires an active Workspace or configured workspace")
  }

  const workspace = await realpath(workspaceDirectory)
  const source = await realpath(path.resolve(workspace, ...request.root.split("/")))
  assertPathWithin(workspace, source, "Daytona Sandbox root")

  if (!(await stat(source)).isDirectory()) {
    throw new TypeError("Daytona Sandbox root must be a directory")
  }

  const cwd = await realpath(path.resolve(workspace, ...request.cwd.split("/")))
  assertPathWithin(source, cwd, "Daytona Sandbox cwd")
  return source
}

function createDaytonaSandbox(
  client: DaytonaV2Client,
  options: Readonly<ParsedDaytonaSandboxOptions>
): Promise<DaytonaSdkSandbox> {
  if (options.snapshot !== undefined) {
    return client.createFromSnapshot(options.snapshot, options.create as CreateSandboxFromSnapshotOptions | undefined)
  }

  const image = options.image ?? DEFAULT_IMAGE

  if (typeof image !== "string") {
    return client.createFromBuild(image, options.create as CreateFromBuildOptions | undefined)
  }

  // Daytona v2 create() expects a registered image name or `img_...` ID.
  // Registry image references (containing `/`, `:`, or `@`) import cleanly
  // through a bare `ImageBuilder.fromRegistry(...)` without starting a build.
  if (isRegistryImageReference(image)) {
    return client.createFromBuild(
      ImageBuilder.fromRegistry(image),
      options.create as CreateFromBuildOptions | undefined
    )
  }

  return client.create(image, options.create as CreateSandboxOptions | undefined)
}

function isRegistryImageReference(image: string): boolean {
  return image.includes("/") || image.includes(":") || image.includes("@")
}

function guestPath(guestRoot: string, root: string, cwd: string): string {
  const normalizedRoot = path.posix.normalize(root)
  const normalizedCwd = path.posix.normalize(cwd)
  const relative = path.posix.relative(normalizedRoot, normalizedCwd)

  if (path.posix.isAbsolute(relative) || relative === ".." || relative.startsWith("../")) {
    throw new TypeError("Daytona Sandbox command cwd resolves outside its configured root")
  }

  return path.posix.join(guestRoot, relative)
}

function timeoutSeconds(timeoutMs: number | undefined): number | undefined {
  if (timeoutMs === undefined) {
    return undefined
  }

  return Math.max(1, Math.ceil(timeoutMs / 1000))
}

function assertPathWithin(root: string, candidate: string, label: string): void {
  const relative = path.relative(root, candidate)

  if (path.isAbsolute(relative) || relative === ".." || relative.startsWith(`..${path.sep}`)) {
    throw new TypeError(`${label} resolves outside its configured boundary`)
  }
}

async function runLocal(command: string, args: readonly string[], maxOutputBytes: number): Promise<void> {
  try {
    await execFileAsync(command, [...args], {
      encoding: "utf8",
      maxBuffer: maxOutputBytes,
      windowsHide: true,
    })
  } catch (cause) {
    throw new Error(`Daytona Sandbox local Workspace transfer failed while running ${command}`, { cause })
  }
}

function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal === undefined) {
    return promise
  }

  signal.throwIfAborted()

  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason)
    signal.addEventListener("abort", abort, { once: true })
    void promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort))
  })
}

function parseOptions(value: DaytonaSandboxOptions): Readonly<ParsedDaytonaSandboxOptions> {
  if (typeof value !== "object" || value === null) {
    throw new TypeError("Daytona Sandbox options must be an object")
  }

  if (value.client !== undefined && value.config !== undefined) {
    throw new TypeError("Daytona Sandbox accepts either client or config, not both")
  }

  const create = value.create as Record<string, unknown> | undefined

  if (create !== undefined && ("image" in create || "snapshot" in create)) {
    throw new TypeError("Daytona Sandbox image and snapshot are root options, not create options")
  }

  if (value.image !== undefined && value.snapshot !== undefined) {
    throw new TypeError("Daytona Sandbox accepts either image or snapshot, not both")
  }

  if (typeof value.image === "string" && value.image.trim().length === 0) {
    throw new TypeError("Daytona Sandbox image must be a non-empty string or ImageBuilder")
  }

  if (typeof value.snapshot === "string" && value.snapshot.trim().length === 0) {
    throw new TypeError("Daytona Sandbox snapshot must be a non-empty string")
  }

  const { image: configuredImage, snapshot, ...sharedOptions } = value
  const maxOutputBytes = value.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES
  const image = configuredImage ?? (snapshot === undefined ? DEFAULT_IMAGE : undefined)

  if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes <= 0) {
    throw new RangeError("Daytona Sandbox maxOutputBytes must be a positive safe integer")
  }

  if (value.setup !== undefined && (typeof value.setup !== "string" || value.setup.length === 0)) {
    throw new TypeError("Daytona Sandbox setup must be a non-empty string")
  }

  if (value.workspace !== undefined && (typeof value.workspace !== "string" || value.workspace.length === 0)) {
    throw new TypeError("Daytona Sandbox workspace must be a non-empty string")
  }

  return Object.freeze({
    ...sharedOptions,
    ...(image === undefined ? {} : { image }),
    maxOutputBytes,
    ...(snapshot === undefined ? {} : { snapshot }),
  })
}
