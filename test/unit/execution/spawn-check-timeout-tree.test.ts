// A check that hangs is killed at its timeout together with its descendants: really on POSIX, and
// through taskkill with the Windows platform mocked, where a real tree cannot be built here.
import { EventEmitter } from "node:events"
import { PassThrough } from "node:stream"
import type { ChildProcess } from "node:child_process"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { ExecutionCapability } from "../../../src/execution/spawn-check.js"
import { spawnCheck, SIGKILL_GRACE_PERIOD_MS } from "../../../src/execution/spawn-check.js"
import type { CheckDefinition, PolicyResult, SyncSpawner } from "../../../src/types.js"
import { testEnv } from "../../helpers/test-env.js"
import { testSpawn } from "../../helpers/test-spawn.js"

const okPolicy = (): PolicyResult => ({ outcome: "pass", rationale: "ok" })

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe.skipIf(process.platform === "win32")("a timed-out check on POSIX", () => {
  it("is killed with a descendant it started", async () => {
    // The parent starts a grandchild, prints its pid and hangs; only a tree kill reaches the grandchild.
    const script = `
      const { spawn } = require("node:child_process")
      const g = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"])
      process.stdout.write("pid=" + g.pid + "\\n")
      setTimeout(() => {}, 30000)
    `
    // The timeout must outlast starting two node processes, or the parent dies before it starts the
    // grandchild: a loaded machine has taken longer than half a second to do it.
    const check: CheckDefinition = {
      run: [process.execPath, "-e", script],
      timeoutMs: 4000,
      policy: okPolicy,
    }
    const execution: ExecutionCapability = { spawn: testSpawn, env: testEnv, shell: false }
    const evidence = await spawnCheck("hang", check, undefined, new Set(), execution)
    expect(evidence.status).toBe("timed_out")
    const grandchild = Number(/pid=(\d+)/.exec(evidence.stdout)?.[1])
    expect(Number.isInteger(grandchild)).toBe(true)
    const deadline = Date.now() + 5000
    while (isAlive(grandchild) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    expect(isAlive(grandchild)).toBe(false)
  })
})

/** A child that never exits by itself and records what is done to it. */
function hangingChild(pid: number): ChildProcess & { readonly kills: (string | number)[] } {
  const child = new EventEmitter() as ChildProcess & { kills: (string | number)[] }
  child.kills = []
  Object.assign(child, { pid, stdout: new PassThrough(), stderr: new PassThrough() })
  child.kill = (signal?: NodeJS.Signals | number) => {
    child.kills.push(signal ?? "SIGTERM")
    return true
  }
  return child
}

function withPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, "platform", { value: platform, configurable: true })
}

describe("a timed-out check on Windows", () => {
  const original = Object.getOwnPropertyDescriptor(process, "platform")!
  afterEach(() => {
    Object.defineProperty(process, "platform", original)
    vi.useRealTimers()
  })

  async function run(killProcessTree: SyncSpawner | undefined): Promise<{
    child: ReturnType<typeof hangingChild>
    options: unknown[]
    done: Promise<string>
  }> {
    withPlatform("win32")
    const child = hangingChild(4242)
    const options: unknown[] = []
    const execution: ExecutionCapability = {
      spawn: (_command: string, _args: readonly string[], opts: unknown) => {
        options.push(opts)
        return child
      },
      env: testEnv,
      shell: false,
      ...(killProcessTree === undefined ? {} : { killProcessTree }),
    }
    const check: CheckDefinition = { run: ["hang"], timeoutMs: 1000, policy: okPolicy }
    const done = spawnCheck("hang", check, undefined, new Set(), execution).then((e) => e.status)
    return { child, options, done }
  }

  it("is killed through taskkill for its whole tree, without a process group", async () => {
    vi.useFakeTimers()
    const taskkill = vi.fn(() => ({ error: undefined }) as ReturnType<SyncSpawner>)
    const { child, options, done } = await run(taskkill)
    expect(options[0]).toMatchObject({ detached: false })
    await vi.advanceTimersByTimeAsync(999)
    expect(taskkill).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(taskkill).toHaveBeenCalledTimes(1)
    expect(taskkill).toHaveBeenCalledWith("taskkill", ["/pid", "4242", "/t", "/f"], {
      stdio: "ignore",
    })
    expect(child.kills).toEqual(["SIGTERM"])
    child.emit("close", null, "SIGTERM")
    expect(await done).toBe("timed_out")
  })

  it("kills the tree again if the check is still running after the grace period", async () => {
    vi.useFakeTimers()
    const taskkill = vi.fn(() => ({ error: undefined }) as ReturnType<SyncSpawner>)
    const { child, done } = await run(taskkill)
    await vi.advanceTimersByTimeAsync(1000)
    await vi.advanceTimersByTimeAsync(SIGKILL_GRACE_PERIOD_MS)
    expect(taskkill).toHaveBeenCalledTimes(2)
    expect(child.kills).toEqual(["SIGTERM", "SIGKILL"])
    child.emit("close", null, "SIGKILL")
    expect(await done).toBe("timed_out")
  })

  it("still ends the check itself when taskkill cannot start", async () => {
    vi.useFakeTimers()
    const broken = vi.fn(
      () => ({ error: new Error("spawn taskkill ENOENT") }) as ReturnType<SyncSpawner>,
    )
    const { child, done } = await run(broken)
    await vi.advanceTimersByTimeAsync(1000)
    expect(child.kills).toEqual(["SIGTERM"])
    child.emit("close", null, "SIGTERM")
    expect(await done).toBe("timed_out")
  })

  it("ends only the tracked process when no taskkill capability is supplied", async () => {
    vi.useFakeTimers()
    const { child, done } = await run(undefined)
    await vi.advanceTimersByTimeAsync(1000)
    expect(child.kills).toEqual(["SIGTERM"])
    child.emit("close", null, "SIGTERM")
    expect(await done).toBe("timed_out")
  })
})
