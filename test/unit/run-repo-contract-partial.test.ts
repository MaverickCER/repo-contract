import { describe, expect, it } from "vitest"
import { runRepoContract } from "../../src/run-repo-contract.js"
import type { CheckDefinition } from "../../src/types.js"
import { testEnv } from "../helpers/test-env.js"
import { testSpawn } from "../helpers/test-spawn.js"

const quick: CheckDefinition = {
  run: [process.execPath, "-e", "console.log('ok')"],
  policy: () => ({ outcome: "pass", rationale: "ok" }),
}

describe("runRepoContract after an interruption", () => {
  it("fails the verdict and names the checks that did not finish", async () => {
    const controller = new AbortController()
    const { verdict } = await runRepoContract(
      {
        spawn: testSpawn,
        env: testEnv,
        concurrency: 1,
        checks: { first: quick, second: quick, third: quick },
      },
      {
        signal: controller.signal,
        onEvidence: (checkId) => {
          if (checkId === "first") controller.abort()
        },
      },
    )
    expect(verdict.passed).toBe(false)
    expect(verdict.unfinished).toEqual(["second", "third"])
    expect(verdict.checks.first.outcome).toBe("pass")
  })

  it("adds nothing to the verdict of a run that finished", async () => {
    const { verdict } = await runRepoContract({
      spawn: testSpawn,
      env: testEnv,
      checks: { first: quick },
    })
    expect(verdict.passed).toBe(true)
    expect(verdict).not.toHaveProperty("unfinished")
  })
})
