import { execFile } from "node:child_process"
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"

import type { Daytona, DaytonaV2Client } from "@daytona/sdk"
import {
  ImageBuilder,
  NotFoundError,
  type ProcessCommand,
  type ProcessHandle,
  type Sandbox as DaytonaSdkSandbox,
  type StreamLogEvent,
} from "@daytona/sdk/v2"
import { afterEach, describe, expect, it } from "vitest"

import type { SandboxAcquireRequest } from "@aml-jsx/sdk"

import { daytonaSandbox, type DaytonaSandboxOptions } from "../src/index.js"

const execFileAsync = promisify(execFile)
const temporaryDirectories: string[] = []

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map(async directory => await rm(directory, { force: true, recursive: true }))
  )
})

describe("daytonaSandbox()", () => {
  it("uses the AML Agent Sandbox image by default via ImageBuilder.fromRegistry", async () => {
    const workspace = await temporaryDirectory("aml-daytona-default-image-")
    await mkdir(path.join(workspace, "repository"), { recursive: true })
    const fake = await FakeDaytona.create()
    const lease = await daytonaSandbox({ client: fake.client, workspace }).acquire(request())

    expect(fake.createCalls).toHaveLength(1)
    expect(fake.createCalls[0]?.kind).toBe("build")
    expect(fake.createCalls[0]?.options).toBeUndefined()
    expect(fake.createCalls[0]?.target).toBeInstanceOf(ImageBuilder)

    await lease.release()
    expect(fake.deleteCount).toBe(1)
  })

  it("uses snapshot creation and reconciles the complete Workspace", async () => {
    const workspace = await temporaryDirectory("aml-daytona-workspace-")
    const repository = path.join(workspace, "repository")
    await mkdir(path.join(repository, "src"), { recursive: true })
    await writeFile(path.join(repository, "input.txt"), "uploaded")

    const fake = await FakeDaytona.create()
    await writeFile(path.join(fake.remoteWorkspace, "output.txt"), "downloaded")
    const provider = daytonaSandbox({
      client: fake.client,
      create: {
        waitSeconds: 45,
      },
      setup: "prepare agent",
      snapshot: "agent-snapshot",
      workspace,
    })
    const lease = await provider.acquire(request())

    expect(fake.createCalls).toEqual([
      {
        kind: "snapshot",
        options: { waitSeconds: 45 },
        target: "agent-snapshot",
      },
    ])
    expect(await archiveFile(fake.uploadedArchive, "input.txt")).toBe("uploaded")
    expect(fake.commands).toContainEqual({
      argv: ["sh", "-lc", "prepare agent"],
      cwd: "/home/aml/workspace",
    })

    const result = await lease.runtime.exec("node", ["agent.mjs", "hello; literal"], {
      cwd: "repository/src",
      env: { API_KEY: "configured" },
      timeoutMs: 1_500,
    })

    expect(result).toEqual({
      exitCode: 0,
      stderr: "command stderr",
      stdout: "command output",
    })
    expect(fake.commands.at(-1)).toEqual({
      argv: ["node", "agent.mjs", "hello; literal"],
      cwd: "/home/aml/workspace/src",
      env: { API_KEY: "configured" },
      executionTimeoutSeconds: 2,
    })

    await lease.runtime.writeFile("repository/context.txt", new TextEncoder().encode("context"))
    expect(await lease.runtime.stat("repository/context.txt")).toEqual({
      kind: "file",
      modifiedAtMs: expect.any(Number),
      size: 7,
    })
    fake.modifiedAt = "not-a-timestamp"
    expect(await lease.runtime.stat("repository/context.txt")).toEqual({ kind: "file", size: 7 })
    expect(new TextDecoder().decode(await lease.runtime.readFile("repository/context.txt"))).toBe("context")

    const staging = await lease.runtime.createFileStaging()
    await staging.writeFile(".agents/skills/review/SKILL.md", new TextEncoder().encode("skill"))
    expect(fake.files.get(`${staging.root}/.agents/skills/review/SKILL.md`)).toEqual(Buffer.from("skill"))
    await staging.release()
    expect([...fake.files.keys()]).not.toContainEqual(expect.stringContaining(staging.root))

    const spawned = await lease.runtime.spawn("node", ["server.mjs"], {
      cwd: "repository/src",
      env: { API_KEY: "configured" },
    })
    const writer = spawned.stdin.getWriter()
    await writer.write(new TextEncoder().encode("input"))
    await writer.close()
    const [stdout, stderr, exit] = await Promise.all([
      readStream(spawned.stdout),
      readStream(spawned.stderr),
      spawned.wait(),
    ])

    expect({ exit, stderr, stdout }).toEqual({
      exit: { exitCode: 0 },
      stderr: "spawn error",
      stdout: "spawn output",
    })
    expect(fake.startedProcesses[0]).toMatchObject({
      argv: ["node", "server.mjs"],
      cwd: "/home/aml/workspace/src",
      env: { API_KEY: "configured" },
      keepLogs: "on_exit_ttl",
      stdin: "open",
    })
    expect(fake.processInputs).toEqual(["input"])
    expect(fake.stdinClosedCount).toBe(1)

    await lease.release()
    await expect(readFile(path.join(repository, "output.txt"), "utf8")).resolves.toBe("downloaded")
    await expect(readFile(path.join(repository, "input.txt"), "utf8")).rejects.toMatchObject({ code: "ENOENT" })
    expect(fake.deleteCount).toBe(1)
  })

  it("caches a killed exit when Daytona terminates a spawned process", async () => {
    const workspace = await temporaryDirectory("aml-daytona-kill-")
    const fake = await FakeDaytona.create()
    const releaseLogs = fake.pauseProcessLogs()
    const lease = await daytonaSandbox({ client: fake.client, workspace }).acquire(request({ cwd: ".", root: "." }))
    const process = await lease.runtime.spawn("node", ["server.mjs"])
    const writer = process.stdin.getWriter()

    await Promise.all([process.kill(), process.kill(), writer.close()])
    releaseLogs()

    const [first, second, stdout, stderr] = await Promise.all([
      process.wait(),
      process.wait(),
      readStream(process.stdout),
      readStream(process.stderr),
    ])
    expect(first).toBe(second)
    expect({ exit: first, stderr, stdout }).toEqual({ exit: { exitCode: 137 }, stderr: "", stdout: "" })
    await expect(writer.write(new TextEncoder().encode("late"))).rejects.toThrow()

    await lease.release()
  })

  it("routes registered image names to create() and registry refs to createFromBuild()", async () => {
    const workspace = await temporaryDirectory("aml-daytona-image-")
    await mkdir(path.join(workspace, "repository"), { recursive: true })
    const fake = await FakeDaytona.create()

    const registeredLease = await daytonaSandbox({
      client: fake.v2Client,
      create: {
        env: { NODE_ENV: "test" },
        waitSeconds: 30,
      },
      image: "aml-agent",
      workspace,
    }).acquire(request())

    expect(fake.createCalls[0]).toEqual({
      kind: "image",
      options: { env: { NODE_ENV: "test" }, waitSeconds: 30 },
      target: "aml-agent",
    })
    await registeredLease.release()

    const registryLease = await daytonaSandbox({
      client: fake.client,
      create: {
        buildTimeoutSeconds: 120,
        env: { NODE_ENV: "test" },
        waitSeconds: 30,
      },
      image: "node:26",
      workspace,
    }).acquire(request())

    expect(fake.createCalls[1]?.kind).toBe("build")
    expect(fake.createCalls[1]?.target).toBeInstanceOf(ImageBuilder)
    expect(fake.createCalls[1]?.options).toEqual({
      buildTimeoutSeconds: 120,
      env: { NODE_ENV: "test" },
      waitSeconds: 30,
    })

    await registryLease.release()
    expect(fake.deleteCount).toBe(2)
  })

  it("does not claim read-only enforcement for transferred Workspaces", async () => {
    const workspace = await temporaryDirectory("aml-daytona-read-only-")
    await mkdir(path.join(workspace, "repository"), { recursive: true })
    const fake = await FakeDaytona.create()
    const lease = await daytonaSandbox({
      client: fake.client,
      workspace,
    }).acquire(request({ access: "read-only" }))

    await expect(lease.runtime.exec("pwd")).rejects.toThrow("cannot execute under read-only access")
    await lease.release()

    expect(fake.downloadCount).toBe(0)
    expect(fake.deleteCount).toBe(1)
  })

  it("rejects special entries from portable file operations", async () => {
    const workspace = await temporaryDirectory("aml-daytona-special-file-")
    await mkdir(path.join(workspace, "repository"), { recursive: true })
    const fake = await FakeDaytona.create()
    fake.files.set("/home/aml/workspace/special", Buffer.from("special"))
    fake.fileModes.set("/home/aml/workspace/special", "prw-------")
    const lease = await daytonaSandbox({ client: fake.client, workspace }).acquire(request())

    await expect(lease.runtime.readFile("repository/special")).rejects.toThrow("must identify a regular file")
    await expect(lease.runtime.stat("repository/special")).rejects.toThrow("must identify a regular file or directory")
    await lease.release()
  })

  it("rejects directory and symbolic-link file destinations", async () => {
    const workspace = await temporaryDirectory("aml-daytona-file-destination-")
    await mkdir(path.join(workspace, "repository"), { recursive: true })
    const fake = await FakeDaytona.create()
    const lease = await daytonaSandbox({ client: fake.client, workspace }).acquire(request())
    fake.directories.add("/home/aml/workspace/directory")
    fake.files.set("/home/aml/workspace/link", Buffer.from("target"))
    fake.fileModes.set("/home/aml/workspace/link", "lrwxrwxrwx")

    await expect(lease.runtime.writeFile("repository/directory", new TextEncoder().encode("content"))).rejects.toThrow(
      "file destination must be a regular file"
    )
    await expect(lease.runtime.writeFile("repository/link", new TextEncoder().encode("content"))).rejects.toThrow(
      "file destination must be a regular file"
    )
    await lease.release()
  })

  it("validates AML options without constructing a credentialed client", () => {
    expect(() => daytonaSandbox()).not.toThrow()
    expect(() =>
      daytonaSandbox({
        client: {} as Daytona,
        config: { apiKey: "configured" },
      })
    ).toThrow("either client or config")
    expect(() =>
      daytonaSandbox({
        create: { image: "node:26" },
      } as unknown as DaytonaSandboxOptions)
    ).toThrow("image and snapshot are root options")
    expect(() =>
      daytonaSandbox({
        create: { snapshot: "agent-snapshot" },
      } as unknown as DaytonaSandboxOptions)
    ).toThrow("image and snapshot are root options")
    expect(() =>
      daytonaSandbox({
        image: "node:26",
        snapshot: "agent-snapshot",
      } as unknown as DaytonaSandboxOptions)
    ).toThrow("either image or snapshot")
    expect(() => daytonaSandbox({ maxOutputBytes: 0 })).toThrow("maxOutputBytes must be a positive safe integer")
    expect(() => daytonaSandbox({ setup: "" })).toThrow("setup must be a non-empty string")
  })
})

interface RecordedCommand {
  readonly argv: readonly string[]
  readonly cwd?: string
  readonly env?: Record<string, string>
  readonly executionTimeoutSeconds?: number
}

interface RecordedStart {
  readonly argv: readonly string[]
  readonly cwd?: string
  readonly env?: Record<string, string>
  readonly keepLogs?: string
  readonly stdin?: string
}

class FakeDaytona {
  readonly client: Daytona
  readonly v2Client: DaytonaV2Client
  readonly commands: RecordedCommand[] = []
  readonly createCalls: Array<{ kind: "build" | "image" | "snapshot"; options: unknown; target: unknown }> = []
  deleteCount = 0
  readonly directories = new Set<string>(["/", "/tmp", "/home", "/home/aml", "/home/aml/workspace"])
  downloadCount = 0
  readonly fileModes = new Map<string, string>()
  readonly files = new Map<string, Buffer>()
  modifiedAt = "1970-01-01T00:00:01.000Z"
  readonly processInputs: string[] = []
  readonly remoteWorkspace: string
  readonly startedProcesses: RecordedStart[] = []
  stdinClosedCount = 0
  #processKilled = false
  #processLogGate: Promise<void> = Promise.resolve()
  readonly uploadedArchive: string
  readonly #downloadArchive: string

  private constructor(directory: string) {
    this.remoteWorkspace = path.join(directory, "remote-workspace")
    this.uploadedArchive = path.join(directory, "uploaded.tar")
    this.#downloadArchive = path.join(directory, "download.tar")
    const sandbox = {
      fs: {
        downloadFile: async (_remotePath: string, localPath: string) => {
          this.downloadCount += 1
          await cp(this.#downloadArchive, localPath)
        },
        mkdir: async (remotePath: string) => {
          this.directories.add(remotePath)
        },
        readBytes: async (remotePath: string) => {
          const content = this.files.get(remotePath)
          if (content === undefined) throw new NotFoundError(`missing remote file ${remotePath}`)
          return Uint8Array.from(content)
        },
        remove: async (remotePath: string, options?: { recursive?: boolean }) => {
          this.directories.delete(remotePath)
          this.files.delete(remotePath)

          if (options?.recursive) {
            for (const directoryPath of this.directories) {
              if (directoryPath.startsWith(`${remotePath}/`)) this.directories.delete(directoryPath)
            }
            for (const filePath of this.files.keys()) {
              if (filePath.startsWith(`${remotePath}/`)) this.files.delete(filePath)
            }
          }
        },
        stat: async (remotePath: string) => {
          const content = this.files.get(remotePath)

          if (content !== undefined) {
            return {
              group: "aml",
              isDir: false,
              modTime: this.modifiedAt,
              mode: this.fileModes.get(remotePath) ?? "-rw-r--r--",
              modifiedAt: this.modifiedAt,
              name: path.posix.basename(remotePath),
              owner: "aml",
              path: remotePath,
              permissions: "0644",
              size: content.byteLength,
            }
          }

          if (this.directories.has(remotePath)) {
            return {
              group: "aml",
              isDir: true,
              modTime: this.modifiedAt,
              mode: "drwxr-xr-x",
              modifiedAt: this.modifiedAt,
              name: path.posix.basename(remotePath),
              owner: "aml",
              path: remotePath,
              permissions: "0755",
              size: 0,
            }
          }

          throw new NotFoundError(`missing remote path ${remotePath}`)
        },
        uploadFile: async (localPath: string) => {
          await cp(localPath, this.uploadedArchive)
        },
        writeBytes: async (remotePath: string, content: Uint8Array) => {
          this.files.set(remotePath, Buffer.from(content))
        },
      },
      id: "daytona-test",
      process: {
        run: async (
          command: ProcessCommand,
          options?: { cwd?: string; env?: Record<string, string>; executionTimeoutSeconds?: number }
        ) => {
          const argv = typeof command === "object" && "argv" in command && command.argv ? command.argv : []

          if (argv[3] === "aml-hydrate") {
            return {
              exitCode: 0,
              logs: [],
              output: "/home/aml/workspace\n",
              processId: "hydrate-1",
              reason: "exited",
              stderr: "",
              stdout: "/home/aml/workspace\n",
            }
          }

          if (argv[0] === "tar" && argv[1] === "-C") {
            await execFileAsync("tar", ["-C", this.remoteWorkspace, "-cf", this.#downloadArchive, "."])
            return {
              exitCode: 0,
              logs: [],
              output: "",
              processId: "reconcile-1",
              reason: "exited",
              stderr: "",
              stdout: "",
            }
          }

          this.commands.push({
            argv,
            ...(options?.cwd === undefined ? {} : { cwd: options.cwd }),
            ...(options?.env === undefined ? {} : { env: options.env }),
            ...(options?.executionTimeoutSeconds === undefined
              ? {}
              : { executionTimeoutSeconds: options.executionTimeoutSeconds }),
          })

          return {
            exitCode: 0,
            logs: [],
            output: "command output",
            processId: "run-1",
            reason: "exited",
            stderr: "command stderr",
            stdout: "command output",
          }
        },
        start: async (
          command: ProcessCommand,
          options?: { cwd?: string; env?: Record<string, string>; keepLogs?: string; stdin?: string }
        ) => {
          const argv = typeof command === "object" && "argv" in command && command.argv ? command.argv : []
          this.startedProcesses.push({
            argv,
            ...(options?.cwd === undefined ? {} : { cwd: options.cwd }),
            ...(options?.env === undefined ? {} : { env: options.env }),
            ...(options?.keepLogs === undefined ? {} : { keepLogs: options.keepLogs }),
            ...(options?.stdin === undefined ? {} : { stdin: options.stdin }),
          })

          const self = this
          const handle = {
            closeStdin: async () => {
              self.stdinClosedCount += 1
            },
            id: "proc-1",
            kill: async () => {
              self.#processKilled = true
            },
            sandboxId: "daytona-test",
            async *streamLogs(): AsyncIterable<StreamLogEvent> {
              await self.#processLogGate
              if (self.#processKilled) {
                yield { cursor: "2", result: { reason: "signaled", signal: "KILL" }, type: "state" }
                yield { cursor: "3", type: "eof" }
                return
              }
              yield {
                cursor: "1",
                frame: {
                  channel: "stdout",
                  cursor: "1",
                  data: Buffer.from("spawn output").toString("base64"),
                  timestampMs: 1,
                },
                type: "log",
              }
              yield {
                cursor: "2",
                frame: {
                  channel: "stderr",
                  cursor: "2",
                  data: Buffer.from("spawn error").toString("base64"),
                  timestampMs: 2,
                },
                type: "log",
              }
              yield { cursor: "3", result: { exitCode: 0, reason: "exited" }, type: "state" }
              yield { cursor: "4", type: "eof" }
            },
            wait: async () =>
              self.#processKilled ? { reason: "signaled", signal: "KILL" } : { exitCode: 0, reason: "exited" },
            writeStdin: async (data: Uint8Array) => {
              self.processInputs.push(Buffer.from(data).toString("utf8"))
            },
          } as unknown as ProcessHandle

          return handle
        },
      },
      state: "started",
      wait: async () => undefined,
    } as unknown as DaytonaSdkSandbox

    const v2 = {
      create: async (image?: string, options?: unknown) => {
        this.createCalls.push({ kind: "image", options, target: image })
        return sandbox
      },
      createFromBuild: async (builder: ImageBuilder, options?: unknown) => {
        this.createCalls.push({ kind: "build", options, target: builder })
        return sandbox
      },
      createFromSnapshot: async (snapshot: string, options?: unknown) => {
        this.createCalls.push({ kind: "snapshot", options, target: snapshot })
        return sandbox
      },
      delete: async () => {
        this.deleteCount += 1
      },
    }

    this.v2Client = v2 as unknown as DaytonaV2Client
    this.client = { v2: this.v2Client } as unknown as Daytona
  }

  static async create(): Promise<FakeDaytona> {
    const directory = await temporaryDirectory("aml-daytona-fake-")
    const fake = new FakeDaytona(directory)
    await mkdir(fake.remoteWorkspace, { recursive: true })
    return fake
  }

  pauseProcessLogs(): () => void {
    let release!: () => void
    this.#processLogGate = new Promise<void>(resolve => (release = resolve))
    return release
  }
}

async function readStream(stream: ReadableStream<Uint8Array>): Promise<string> {
  const chunks: Uint8Array[] = []
  for await (const chunk of stream) chunks.push(chunk)
  return Buffer.concat(chunks).toString("utf8")
}

function request(overrides: Partial<SandboxAcquireRequest> = {}): Readonly<SandboxAcquireRequest> {
  return Object.freeze({
    access: "read-write",
    cwd: "repository",
    evaluationId: "daytona-test",
    root: "repository",
    signal: new AbortController().signal,
    ...overrides,
  })
}

async function archiveFile(archive: string, file: string): Promise<string> {
  const directory = await temporaryDirectory("aml-daytona-archive-")
  await execFileAsync("tar", ["-C", directory, "-xf", archive])
  return await readFile(path.join(directory, file), "utf8")
}

async function temporaryDirectory(prefix: string): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), prefix))
  temporaryDirectories.push(directory)
  return directory
}
