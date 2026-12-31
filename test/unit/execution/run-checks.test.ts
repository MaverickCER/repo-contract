import { spawn, spawnSync } from "node:child_process"
import { getEventListeners } from "node:events"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { runChecks, SELF_TERMINATE_DELAY_MS } from "../../../src/execution/run-checks.js"
import type { ExecutionCapability } from "../../../src/execution/spawn-check.js"
import { SIGKILL_GRACE_PERIOD_MS } from "../../../src/execution/spawn-check.js"
import type { CheckSchema, PolicyResult } from "../../../src/types.js"
import { testEnv } from "../../helpers/test-env.js"
import { testSpawn } from "../../helpers/test-spawn.js"

const okPolicy = (): PolicyResult => ({ outcome: "pass", rationale: "ok" })
const here = path.dirname(fileURLToPath(import.meta.url))
const execution: ExecutionCapability = { spawn: testSpawn, env: testEnv, shell: false }

// The host-process SIGINT/SIGTERM cleanup path can only be exercised by sending
// a real signal to a real child process. Windows has no POSIX signal delivery.
// There, `child.kill("SIGINT")` ignores the name and abruptly terminates the
// child (TerminateProcess). So run-checks.ts's cooperative `process.once`
// handler never runs. These tests would have nothing to observe.
const itSkipOnWindows = it.skipIf(process.platform === "win32")

/**
 * Temporarily removes the native `AbortSignal.any` so a test can force `composeSignals`'s
 * manual-composition fallback path. There, `dispose()` has an observable effect (it removes an
 * "abort" listener) instead of being a no-op. Same technique as the helper of the same name in
 * abort-signals.test.ts, duplicated because that one is private to its test file.
 */
async function withoutNativeAbortSignalAny(run: () => Promise<void>): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/unbound-method -- reads and later restores a reference to a static function (not a `this`-using instance method); never called detached from AbortSignal.
  const original: typeof AbortSignal.any = AbortSignal.any
  const mutableAbortSignal = AbortSignal as unknown as Record<string, unknown>
  delete mutableAbortSignal.any
  try {
    await run()
  } finally {
    AbortSignal.any = original
  }
}

/**
 * Starts a TypeScript fixture as a real host process: plain `node` with tsx's loader, so a signal
 * sent to the returned child reaches the fixture itself. The tsx command line is a wrapper process
 * instead. On SIGINT it waits 30 ms for the inner process to acknowledge the signal, relays it,
 * waits 30 ms more, then sends SIGKILL. Under load that SIGKILL lands before the fixture's own
 * handler runs, so the cleanup under test never starts and a check process outlives it.
 *
 * @param fixture - absolute path of the fixture file
 * @param args - arguments passed to the fixture after its path
 * @returns the fixture's process, with stdout and stderr piped
 */
function spawnTsFixture(fixture: string, args: readonly string[]): ReturnType<typeof spawn> {
  const repoRoot = path.join(here, "..", "..", "..")
  return spawn(process.execPath, ["--import", "tsx", fixture, ...args], {
    cwd: repoRoot,
    stdio: ["ignore", "pipe", "pipe"],
  })
}

describe("runChecks", () => {
  it("returns an empty array for zero checks", async () => {
    const results = await runChecks({}, 4, execution, undefined)
    expect(results).toEqual([])
  })

  it("runs one check", async () => {
    const checks: CheckSchema = {
      a: { run: [process.execPath, "-e", "process.stdout.write('a')"], policy: okPolicy },
    }
    const results = await runChecks(checks, 4, execution, undefined)
    expect(results).toHaveLength(1)
    expect(results[0]?.[0]).toBe("a")
    expect(results[0]?.[2].stdout).toBe("a")
  })

  it("tells onEvidence about each check as it finishes, with that check's own evidence, once", async () => {
    // The slow check waits until the hook has seen the fast one, so the order never rests on timing.
    // A run that reports only at the end never writes the flag: the slow check then gives up after
    // 10 s and the order comes out wrong.
    const directory = mkdtempSync(path.join(os.tmpdir(), "rc-on-evidence-"))
    const flag = path.join(directory, "fast-reported")
    const waitForFlag = [
      "const fs = require('node:fs')",
      "const started = Date.now()",
      `const tick = () => fs.existsSync(${JSON.stringify(flag)}) || Date.now() - started > 10000`,
      "  ? process.stdout.write('slow') : setTimeout(tick, 20)",
      "tick()",
    ].join("\n")
    const checks: CheckSchema = {
      slow: { run: [process.execPath, "-e", waitForFlag], policy: okPolicy },
      fast: { run: [process.execPath, "-e", "process.stdout.write('fast')"], policy: okPolicy },
    }
    const seen: [string, string][] = []
    try {
      const results = await runChecks(checks, 4, execution, {
        onEvidence: (checkId, evidence) => {
          seen.push([checkId, evidence.stdout])
          if (checkId === "fast") writeFileSync(flag, "")
        },
      })
      // The fast check is reported before the slow one has finished, not after the whole run.
      expect(seen).toEqual([
        ["fast", "fast"],
        ["slow", "slow"],
      ])
      expect(results).toHaveLength(2)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it("gives an onEvidence hook its own copy: what it assigns does not reach what the run returns", async () => {
    const checks: CheckSchema = {
      a: { run: [process.execPath, "-e", "process.stdout.write('real')"], policy: okPolicy },
    }
    const results = await runChecks(checks, 4, execution, {
      onEvidence: (_id, evidence) => {
        ;(evidence as { stdout: string }).stdout = "changed by the hook"
      },
    })
    expect(results[0]?.[2].stdout).toBe("real")
  })

  it("is not changed by an async onEvidence hook that rejects", async () => {
    const seen: unknown[] = []
    const catcher = (reason: unknown): void => {
      seen.push(reason)
    }
    process.on("unhandledRejection", catcher)
    try {
      const checks: CheckSchema = {
        a: { run: [process.execPath, "-e", "process.stdout.write('a')"], policy: okPolicy },
      }
      const results = await runChecks(checks, 4, execution, {
        onEvidence: () => Promise.reject(new Error("a broken async reporter")),
      })
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(results).toHaveLength(1)
      expect(seen).toEqual([])
    } finally {
      process.off("unhandledRejection", catcher)
    }
  })

  it("is not changed by an onEvidence hook that throws", async () => {
    const checks: CheckSchema = {
      a: { run: [process.execPath, "-e", "process.stdout.write('a')"], policy: okPolicy },
      b: { run: [process.execPath, "-e", "process.stdout.write('b')"], policy: okPolicy },
    }
    const results = await runChecks(checks, 4, execution, {
      onEvidence: () => {
        throw new Error("a broken reporter")
      },
    })
    expect(results.map(([checkId, , evidence]) => [checkId, evidence.stdout])).toEqual([
      ["a", "a"],
      ["b", "b"],
    ])
  })

  it("runs many checks and returns every configured check id exactly once", async () => {
    const checks: CheckSchema = Object.fromEntries(
      Array.from({ length: 8 }, (_, i) => [
        `check-${String(i)}`,
        { run: [process.execPath, "-e", `process.stdout.write("${String(i)}")`], policy: okPolicy },
      ]),
    )
    const results = await runChecks(checks, 4, execution, undefined)
    expect(results.map(([checkId]) => checkId).sort()).toEqual(
      Array.from({ length: 8 }, (_, i) => `check-${String(i)}`).sort(),
    )
  })

  it("one failing check does not affect another check's own evidence", async () => {
    const checks: CheckSchema = {
      ok: { run: [process.execPath, "-e", "process.stdout.write('fine')"], policy: okPolicy },
      broken: { run: ["definitely-not-a-real-binary-xyz"], policy: okPolicy },
    }
    const results = await runChecks(checks, 4, execution, undefined)
    const byId = Object.fromEntries(results.map(([checkId, , evidence]) => [checkId, evidence]))
    expect(byId.ok?.status).toBe("completed")
    expect(byId.ok?.stdout).toBe("fine")
    expect(byId.broken?.status).toBe("spawn_error")
  })

  it("respects the configured concurrency limit across the whole fan-out", async () => {
    const checks: CheckSchema = Object.fromEntries(
      Array.from({ length: 6 }, (_, i) => [
        `c${String(i)}`,
        { run: [process.execPath, "-e", "setTimeout(() => {}, 50)"], policy: okPolicy },
      ]),
    )
    // Process-level parallelism is measured directly in concurrency-pool.test.ts;
    // policies run in their own strictly-phased stage (specs/execution.md), never
    // concurrently with execution, so a counter in the policy callback would
    // only ever see 1. This test's job is that the whole fan-out still
    // completes correctly under a real concurrency cap.
    const results = await runChecks(checks, 2, execution, undefined)
    expect(results).toHaveLength(6)
    expect(results.every(([, , evidence]) => evidence.status === "completed")).toBe(true)
  })

  it("does not start a dependent check's process until its dependency has settled: real subprocesses, real timestamps", async () => {
    const checks: CheckSchema = {
      a: {
        run: [process.execPath, "-e", "setTimeout(() => { process.stdout.write('a') }, 150)"],
        policy: okPolicy,
      },
      b: {
        run: [process.execPath, "-e", "process.stdout.write('b')"],
        dependsOn: ["a"],
        policy: okPolicy,
      },
    }
    const results = await runChecks(checks, 4, execution, undefined)
    const byId = Object.fromEntries(results.map(([checkId, , evidence]) => [checkId, evidence]))

    expect(byId.a?.stdout).toBe("a")
    expect(byId.b?.stdout).toBe("b")
    // `b`'s process must not have been spawned until `a`'s had settled. The
    // proof is `a`'s and `b`'s independently captured startedAt/completedAt
    // timestamps, not an artificial delay.
    expect(new Date(byId.b!.startedAt).getTime()).toBeGreaterThanOrEqual(
      new Date(byId.a!.completedAt).getTime(),
    )
  })

  it("a diamond dependency shape: D starts only after both B and C have settled", async () => {
    const checks: CheckSchema = {
      a: { run: [process.execPath, "-e", "process.stdout.write('a')"], policy: okPolicy },
      b: {
        run: [process.execPath, "-e", "setTimeout(() => { process.stdout.write('b') }, 50)"],
        dependsOn: ["a"],
        policy: okPolicy,
      },
      c: {
        run: [process.execPath, "-e", "setTimeout(() => { process.stdout.write('c') }, 150)"],
        dependsOn: ["a"],
        policy: okPolicy,
      },
      d: {
        run: [process.execPath, "-e", "process.stdout.write('d')"],
        dependsOn: ["b", "c"],
        policy: okPolicy,
      },
    }
    const results = await runChecks(checks, 4, execution, undefined)
    const byId = Object.fromEntries(results.map(([checkId, , evidence]) => [checkId, evidence]))

    const dStart = new Date(byId.d!.startedAt).getTime()
    expect(dStart).toBeGreaterThanOrEqual(new Date(byId.b!.completedAt).getTime())
    // `c` is deliberately the slower of the two. That proves `d` waited for
    // *both*, not just whichever settled first.
    expect(dStart).toBeGreaterThanOrEqual(new Date(byId.c!.completedAt).getTime())
    expect(new Date(byId.b!.startedAt).getTime()).toBeGreaterThanOrEqual(
      new Date(byId.a!.completedAt).getTime(),
    )
    expect(new Date(byId.c!.startedAt).getTime()).toBeGreaterThanOrEqual(
      new Date(byId.a!.completedAt).getTime(),
    )
  })

  it("still respects the concurrency cap once many dependents become ready together", async () => {
    // `runChecks` never invokes a check's policy; that is a separate, later
    // phase (see run-policies.ts). So concurrency here can't be observed
    // via a policy callback, as it could at the run-repo-contract.ts level.
    // dependency-scheduler.test.ts's fan-out test already proves the
    // scheduler's concurrency enforcement, with in-worker tracking. This
    // test's job is narrower. A fan-out of dependents, more than the
    // concurrency cap, must still complete once unblocked together. It runs
    // through the real runChecks/spawnCheck path, not a synthetic worker.
    // The "respects the configured concurrency limit" test takes the same
    // approach for the no-dependency case.
    const checks: CheckSchema = {
      root: { run: [process.execPath, "-e", "process.stdout.write('root')"], policy: okPolicy },
      ...Object.fromEntries(
        Array.from({ length: 4 }, (_, i) => [
          `dep-${String(i)}`,
          {
            run: [process.execPath, "-e", "setTimeout(() => {}, 30)"],
            dependsOn: ["root"],
            policy: okPolicy,
          },
        ]),
      ),
    }
    const results = await runChecks(checks, 2, execution, undefined)
    expect(results).toHaveLength(5)
    expect(results.every(([, , evidence]) => evidence.status === "completed")).toBe(true)
  })

  it("an isolated check does not start until every other check in the run has settled, even with no declared dependsOn", async () => {
    const checks: CheckSchema = {
      a: {
        run: [process.execPath, "-e", "setTimeout(() => { process.stdout.write('a') }, 150)"],
        policy: okPolicy,
      },
      b: {
        run: [process.execPath, "-e", "process.stdout.write('b')"],
        policy: okPolicy,
      },
      solo: {
        run: [process.execPath, "-e", "process.stdout.write('solo')"],
        isolated: true,
        policy: okPolicy,
      },
    }
    const results = await runChecks(checks, 4, execution, undefined)
    const byId = Object.fromEntries(results.map(([checkId, , evidence]) => [checkId, evidence]))

    expect(byId.solo?.stdout).toBe("solo")
    const soloStart = new Date(byId.solo!.startedAt).getTime()
    expect(soloStart).toBeGreaterThanOrEqual(new Date(byId.a!.completedAt).getTime())
    expect(soloStart).toBeGreaterThanOrEqual(new Date(byId.b!.completedAt).getTime())
  })

  it("two non-isolated checks are unaffected by a sibling's isolated flag: neither waits on the other", async () => {
    const checks: CheckSchema = {
      a: {
        run: [process.execPath, "-e", "setTimeout(() => { process.stdout.write('a') }, 100)"],
        policy: okPolicy,
      },
      b: {
        run: [process.execPath, "-e", "setTimeout(() => { process.stdout.write('b') }, 100)"],
        policy: okPolicy,
      },
      solo: {
        run: [process.execPath, "-e", "process.stdout.write('solo')"],
        isolated: true,
        policy: okPolicy,
      },
    }
    const results = await runChecks(checks, 4, execution, undefined)
    const byId = Object.fromEntries(results.map(([checkId, , evidence]) => [checkId, evidence]))

    // `b` must have started before `a` completed. That proves the isolated
    // sibling's implicit "depends on everyone else" edges are
    // one-directional. They never leak a reverse constraint onto the
    // non-isolated checks.
    expect(new Date(byId.b!.startedAt).getTime()).toBeLessThan(
      new Date(byId.a!.completedAt).getTime(),
    )
  })

  it("two isolated checks in the same run are sequential relative to each other, and both wait for the earlier plain check", async () => {
    const checks: CheckSchema = {
      a: {
        run: [process.execPath, "-e", "setTimeout(() => { process.stdout.write('a') }, 150)"],
        policy: okPolicy,
      },
      slowSolo: {
        run: [process.execPath, "-e", "setTimeout(() => { process.stdout.write('slow') }, 150)"],
        isolated: true,
        policy: okPolicy,
      },
      fastSolo: {
        run: [process.execPath, "-e", "process.stdout.write('fast')"],
        isolated: true,
        policy: okPolicy,
      },
    }
    const results = await runChecks(checks, 4, execution, undefined)
    const byId = Object.fromEntries(results.map(([checkId, , evidence]) => [checkId, evidence]))

    // Both isolated checks wait for the earlier-declared plain check "a".
    expect(new Date(byId.slowSolo!.startedAt).getTime()).toBeGreaterThanOrEqual(
      new Date(byId.a!.completedAt).getTime(),
    )
    expect(new Date(byId.fastSolo!.startedAt).getTime()).toBeGreaterThanOrEqual(
      new Date(byId.a!.completedAt).getTime(),
    )
    // `fastSolo`, declared after `slowSolo`, waits for it to fully complete before starting. An
    // isolated check is a full barrier at its declared position. It waits for *every* check
    // declared earlier, isolated or not (see specs/execution.md). Two isolated checks are therefore always
    // sequential relative to each other now. In the old position-independent model, neither waited
    // for the other.
    expect(new Date(byId.fastSolo!.startedAt).getTime()).toBeGreaterThanOrEqual(
      new Date(byId.slowSolo!.completedAt).getTime(),
    )
  })

  it("a plain check declared after an isolated one waits for it to fully complete before starting", async () => {
    const checks: CheckSchema = {
      barrier: {
        run: [process.execPath, "-e", "setTimeout(() => { process.stdout.write('barrier') }, 150)"],
        isolated: true,
        policy: okPolicy,
      },
      reader: {
        run: [process.execPath, "-e", "process.stdout.write('reader')"],
        policy: okPolicy,
      },
    }
    const results = await runChecks(checks, 4, execution, undefined)
    const byId = Object.fromEntries(results.map(([checkId, , evidence]) => [checkId, evidence]))

    // "reader" is a plain (non-isolated) check declared *after* the isolated "barrier". It must not
    // start until "barrier" has fully completed. This exercises dependencyIndexesFor's
    // isolatedIndexes/earlierIsolated edge for a non-isolated check. An isolated check's
    // "everything declared earlier" edge is different; the sequential-isolated-checks test above
    // covers it.
    expect(new Date(byId.reader!.startedAt).getTime()).toBeGreaterThanOrEqual(
      new Date(byId.barrier!.completedAt).getTime(),
    )
  })

  it("options.checks requesting only the isolated check does not pull in unrelated checks", async () => {
    const checks: CheckSchema = {
      solo: {
        run: [process.execPath, "-e", "process.stdout.write('solo')"],
        isolated: true,
        policy: okPolicy,
      },
      unrelated: {
        run: [process.execPath, "-e", "process.stdout.write('should not run')"],
        policy: okPolicy,
      },
    }
    const results = await runChecks(checks, 4, execution, { checks: ["solo"] })
    expect(results.map(([checkId]) => checkId)).toEqual(["solo"])
  })

  it("a dependent blocked on an in-flight dependency when the run aborts gets well-formed aborted evidence and never spawns", async () => {
    const controller = new AbortController()
    const checks: CheckSchema = {
      a: { run: [process.execPath, "-e", "setTimeout(() => {}, 30000)"], policy: okPolicy },
      b: {
        run: [process.execPath, "-e", "process.stdout.write('should not run')"],
        dependsOn: ["a"],
        policy: okPolicy,
      },
    }
    const promise = runChecks(checks, 4, execution, { signal: controller.signal })
    setTimeout(() => {
      controller.abort("cancelled")
    }, 100)

    const results = await promise
    const byId = Object.fromEntries(results.map(([checkId, , evidence]) => [checkId, evidence]))

    expect(byId.a?.status).toBe("aborted")
    expect(byId.b?.status).toBe("aborted")
    expect(byId.b?.exitCode).toBeNull()
    expect(byId.b?.signal).toBeNull()
    expect(byId.b?.stdout).toBe("")
  })

  it("a global AbortSignal fired mid-run gives every check well-formed evidence: in-flight checks are aborted, and checks still queued behind the concurrency limit never spawn", async () => {
    const controller = new AbortController()
    const checks: CheckSchema = {
      // Long-running, will be in-flight when we abort.
      inFlight: {
        run: [process.execPath, "-e", "setTimeout(() => {}, 30000)"],
        policy: okPolicy,
      },
      // With concurrency: 1, this one is still queued when we abort and
      // should never spawn at all.
      queued: {
        run: [process.execPath, "-e", "process.stdout.write('should not run')"],
        policy: okPolicy,
      },
    }
    const promise = runChecks(checks, 1, execution, { signal: controller.signal })
    setTimeout(() => {
      controller.abort("cancelled")
    }, 100)

    const results = await promise
    const byId = Object.fromEntries(results.map(([checkId, , evidence]) => [checkId, evidence]))

    expect(byId.inFlight?.status).toBe("aborted")
    expect(byId.queued?.status).toBe("aborted")
    expect(byId.queued?.exitCode).toBeNull()
    expect(byId.queued?.signal).toBeNull()
    expect(byId.queued?.stdout).toBe("")
  })

  it("disposes the composed run signal once the run completes, releasing the fallback listener it attached to a supplied options.signal", async () => {
    // Regression test for the composed runSignal's cleanup. `dispose()` is a no-op on the native
    // AbortSignal.any path (per composeSignals's doc comment). So this must force the
    // manual-composition fallback for (not) calling `dispose()` to be observable. Otherwise this
    // couldn't distinguish "disposeRunSignal() runs" from "it doesn't".
    await withoutNativeAbortSignalAny(async () => {
      const controller = new AbortController()
      const checks: CheckSchema = {
        a: { run: [process.execPath, "-e", "process.exit(0)"], policy: okPolicy },
      }
      await runChecks(checks, 4, execution, { signal: controller.signal })

      // composeSignals' manual fallback attaches an "abort" listener to every input signal,
      // including this externally supplied one. runChecks must remove it once the run completes.
      // Otherwise every run would leak a permanent listener onto a caller-owned, potentially
      // long-lived AbortSignal.
      expect(getEventListeners(controller.signal, "abort")).toHaveLength(0)
    })
  })

  it("installs a SIGINT/SIGTERM handler while a check is in flight and removes it once the run completes", async () => {
    const sigintBefore = process.listenerCount("SIGINT")
    const sigtermBefore = process.listenerCount("SIGTERM")

    const checks: CheckSchema = {
      a: { run: [process.execPath, "-e", "setTimeout(() => {}, 100)"], policy: okPolicy },
    }
    const promise = runChecks(checks, 4, execution, undefined)

    // Poll briefly rather than asserting immediately. The handler is
    // installed synchronously before the check's process spawns. We still
    // yield at least one tick to be safe against scheduling.
    const deadline = Date.now() + 2000
    while (process.listenerCount("SIGINT") === sigintBefore && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    expect(process.listenerCount("SIGINT")).toBe(sigintBefore + 1)
    expect(process.listenerCount("SIGTERM")).toBe(sigtermBefore + 1)

    await promise

    expect(process.listenerCount("SIGINT")).toBe(sigintBefore)
    expect(process.listenerCount("SIGTERM")).toBe(sigtermBefore)
  })

  it("selecting a subset via options.checks pulls in only that check's own transitive dependencies, not unrelated checks", async () => {
    const checks: CheckSchema = {
      a: { run: [process.execPath, "-e", "process.stdout.write('a')"], policy: okPolicy },
      b: {
        run: [process.execPath, "-e", "process.stdout.write('b')"],
        dependsOn: ["a"],
        policy: okPolicy,
      },
      unrelated: {
        run: [process.execPath, "-e", "process.stdout.write('should not run')"],
        policy: okPolicy,
      },
    }
    const results = await runChecks(checks, 4, execution, { checks: ["b"] })
    expect(results.map(([checkId]) => checkId).sort()).toEqual(["a", "b"])
  })

  it("a dependency shared by more than one requested check is still only resolved (and run) once", async () => {
    const checks: CheckSchema = {
      shared: {
        run: [process.execPath, "-e", "process.stdout.write('shared')"],
        policy: okPolicy,
      },
      b: { run: [process.execPath, "-e", ""], dependsOn: ["shared"], policy: okPolicy },
      c: { run: [process.execPath, "-e", ""], dependsOn: ["shared"], policy: okPolicy },
    }
    const results = await runChecks(checks, 4, execution, { checks: ["b", "c"] })
    expect(results.map(([checkId]) => checkId).sort()).toEqual(["b", "c", "shared"])
  })

  it("throws for a requested check id that does not exist in the configured checks", async () => {
    const checks: CheckSchema = {
      a: { run: [process.execPath, "-e", ""], policy: okPolicy },
    }
    const error = await runChecks(checks, 4, execution, { checks: ["nonexistent"] }).then(
      () => undefined,
      (thrown: unknown) => thrown,
    )
    expect(error).toBeInstanceOf(Error)
    expect(error instanceof Error ? error.message : error).toMatch(
      /options\.checks names "nonexistent"/,
    )
  })

  it("throws when a requested subset's dependsOn forms a cycle, for a caller that bypasses validateRepoContractConfig", async () => {
    // `runChecks` is called directly here, skipping the validateRepoContractConfig pass. That pass
    // normally rejects a forward-referencing dependsOn before this point, and so any cyclic one.
    // This exercises a caller that reaches runChecks without going through runRepoContract first,
    // e.g. a future internal refactor or a test. resolveCheckDependencies no longer guards against
    // a cycle, since the normal path makes one unreachable (see its doc comment). The graph
    // scheduler's stall detection is what catches it here.
    const checks: CheckSchema = {
      a: { run: [process.execPath, "-e", ""], dependsOn: ["b"], policy: okPolicy },
      b: { run: [process.execPath, "-e", ""], dependsOn: ["a"], policy: okPolicy },
    }
    const error = await runChecks(checks, 4, execution, { checks: ["a"] }).then(
      () => undefined,
      (thrown: unknown) => thrown,
    )
    expect(error).toBeInstanceOf(Error)
    expect(error instanceof Error ? error.message : error).toMatch(
      /stalled before starting\. The dependency graph passed in is not acyclic/,
    )
  })

  itSkipOnWindows(
    "SIGINT while checks are in flight kills every spawned process tree before the host process exits",
    async () => {
      // Runs run-checks.ts inside a child Node process, with tsx's loader so the
      // fixture can import the TypeScript source with no build step. The test
      // sends that child a SIGINT and asserts the grandchild check process it
      // spawned is also gone. Vitest's process is the host for every other
      // test here. So this is the only way to exercise "the *host* process
      // receiving SIGINT".
      const fixture = path.join(here, "fixtures", "sigint-cleanup.ts")
      const pidFilePath = path.join(
        os.tmpdir(),
        `repo-contract-sigint-test-${String(process.pid)}-${String(Date.now())}.pid`,
      )
      const child = spawnTsFixture(fixture, [pidFilePath])

      try {
        const grandchildPid = await new Promise<number>((resolve, reject) => {
          const deadline = Date.now() + 10000
          const poll = (): void => {
            if (existsSync(pidFilePath)) {
              resolve(Number(readFileSync(pidFilePath, "utf8")))
              return
            }
            if (Date.now() > deadline) {
              reject(new Error("timed out waiting for the fixture's pid file"))
              return
            }
            setTimeout(poll, 50)
          }
          poll()
        })
        expect(Number.isInteger(grandchildPid)).toBe(true)

        child.kill("SIGINT")

        const exitCode = await new Promise<number | null>((resolve) => {
          child.once("exit", (code) => {
            resolve(code)
          })
        })

        // Cheap probe: does *any* process hold this pid right now.
        const pidResolves = (pid: number): boolean => {
          try {
            process.kill(pid, 0)
            return true
          } catch {
            return false
          }
        }
        // `pidResolves` alone is not enough for the final assertion. Under the heavy concurrent
        // load of this suite on CI (macOS runners especially), a pid can be recycled within
        // seconds. Once the fixture's grandchild is gone, its pid can already belong to an
        // unrelated process. Only a surviving grandchild whose argv still carries the unique
        // per-run `pidFilePath` is a killTree failure. `ps -ww` (no command-column truncation,
        // honoured by both BSD/macOS and GNU ps) is POSIX; this test skips on Windows.
        const ourGrandchildIsAlive = (pid: number): boolean => {
          if (!pidResolves(pid)) return false
          const probe = spawnSync("ps", ["-ww", "-p", String(pid), "-o", "args="], {
            encoding: "utf8",
          })
          return probe.status === 0 && probe.stdout.includes(pidFilePath)
        }
        // A generous deadline. Heavy concurrent load can delay the host fixture's
        // SIGKILL-escalation timer (spawn-check.ts's killWithEscalation). An example is this suite
        // running alongside Stryker's worker processes in the self-hosting `npm run contract`. That
        // is contention, not a logic bug in killTree, so the fix is patience here, not a tighter
        // deadline.
        const deadline = Date.now() + 15000
        while (pidResolves(grandchildPid) && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 50))
        }

        expect(ourGrandchildIsAlive(grandchildPid)).toBe(false)
        expect(exitCode).not.toBe(0)
      } finally {
        rmSync(pidFilePath, { force: true })
      }
    },
    30000,
  )

  itSkipOnWindows(
    "does not spawn a check still queued behind the concurrency limit once SIGINT cleanup has begun",
    async () => {
      // Regression test. installTerminationHandlers' handler used to kill only the checks active
      // when the signal arrived, then remove its listeners at once. Nothing then supervised a check
      // that the concurrency pool/scheduler launched *afterward*, once the killed check's slot
      // freed. With concurrency: 1 and two checks declared, `second` can only start once `first`'s
      // slot frees. That is the window this test exercises.
      const fixture = path.join(here, "fixtures", "sigint-cleanup-queued.ts")
      const runId = `${String(process.pid)}-${String(Date.now())}`
      const pidFilePath = path.join(os.tmpdir(), `repo-contract-sigint-queued-pid-${runId}`)
      const queuedMarkerPath = path.join(os.tmpdir(), `repo-contract-sigint-queued-marker-${runId}`)
      const child = spawnTsFixture(fixture, [pidFilePath, queuedMarkerPath])

      try {
        const firstPid = await new Promise<number>((resolve, reject) => {
          const deadline = Date.now() + 10000
          const poll = (): void => {
            if (existsSync(pidFilePath)) {
              resolve(Number(readFileSync(pidFilePath, "utf8")))
              return
            }
            if (Date.now() > deadline) {
              reject(new Error("timed out waiting for the fixture's pid file"))
              return
            }
            setTimeout(poll, 50)
          }
          poll()
        })
        expect(Number.isInteger(firstPid)).toBe(true)

        child.kill("SIGINT")

        await new Promise<number | null>((resolve) => {
          child.once("exit", (code) => {
            resolve(code)
          })
        })

        // The host process has now fully exited (including its own
        // SELF_TERMINATE_DELAY_MS wait): `second` had every opportunity to spawn and write its
        // marker file if the queued-check bug were still present.
        expect(existsSync(queuedMarkerPath)).toBe(false)
      } finally {
        rmSync(pidFilePath, { force: true })
        rmSync(queuedMarkerPath, { force: true })
      }
    },
    30000,
  )
})

describe("SELF_TERMINATE_DELAY_MS", () => {
  it("is SIGKILL_GRACE_PERIOD_MS plus a 250ms margin, not equal to or less than it", () => {
    // Pins the real values the self-terminate timer in the SIGINT/SIGTERM
    // handler (installTerminationHandlers) depends on, not a re-derivation of
    // the same expression. So a regression that shrinks or removes the margin
    // (e.g. `- 250` instead of `+ 250`) fails here. The handler body is only
    // testable end-to-end with a real signal sent to a child process (see the
    // "SIGINT while checks are in flight" test above). That test cannot tell
    // this constant's exact value from a nearby one, so this one checks it.
    expect(SELF_TERMINATE_DELAY_MS).toBe(2250)
    expect(SIGKILL_GRACE_PERIOD_MS).toBe(2000)
    expect(SELF_TERMINATE_DELAY_MS).toBeGreaterThan(SIGKILL_GRACE_PERIOD_MS)
  })
})

describe("runChecks fail-fast", () => {
  const exits = (code: number, marker: string): string[] => [
    process.execPath,
    "-e",
    `process.stdout.write(${JSON.stringify(marker)}); process.exitCode = ${String(code)}`,
  ]
  const schema = (cheapCode: number): CheckSchema => ({
    lint: { run: exits(cheapCode, "lint"), policy: okPolicy },
    tests: { run: exits(0, "tests"), dependsOn: ["lint"], expensive: true, policy: okPolicy },
  })
  const byId = (results: Awaited<ReturnType<typeof runChecks>>, id: string) =>
    results.find(([checkId]) => checkId === id)?.[2]

  it("runs every check by default, so a run reports every problem", async () => {
    const results = await runChecks(schema(1), 4, execution, undefined)
    expect(byId(results, "tests")?.status).toBe("completed")
    expect(byId(results, "tests")?.stdout).toBe("tests")
    expect(byId(results, "tests")).not.toHaveProperty("skipReason")
  })

  it("does not skip anything when fail-fast is explicitly off", async () => {
    const results = await runChecks(schema(1), 4, execution, { failFast: false })
    expect(byId(results, "tests")?.status).toBe("completed")
  })

  it("skips an expensive check without spawning it once a cheap check has failed", async () => {
    const seen: string[] = []
    const results = await runChecks(schema(1), 4, execution, {
      failFast: true,
      onEvidence: (id, evidence) => {
        seen.push(`${id}:${evidence.status}`)
      },
    })
    const skipped = byId(results, "tests")
    expect(skipped).toMatchObject({
      status: "aborted",
      skipReason: "fail-fast",
      exitCode: null,
      signal: null,
      stdout: "",
      stderr: "",
      command: process.execPath,
    })
    expect(skipped?.args).toEqual(exits(0, "tests").slice(1))
    expect(byId(results, "lint")?.status).toBe("completed")
    expect(seen).toEqual(["lint:completed", "tests:aborted"])
  })

  it("runs the expensive check when every cheap check passed", async () => {
    const results = await runChecks(schema(0), 4, execution, { failFast: true })
    expect(byId(results, "tests")?.status).toBe("completed")
    expect(byId(results, "tests")?.stdout).toBe("tests")
  })

  it("counts a cheap check that did not finish as a failure", async () => {
    const checks: CheckSchema = {
      lint: {
        run: [process.execPath, "-e", "setTimeout(() => {}, 5000)"],
        timeoutMs: 100,
        policy: okPolicy,
      },
      tests: { run: exits(0, "tests"), dependsOn: ["lint"], expensive: true, policy: okPolicy },
    }
    const results = await runChecks(checks, 4, execution, { failFast: true })
    expect(byId(results, "lint")?.status).toBe("timed_out")
    expect(byId(results, "tests")).toMatchObject({ status: "aborted", skipReason: "fail-fast" })
  })

  it("is not triggered by an expensive check failing: its siblings still run", async () => {
    const checks: CheckSchema = {
      first: { run: exits(1, "first"), expensive: true, policy: okPolicy },
      second: { run: exits(0, "second"), dependsOn: ["first"], expensive: true, policy: okPolicy },
    }
    const results = await runChecks(checks, 4, execution, { failFast: true })
    expect(byId(results, "second")?.status).toBe("completed")
  })

  it("never skips a cheap check, even after another cheap check failed", async () => {
    const checks: CheckSchema = {
      lint: { run: exits(1, "lint"), policy: okPolicy },
      format: { run: exits(0, "format"), dependsOn: ["lint"], policy: okPolicy },
    }
    const results = await runChecks(checks, 4, execution, { failFast: true })
    expect(byId(results, "format")?.status).toBe("completed")
  })

  it("treats a check declared expensive: false as cheap", async () => {
    const checks: CheckSchema = {
      lint: { run: exits(1, "lint"), expensive: false, policy: okPolicy },
      tests: { run: exits(0, "tests"), dependsOn: ["lint"], expensive: true, policy: okPolicy },
    }
    const results = await runChecks(checks, 4, execution, { failFast: true })
    expect(byId(results, "tests")).toMatchObject({ status: "aborted", skipReason: "fail-fast" })
  })
})

describe("runChecks dedupe", () => {
  const command = ["node", "-e", "console.log('shared')"]
  const policy = okPolicy
  const counting = (): {
    execution: ExecutionCapability & { dedupe: boolean }
    spawned: () => number
  } => {
    let count = 0
    return {
      execution: {
        ...execution,
        dedupe: true,
        spawn: (...args: Parameters<typeof testSpawn>) => {
          count += 1
          return testSpawn(...args)
        },
      },
      spawned: () => count,
    }
  }

  it("spawns two identical checks once and gives both the same evidence", async () => {
    const { execution: counted, spawned } = counting()
    const checks: CheckSchema = {
      a: { run: command, policy },
      b: { run: command, policy },
    }
    const entries = await runChecks(checks, 4, counted)
    expect(spawned()).toBe(1)
    expect(entries.map(([id]) => id)).toEqual(["a", "b"])
    expect(entries[1]?.[2].stdout).toBe(entries[0]?.[2].stdout)
    expect(entries[0]?.[2].stdout).toBe("shared\n")
  })

  it("says in the reusing check's evidence whose spawn it shares and the time that saved", async () => {
    const { execution: counted } = counting()
    const checks: CheckSchema = { a: { run: command, policy }, b: { run: command, policy } }
    const [first, second] = await runChecks(checks, 4, counted)
    expect(first?.[2]).not.toHaveProperty("reusedFrom")
    expect(first?.[2]).not.toHaveProperty("savedMs")
    expect(second?.[2]).toMatchObject({ reusedFrom: "a", savedMs: first?.[2].durationMs })
  })

  it("records the owner's time as saved in every check that reuses its spawn", async () => {
    const { execution: counted } = counting()
    const checks: CheckSchema = {
      a: { run: command, policy },
      b: { run: command, policy },
      c: { run: command, policy },
    }
    const entries = await runChecks(checks, 4, counted)
    const owner = entries[0]?.[2].durationMs
    expect(entries.map(([, , evidence]) => evidence.savedMs)).toEqual([undefined, owner, owner])
  })

  it("spawns identical checks separately when dedupe is off", async () => {
    const { execution: counted, spawned } = counting()
    const checks: CheckSchema = { a: { run: command, policy }, b: { run: command, policy } }
    await runChecks(checks, 4, { ...counted, dedupe: false })
    expect(spawned()).toBe(2)
  })

  it("spawns separately when env, cwd, timeout, output format or argv differ", async () => {
    const variants: Partial<CheckSchema[string]>[] = [
      { env: { X: "1" } },
      { cwd: here },
      { timeoutMs: 60_000 },
      { output: { format: "json" } },
      { run: ["node", "-e", "console.log('other')"] },
      { shell: false, inheritEnv: false },
      { expensive: true },
    ]
    for (const variant of variants) {
      const { execution: counted, spawned } = counting()
      const checks: CheckSchema = {
        a: { run: command, policy },
        b: { run: command, policy, ...variant },
      }
      await runChecks(checks, 4, counted)
      expect(spawned()).toBe(2)
    }
  })

  it("never shares an isolated check, whichever side it is on", async () => {
    for (const order of [
      ["isolated", "plain"],
      ["plain", "isolated"],
    ] as const) {
      const { execution: counted, spawned } = counting()
      const checks: CheckSchema = {
        first: { run: command, policy, isolated: order[0] === "isolated" },
        second: { run: command, policy, isolated: order[1] === "isolated" },
      }
      await runChecks(checks, 4, counted)
      expect(spawned()).toBe(2)
    }
  })

  it("reports each shared check to onEvidence on its own", async () => {
    const { execution: counted } = counting()
    const checks: CheckSchema = {
      a: { run: command, policy },
      b: { run: command, policy },
    }
    const seen: string[] = []
    await runChecks(checks, 4, counted, {
      onEvidence: (id) => {
        seen.push(id)
      },
    })
    expect(seen.sort()).toEqual(["a", "b"])
  })
})
