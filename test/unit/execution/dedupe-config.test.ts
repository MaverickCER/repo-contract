import { describe, expect, it } from "vitest"
import { InvalidRepoContractConfigError } from "../../../src/errors.js"
import { runRepoContract } from "../../../src/run-repo-contract.js"
import type { CheckDefinition, Spawner } from "../../../src/types.js"
import { testEnv } from "../../helpers/test-env.js"
import { testSpawn } from "../../helpers/test-spawn.js"

const same: CheckDefinition = {
  run: [process.execPath, "-e", "console.log('ok')"],
  policy: () => ({ outcome: "pass", rationale: "ok" }),
}

function counting(): { spawn: Spawner; count: () => number } {
  let calls = 0
  const spawn = ((...args: Parameters<typeof testSpawn>) => {
    calls += 1
    return testSpawn(...args)
  }) as Spawner
  return { spawn, count: () => calls }
}

describe("runRepoContract({ dedupe })", () => {
  it("spawns two identical checks once when dedupe is true, and gives both the output", async () => {
    const { spawn, count } = counting()
    const { evidence } = await runRepoContract({
      spawn,
      env: testEnv,
      dedupe: true,
      checks: { a: same, b: same },
    })
    expect(count()).toBe(1)
    expect([evidence.checks.a.stdout, evidence.checks.b.stdout]).toEqual(["ok\n", "ok\n"])
  })

  it("spawns a check with a prepare step on its own", async () => {
    const { spawn, count } = counting()
    const checks = { a: same, b: { ...same, prepare: () => undefined } }
    await runRepoContract({ spawn, env: testEnv, dedupe: true, checks })
    expect(count()).toBe(2)
  })

  it("spawns each check when dedupe is left out", async () => {
    const { spawn, count } = counting()
    await runRepoContract({ spawn, env: testEnv, checks: { a: same, b: same } })
    expect(count()).toBe(2)
  })

  it("refuses a dedupe that is not a boolean before it starts any work", () => {
    const { spawn, count } = counting()
    let thrown: unknown
    try {
      void runRepoContract({
        spawn,
        env: testEnv,
        dedupe: "yes" as unknown as boolean,
        checks: { a: same },
      })
    } catch (error) {
      thrown = error
    }
    expect(thrown).toBeInstanceOf(InvalidRepoContractConfigError)
    expect((thrown as Error).message).toBe(
      "Invalid repo-contract config: dedupe must be a boolean when provided.",
    )
    expect(count()).toBe(0)
  })
})
