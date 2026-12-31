import { createReportFolderStep } from "../../../src/helpers/create-report-folder-step.js"
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { InvalidCheckConfigError } from "../../../src/errors.js"
import type { ActiveCheckHandle, ExecutionCapability } from "../../../src/execution/spawn-check.js"
import { spawnCheck } from "../../../src/execution/spawn-check.js"
import type { CheckDefinition, PolicyResult } from "../../../src/types.js"
import { testEnv } from "../../helpers/test-env.js"
import { testSpawn } from "../../helpers/test-spawn.js"

const okPolicy = (): PolicyResult => ({ outcome: "pass", rationale: "ok" })

/** The default execution capability for every spawnCheck() call in this file that isn't itself testing shell/env/spawn precedence: matches today's implicit defaults (shell: false). */
const execution: ExecutionCapability = { spawn: testSpawn, env: testEnv, shell: false }

/** Polls `predicate` until it's true or `deadlineMs` elapses, then throws. Used to observe `activeHandles` mid-flight, before a still-running spawnCheck() promise has settled. */
async function waitUntil(predicate: () => boolean, deadlineMs = 5000): Promise<void> {
  const deadline = Date.now() + deadlineMs
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error("waitUntil timed out")
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

describe("spawnCheck: the check's directory", () => {
  it("records the check's cwd on its evidence, where the command ran", async () => {
    const check: CheckDefinition = {
      run: [process.execPath, "-e", "process.stdout.write(process.cwd())"],
      cwd: "test",
      policy: okPolicy,
    }
    const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
    expect(evidence.cwd).toBe("test")
    expect(evidence.stdout).toBe(path.resolve("test"))
  })

  it("leaves cwd off the evidence of a check that sets none", async () => {
    const check: CheckDefinition = { run: [process.execPath, "-e", ""], policy: okPolicy }
    const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
    expect(Object.hasOwn(evidence, "cwd")).toBe(false)
  })
})

describe("spawnCheck: prepare", () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "rc-report-file-"))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })
  const write = "require('node:fs').writeFileSync('reports/deep/a.json', '[]')"
  const spawnIn = (cwd: string, reportFile?: string, signal?: AbortSignal) =>
    spawnCheck(
      "id",
      {
        run: [process.execPath, "-e", write],
        cwd,
        ...(reportFile === undefined ? {} : { prepare: createReportFolderStep(reportFile) }),
        policy: okPolicy,
      },
      signal,
      new Set(),
      execution,
    )

  it("exists before the command starts, on a clone that has none", async () => {
    expect((await spawnIn(dir)).exitCode).toBe(1)
    expect((await spawnIn(dir, "reports/deep/a.json")).exitCode).toBe(0)
    expect(readdirSync(path.join(dir, "reports/deep"))).toEqual(["a.json"])
    expect((await spawnIn(dir, "reports/deep/a.json")).exitCode).toBe(0)
  })

  it("is created when the check names no cwd", async () => {
    await createReportFolderStep(path.join(dir, "deep/a.json"))({ cwd: undefined })
    expect(readdirSync(dir)).toEqual(["deep"])
  })

  it("is not created for a check that never starts", async () => {
    expect((await spawnIn(dir, "reports/a.json", AbortSignal.abort())).status).toBe("aborted")
    expect(readdirSync(dir)).toEqual([])
  })

  it("is left to the command when a file is in the way", async () => {
    writeFileSync(path.join(dir, "reports"), "")
    const evidence = await spawnIn(dir, "reports/deep/a.json")
    expect(evidence).toMatchObject({ status: "completed", exitCode: 1 })
  })

  it.each([
    [() => Promise.reject(new Error("disk is full")), "prepare failed: disk is full"],
    [
      // An abort throws its reason as it was given, here a string.
      () => {
        AbortSignal.abort("no disk").throwIfAborted()
      },
      "prepare failed: no disk",
    ],
  ])("that fails keeps the command from starting, and says why", async (prepare, spawnError) => {
    const run = [process.execPath, "-e", "require('node:fs').writeFileSync('ran', '')"]
    const check = { run, cwd: dir, prepare, policy: okPolicy }
    const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
    expect(evidence).toMatchObject({ status: "spawn_error", exitCode: null, spawnError })
    expect(readdirSync(dir)).toEqual([])
  })

  it("stops the command when the run is aborted while it works", async () => {
    const controller = new AbortController()
    const seen: unknown[] = []
    const prepare = (context: unknown) => {
      seen.push(context)
      controller.abort()
    }
    const check = { run: [process.execPath, "-e", ""], prepare, policy: okPolicy }
    const evidence = await spawnCheck("id", check, controller.signal, new Set(), execution)
    expect([evidence.status, evidence.startedAt === "", seen]).toEqual([
      "aborted",
      false,
      [{ cwd: undefined }],
    ])
  })

  it("does not create a missing cwd", async () => {
    const missing = path.join(dir, "missing")
    expect((await spawnIn(missing, "reports/a.json")).status).toBe("spawn_error")
    expect(existsSync(missing)).toBe(false)
  })
})

describe("spawnCheck: command resolution", () => {
  it("array-form run is used as argv verbatim, without tokenization", async () => {
    const check: CheckDefinition = {
      run: [process.execPath, "-e", "process.stdout.write('ok')"],
      policy: okPolicy,
    }
    const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
    expect(evidence.command).toBe(process.execPath)
    expect(evidence.args).toEqual(["-e", "process.stdout.write('ok')"])
    expect(evidence.stdout).toBe("ok")
  })

  it("string-form run without shell is tokenized into a multi-character command, not destructured character by character", async () => {
    const check: CheckDefinition = { run: "node --version", policy: okPolicy }
    const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
    expect(evidence.command).toBe("node")
    expect(evidence.args).toEqual(["--version"])
  })

  it("rejects an empty run array with InvalidCheckConfigError", async () => {
    const check = { run: [], policy: okPolicy } as unknown as CheckDefinition
    try {
      await spawnCheck("id", check, undefined, new Set(), execution)
      expect.unreachable("expected spawnCheck to reject")
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidCheckConfigError)
      expect((error as InvalidCheckConfigError).message).toContain("run array must not be empty.")
    }
  })

  it("shell: true passes the whole run string to a real platform shell, with empty args", async () => {
    const check: CheckDefinition = {
      run: "echo shell-marker-a && echo shell-marker-b",
      shell: true,
      policy: okPolicy,
    }
    const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
    expect(evidence.command).toBe("echo shell-marker-a && echo shell-marker-b")
    expect(evidence.args).toEqual([])
    expect(evidence.status).toBe("completed")
    expect(evidence.stdout).toContain("shell-marker-a")
    expect(evidence.stdout).toContain("shell-marker-b")
  })
})

describe("spawnCheck: environment", () => {
  it("inherits process.env by default", async () => {
    process.env.SPAWN_CHECK_TEST_INHERITED = "inherited-value"
    try {
      const check: CheckDefinition = {
        run: [
          process.execPath,
          "-e",
          "process.stdout.write(process.env.SPAWN_CHECK_TEST_INHERITED ?? '<unset>')",
        ],
        policy: okPolicy,
      }
      const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
      expect(evidence.stdout).toBe("inherited-value")
    } finally {
      delete process.env.SPAWN_CHECK_TEST_INHERITED
    }
  })

  it("omits an env entry whose value is undefined, even when supplied via config.env directly (not just process.env's own coercion behavior)", async () => {
    // Regression coverage: buildEnv's `value !== undefined` guard isn't dead code kept only for
    // NodeJS.ProcessEnv's type. execution.env is a consumer-supplied value, not necessarily
    // process.env. Assigning undefined on process.env coerces it to the string "undefined". A plain
    // object literal can hold a real `undefined` value, and that reaches this guard. The per-value
    // check in validate-config.ts explicitly allows undefined here.
    const check: CheckDefinition = {
      run: [
        process.execPath,
        "-e",
        "process.stdout.write(('SPAWN_CHECK_TEST_UNDEFINED' in process.env) ? 'present' : 'absent')",
      ],
      policy: okPolicy,
    }
    const evidence = await spawnCheck("id", check, undefined, new Set(), {
      ...execution,
      env: { SPAWN_CHECK_TEST_UNDEFINED: undefined, SPAWN_CHECK_TEST_DEFINED: "value" },
    })
    expect(evidence.stdout).toBe("absent")
  })

  it("inheritEnv: false excludes process.env, even though check.env is still applied", async () => {
    process.env.SPAWN_CHECK_TEST_INHERITED = "inherited-value"
    try {
      const check: CheckDefinition = {
        run: [
          process.execPath,
          "-e",
          "process.stdout.write(`${process.env.SPAWN_CHECK_TEST_INHERITED ?? '<unset>'}/${process.env.SPAWN_CHECK_TEST_OWN ?? '<unset>'}`)",
        ],
        inheritEnv: false,
        env: { SPAWN_CHECK_TEST_OWN: "own-value" },
        policy: okPolicy,
      }
      const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
      expect(evidence.stdout).toBe("<unset>/own-value")
    } finally {
      delete process.env.SPAWN_CHECK_TEST_INHERITED
    }
  })

  it("check.env overlays and overrides an inherited value of the same name", async () => {
    process.env.SPAWN_CHECK_TEST_OVERLAY = "inherited-value"
    try {
      const check: CheckDefinition = {
        run: [
          process.execPath,
          "-e",
          "process.stdout.write(process.env.SPAWN_CHECK_TEST_OVERLAY ?? '<unset>')",
        ],
        env: { SPAWN_CHECK_TEST_OVERLAY: "overlaid-value" },
        policy: okPolicy,
      }
      const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
      expect(evidence.stdout).toBe("overlaid-value")
    } finally {
      delete process.env.SPAWN_CHECK_TEST_OVERLAY
    }
  })

  it("never copies an env value into any evidence field on a spawn failure (SECURITY.md: errors carry only ids and field names)", async () => {
    // The env is passed to the child, never read back into a message, code,
    // or evidence field by repo-contract itself. A spawn that fails outright
    // (ENOENT) is the one path that forwards a Node-produced string
    // (`error.message`) verbatim (that string names the command, never the
    // environment) so it's the sharpest place to assert the boundary holds.
    const secret = "s3cr3t-token-should-never-surface-a1b2c3"
    const check: CheckDefinition = {
      run: ["definitely-not-a-real-binary-xyz-env-leak"],
      inheritEnv: false,
      env: { SUPER_SECRET_TOKEN: secret },
      policy: okPolicy,
    }
    const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
    expect(evidence.status).toBe("spawn_error")
    expect(JSON.stringify(evidence)).not.toContain(secret)
    expect(evidence.spawnError ?? "").not.toContain(secret)
    expect(evidence.command).not.toContain(secret)
  })
})

describe("spawnCheck: already-aborted runSignal", () => {
  it("resolves immediately with well-formed, empty 'aborted' evidence, never spawning a process", async () => {
    const controller = new AbortController()
    controller.abort()
    const check: CheckDefinition = {
      run: [process.execPath, "-e", "process.stdout.write('should not run')"],
      policy: okPolicy,
    }
    const evidence = await spawnCheck("id", check, controller.signal, new Set(), execution)
    expect(evidence.status).toBe("aborted")
    expect(evidence.exitCode).toBeNull()
    expect(evidence.signal).toBeNull()
    expect(evidence.stdout).toBe("")
    expect(evidence.stderr).toBe("")
  })
})

describe("spawnCheck: timeoutMs firing with no runSignal at all", () => {
  it("terminates the process and resolves to 'timed_out' when runSignal is undefined", async () => {
    // Regression test for a combination never exercised before: a short timeoutMs firing while
    // runSignal is undefined, not merely unaborted. Every other "timed_out" coverage in this suite
    // (spawn-check.status.property test) supplies a not-yet-aborted AbortController as runSignal.
    // Every `runSignal: undefined` call in this file uses no timeout or one too long to fire
    // (30000ms). onEffectiveAbort's `runSignal?.aborted === true` check needs runSignal to be
    // undefined, not just falsy-aborted, to distinguish `?.` from a bare `.`. The
    // `[timeoutController.signal]` fallback array in composeSignals is used only when runSignal is
    // undefined. It needs a timeout that fires to prove it is still wired in.
    const check: CheckDefinition = {
      run: [process.execPath, "-e", "setTimeout(() => {}, 30000)"],
      timeoutMs: 100,
      policy: okPolicy,
    }
    const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
    expect(evidence.status).toBe("timed_out")
  })

  it("does not fire almost immediately for a timeoutMs above setTimeout's 32-bit limit (it is clamped)", async () => {
    // A 5e9 delay exceeds 2^31-1, so Node's setTimeout would truncate it to
    // ~1ms. The check would then be recorded 'timed_out' milliseconds after
    // spawn.
    const check: CheckDefinition = {
      run: [process.execPath, "-e", "process.stdout.write('done')"],
      timeoutMs: 5_000_000_000,
      policy: okPolicy,
    }
    const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
    expect(evidence.status).toBe("completed")
    expect(evidence.stdout).toBe("done")
  })
})

describe("spawnCheck: terminalEvidence timing", () => {
  it("durationMs is the real, small, non-negative elapsed time, not the sum of two timestamps", async () => {
    const check: CheckDefinition = {
      run: [process.execPath, "-e", "process.stdout.write('x')"],
      policy: okPolicy,
    }
    const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
    expect(evidence.durationMs).toBeGreaterThanOrEqual(0)
    expect(evidence.durationMs).toBeLessThan(10_000)
  })
})

describe("spawnCheck: spawn_error evidence", () => {
  it("records spawnError and spawnErrorCode for a nonexistent command", async () => {
    const check: CheckDefinition = {
      run: ["definitely-not-a-real-binary-xyz-spawn-check"],
      policy: okPolicy,
    }
    const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
    expect(evidence.status).toBe("spawn_error")
    expect(typeof evidence.spawnError).toBe("string")
    expect(evidence.spawnErrorCode).toBe("ENOENT")
  })

  it("never includes spawnError/spawnErrorCode keys at all for a normal completion", async () => {
    const check: CheckDefinition = {
      run: [process.execPath, "-e", "process.stdout.write('ok')"],
      policy: okPolicy,
    }
    const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
    expect("spawnError" in evidence).toBe(false)
    expect("spawnErrorCode" in evidence).toBe(false)
  })
})

describe("spawnCheck: stderr capture", () => {
  it("captures real stderr output, distinct from stdout", async () => {
    const check: CheckDefinition = {
      run: [process.execPath, "-e", "process.stderr.write('err-output')"],
      policy: okPolicy,
    }
    const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
    expect(evidence.stderr).toBe("err-output")
    expect(evidence.stdout).toBe("")
  })
})

describe("spawnCheck: bounded output capture", () => {
  const CAP_BYTES = 10 * 1024 * 1024
  // Comfortably larger than the cap, so truncation is unambiguous, but
  // still small enough to write and assert on in a unit test. The marker
  // text appended after truncation adds a small, fixed overhead beyond the
  // cap. So assertions below allow generous slack rather than an exact byte
  // count.
  const OVERAGE_BYTES = CAP_BYTES * 2

  it("truncates stdout that exceeds the captured-output cap instead of retaining it in full", async () => {
    const check: CheckDefinition = {
      run: [process.execPath, "-e", `process.stdout.write('a'.repeat(${String(OVERAGE_BYTES)}))`],
      policy: okPolicy,
    }
    const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
    expect(evidence.stdout.length).toBeGreaterThan(CAP_BYTES)
    expect(evidence.stdout.length).toBeLessThan(CAP_BYTES + 100)
    expect(evidence.stdout).toContain("...[output truncated at")
    // The process still ran to a real, normal completion: truncation
    // bounds only the retained text, it does not kill the child.
    expect(evidence.status).toBe("completed")
    expect(evidence.exitCode).toBe(0)
  })

  it("does not truncate output whose length lands exactly on the cap", async () => {
    const check: CheckDefinition = {
      run: [process.execPath, "-e", `process.stdout.write('a'.repeat(${String(CAP_BYTES)}))`],
      policy: okPolicy,
    }
    const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
    expect(evidence.stdout).toBe("a".repeat(CAP_BYTES))
    expect(evidence.stdout).not.toContain("truncated")
  })

  it("truncates output that is exactly one byte over the cap", async () => {
    const check: CheckDefinition = {
      run: [process.execPath, "-e", `process.stdout.write('a'.repeat(${String(CAP_BYTES + 1)}))`],
      policy: okPolicy,
    }
    const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
    expect(evidence.stdout).toContain("...[output truncated at")
  })

  it("truncates stderr independently of stdout", async () => {
    const check: CheckDefinition = {
      run: [
        process.execPath,
        "-e",
        `process.stderr.write('b'.repeat(${String(OVERAGE_BYTES)})); process.stdout.write('short')`,
      ],
      policy: okPolicy,
    }
    const evidence = await spawnCheck("id", check, undefined, new Set(), execution)
    expect(evidence.stderr.length).toBeGreaterThan(CAP_BYTES)
    expect(evidence.stderr.length).toBeLessThan(CAP_BYTES + 100)
    expect(evidence.stderr).toContain("...[output truncated at")
    expect(evidence.stdout).toBe("short")
  })
})

describe("spawnCheck: activeHandles registry and manual kill", () => {
  // POSIX-only. On Windows, cross-spawn routes a bare, non-existent command
  // through `cmd.exe /c ...`. So `child.pid` is the transient cmd.exe pid
  // rather than `undefined`. The handle is registered before cmd exits with
  // a "not recognized" code. Then cross-spawn synthesizes the ENOENT
  // `error` event, and cleanup() still deregisters the handle. The check's
  // resolved evidence is identical, but the "never assigned a pid"
  // invariant this test pins doesn't hold there.
  it.skipIf(process.platform === "win32")(
    "never registers a handle for a spawn that fails before ever getting a pid",
    async () => {
      const activeHandles = new Set<ActiveCheckHandle>()
      const check: CheckDefinition = {
        run: ["definitely-not-a-real-binary-xyz-spawn-check"],
        policy: okPolicy,
      }
      const promise = spawnCheck("id", check, undefined, activeHandles, execution)

      // Checked synchronously, before any "error"/"close" event has had a
      // chance to fire: a real ENOENT spawn never assigns child.pid at all
      // (confirmed empirically), so activeHandles must still be empty right
      // here; not just by the time cleanup() eventually runs.
      expect(activeHandles.size).toBe(0)

      await promise
      expect(activeHandles.size).toBe(0)
    },
  )

  it("registers a handle while the process is running and removes it once evidence resolves", async () => {
    const activeHandles = new Set<ActiveCheckHandle>()
    const check: CheckDefinition = {
      run: [process.execPath, "-e", "process.stdout.write('done')"],
      policy: okPolicy,
    }
    const promise = spawnCheck("id", check, undefined, activeHandles, execution)

    await waitUntil(() => activeHandles.size === 1)

    await promise

    expect(activeHandles.size).toBe(0)
  })

  it.skipIf(process.platform === "win32")(
    "calling a registered handle's kill() actually terminates the real process, resolving with status 'host_terminated'",
    async () => {
      const activeHandles = new Set<ActiveCheckHandle>()
      const check: CheckDefinition = {
        run: [process.execPath, "-e", "setTimeout(() => {}, 30000)"],
        policy: okPolicy,
      }
      const promise = spawnCheck("id", check, undefined, activeHandles, execution)

      await waitUntil(() => activeHandles.size === 1)
      const [handle] = activeHandles
      expect(handle).toBeDefined()

      handle?.kill("SIGTERM")

      const evidence = await promise

      // "host_terminated", not "signaled": ActiveCheckHandle.kill is repo-contract itself
      // requesting this signal (via run-checks.ts's host SIGINT/SIGTERM cleanup); "signaled" is
      // reserved for a signal repo-contract did NOT request. See CheckStatus's doc comment.
      expect(evidence.status).toBe("host_terminated")
      expect(evidence.exitCode).toBeNull()
      expect(evidence.signal).toBe("SIGTERM")
      expect(activeHandles.size).toBe(0)
    },
    10000,
  )

  it.skipIf(process.platform === "win32")(
    "reports 'host_terminated' (not 'aborted') when runSignal is aborted first and then handle.kill() is called: the real host-Ctrl+C ordering",
    async () => {
      // run-checks.ts's SIGINT/SIGTERM handler aborts hostAbortController
      // (composed into runSignal) BEFORE calling handle.kill(), so the
      // abort listener fires and sets terminationReason='aborted'. The close
      // status must still come out 'host_terminated', or every Ctrl+C-killed
      // check is indistinguishable from an options.signal cancellation.
      const controller = new AbortController()
      const activeHandles = new Set<ActiveCheckHandle>()
      const check: CheckDefinition = {
        run: [process.execPath, "-e", "setTimeout(() => {}, 30000)"],
        policy: okPolicy,
      }
      const promise = spawnCheck("id", check, controller.signal, activeHandles, execution)

      await waitUntil(() => activeHandles.size === 1)
      const [handle] = activeHandles

      controller.abort()
      handle?.kill("SIGTERM")

      const evidence = await promise
      expect(evidence.status).toBe("host_terminated")
    },
    10000,
  )

  it.skipIf(process.platform === "win32")(
    "escalates to SIGKILL if the process ignores SIGTERM, instead of hanging forever",
    async () => {
      const { existsSync, rmSync } = await import("node:fs")
      const { tmpdir } = await import("node:os")
      const path = await import("node:path")

      // Proves the child's SIGTERM handler is registered before this test
      // sends SIGTERM. Without this, `handle.kill("SIGTERM")` can race
      // ahead of the child's startup. It would hit the child while the
      // default (terminating) behavior is still in effect. The test would
      // then pass without exercising escalation.
      const readyFile = path.join(tmpdir(), `spawn-check-sigterm-ready-${String(process.pid)}`)
      rmSync(readyFile, { force: true })

      const activeHandles = new Set<ActiveCheckHandle>()
      const check: CheckDefinition = {
        run: [
          process.execPath,
          "-e",
          `require('fs').writeFileSync(${JSON.stringify(readyFile)}, ''); process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)`,
        ],
        policy: okPolicy,
      }
      const promise = spawnCheck("id", check, undefined, activeHandles, execution)

      await waitUntil(() => existsSync(readyFile))
      rmSync(readyFile, { force: true })
      const [handle] = activeHandles
      expect(handle).toBeDefined()

      handle?.kill("SIGTERM")

      // Resolves only once the SIGKILL escalation actually lands: a
      // SIGTERM-ignoring process would otherwise never emit "close" at all,
      // so this `await` itself is the assertion that escalation happened.
      const evidence = await promise

      expect(evidence.status).toBe("host_terminated")
      expect(evidence.signal).toBe("SIGKILL")
      expect(activeHandles.size).toBe(0)
    },
    10000,
  )

  it.skipIf(process.platform === "win32")(
    "a signal sent by something other than repo-contract itself resolves with status 'signaled', not 'host_terminated'",
    async () => {
      const { existsSync, readFileSync, rmSync } = await import("node:fs")
      const { tmpdir } = await import("node:os")
      const path = await import("node:path")

      // Distinct from the "manual kill()" test above: this signal is sent via a bare
      // process.kill(pid, ...) call, entirely bypassing ActiveCheckHandle/activeHandles;
      // simulating a genuinely external actor (another process, a human running `kill`), not
      // repo-contract's own host-SIGINT/SIGTERM cleanup. The child writes its own pid to a ready
      // file so this test can target it directly, the same readiness-signaling technique the
      // SIGKILL-escalation test above uses for the same "don't race the child's own startup"
      // reason.
      const readyFile = path.join(
        tmpdir(),
        `spawn-check-external-signal-ready-${String(process.pid)}`,
      )
      rmSync(readyFile, { force: true })

      const activeHandles = new Set<ActiveCheckHandle>()
      const check: CheckDefinition = {
        run: [
          process.execPath,
          "-e",
          `require('fs').writeFileSync(${JSON.stringify(readyFile)}, String(process.pid)); setInterval(() => {}, 1000)`,
        ],
        policy: okPolicy,
      }
      const promise = spawnCheck("id", check, undefined, activeHandles, execution)

      await waitUntil(() => existsSync(readyFile))
      const childPid = Number(readFileSync(readyFile, "utf8"))
      rmSync(readyFile, { force: true })
      expect(Number.isInteger(childPid)).toBe(true)

      process.kill(childPid, "SIGKILL")

      const evidence = await promise

      expect(evidence.status).toBe("signaled")
      expect(evidence.signal).toBe("SIGKILL")
      expect(activeHandles.size).toBe(0)
    },
    10000,
  )
})

describe("spawnCheck: cleanup clears the pending timeout", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  /**
   * What `clearTimeout` was given from this check's own timeout on. A child that another test left running may
   * settle during this one and clear its own handles, so calls before this check's are not counted.
   */
  async function clearedBy(check: CheckDefinition): Promise<unknown[]> {
    const set = vi.spyOn(global, "setTimeout")
    const cleared = vi.spyOn(global, "clearTimeout")
    await spawnCheck("id", check, undefined, new Set(), execution)
    const own = set.mock.calls.findIndex(([, delay]) => delay === check.timeoutMs)
    const handle: unknown = set.mock.results[own]?.value
    expect(handle).toBeDefined()
    const handles: unknown[] = cleared.mock.calls.map(([given]) => given)
    const first = handles.indexOf(handle)
    return first === -1 ? [] : ["own timeout", ...handles.slice(first + 1, first + 2)]
  }

  it("on normal completion", async () => {
    const check: CheckDefinition = {
      run: [process.execPath, "-e", "process.stdout.write('ok')"],
      timeoutMs: 30_017,
      policy: okPolicy,
    }
    // Both handles, one after the other: `timeoutHandle` (real, since timeoutMs is set) and `escalationHandle`
    // (undefined here, since no kill was ever issued). Checking only that `clearTimeout` ran would pass with
    // either call removed.
    expect(await clearedBy(check)).toEqual(["own timeout", undefined])
  })

  // POSIX-only: on Windows, cross-spawn's non-existent-command emulation drives
  // the child through `cmd.exe`, which produces both a real "close" event and a
  // synthesized ENOENT "error" event, so cleanup() (and with it clearTimeout)
  // runs twice. That double-cleanup is harmless (clearTimeout no-ops on an
  // already-cleared handle and the resolved evidence is unchanged) but the
  // exact call count this test pins is a POSIX single-event-path property.
  it.skipIf(process.platform === "win32")("on a spawn error", async () => {
    const check: CheckDefinition = {
      run: ["definitely-not-a-real-binary-xyz-spawn-check"],
      timeoutMs: 30_017,
      policy: okPolicy,
    }
    // Same reasoning as "on normal completion" above: see that test.
    expect(await clearedBy(check)).toEqual(["own timeout", undefined])
  })
})

describe("spawnCheck: disposes its composed abort signal", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("removes the listeners it added to runSignal once the check completes, via composeSignals's manual-fallback dispose", async () => {
    // Forces composeSignals's manual-composition fallback (see
    // src/execution/abort-signals.ts). Its dispose() has an observable
    // effect (removeEventListener) to assert on. The native AbortSignal.any
    // path's dispose is a documented no-op. AbortSignal.any is deleted
    // synchronously below, before spawnCheck's synchronous
    // composeSignals(...) call, and restored in `finally`.
    // composeSignals(...) runs before spawnCheck's first await. This
    // matches the helper in abort-signals.test.ts.
    const originalAny = Object.getOwnPropertyDescriptor(AbortSignal, "any")
    if (originalAny === undefined) throw new Error("AbortSignal.any is missing")
    const mutableAbortSignal = AbortSignal as unknown as Record<string, unknown>
    delete mutableAbortSignal.any
    try {
      const controller = new AbortController()
      const removeEventListenerSpy = vi.spyOn(controller.signal, "removeEventListener")
      const check: CheckDefinition = {
        run: [process.execPath, "-e", "process.stdout.write('ok')"],
        policy: okPolicy,
      }
      await spawnCheck("id", check, controller.signal, new Set(), execution)
      // The manual fallback's dispose removes exactly the one "abort"
      // listener composeSignals added to runSignal: if spawn-check.ts's
      // own disposeEffectiveSignal() call were ever deleted, this listener
      // would never be removed and this assertion would fail.
      expect(removeEventListenerSpy).toHaveBeenCalledWith("abort", expect.any(Function))
    } finally {
      Object.defineProperty(AbortSignal, "any", originalAny)
    }
  })
})
