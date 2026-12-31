import { describe, expect, it } from "vitest"
import { runRepoContract } from "../../src/run-repo-contract.js"
import type { CheckDefinitionConfig } from "../../src/types.js"
import { createFormatCheck, createTypecheckCheck } from "../../src/presets/index.js"
import { testEnv } from "../helpers/test-env.js"
import { testSpawn } from "../helpers/test-spawn.js"

/**
 * An interrupted run (`options.signal`, which a CLI aborts on SIGINT) still writes a verdict.
 * Each check that did not finish is in it, named, with a rationale that says so.
 */
const sleeper: CheckDefinitionConfig = {
  run: [process.execPath, "-e", "setTimeout(() => {}, 30000)"],
  policy: ({ result }) => ({
    outcome: result.status === "aborted" ? "fail" : "pass",
    rationale: `sleeper ended as ${result.status}`,
  }),
}

describe("an interrupted run", () => {
  it("names every check that did not finish, whether it was running or still queued", async () => {
    const controller = new AbortController()
    const run = runRepoContract(
      {
        concurrency: 1,
        spawn: testSpawn,
        env: testEnv,
        checks: {
          running: sleeper,
          formatting: createFormatCheck(),
          types: createTypecheckCheck(),
        },
      },
      { signal: controller.signal },
    )
    setTimeout(() => {
      controller.abort()
    }, 500)
    const { verdict, evidence } = await run

    expect(verdict.passed).toBe(false)
    expect(Object.keys(verdict.checks)).toEqual(["running", "formatting", "types"])
    expect(evidence.checks.running.status).toBe("aborted")
    expect(verdict.checks.running.rationale).toContain("aborted")
    for (const id of ["formatting", "types"] as const) {
      expect(evidence.checks[id].status).toBe("aborted")
      expect(verdict.checks[id].outcome).toBe("fail")
      expect(verdict.checks[id].rationale).toContain("did not finish")
    }
  }, 30_000)
})
