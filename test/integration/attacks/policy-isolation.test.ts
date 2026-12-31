/**
 * Threat model row 2 (SECURITY.md, Policy, tampering). The attacker controls one check's policy, knowing every
 * policy runs in the same process. The promise is not a sandbox; it is narrower: a policy that throws never stops
 * another check's policy, the run rejects instead of reporting a verdict, and thrown text is redacted.
 */
import { inspect } from "node:util"
import { describe, expect, it } from "vitest"
import { PolicyThrewError } from "../../../src/errors.js"
import { runRepoContract } from "../../../src/run-repo-contract.js"
import { testSpawn } from "../../helpers/test-spawn.js"
import { SECRET } from "./helpers.js"

const node = process.execPath
const env = { ...process.env, ATTACK_API_TOKEN: SECRET }

describe("attack: a hostile policy", () => {
  it("cannot stop another check's policy, cannot turn the run into a pass, and leaks no secret it throws", async () => {
    const judged: string[] = []
    const run = runRepoContract({
      checks: {
        hostile: {
          run: [node, "-e", "0"],
          policy: () => {
            throw new Error(`the token is ${SECRET}`)
          },
        },
        honest: {
          run: [node, "-e", "0"],
          policy: () => {
            judged.push("honest")
            return { outcome: "pass", rationale: "exited 0" }
          },
        },
      },
      spawn: testSpawn,
      env,
    })
    const error: unknown = await run.then(
      () => undefined,
      (rejected: unknown) => rejected,
    )
    expect(error).toBeInstanceOf(PolicyThrewError)
    expect(judged).toEqual(["honest"])
    expect(inspect(error, { depth: 10 })).not.toContain(SECRET)
  })

  it("cannot pass a check by returning a value that is not a policy result", async () => {
    const forged = [
      { outcome: "PASS", rationale: "x" },
      { outcome: "pass" },
      { outcome: "pass", rationale: 1 },
      null,
      "pass",
    ]
    for (const result of forged) {
      const outcome = await runRepoContract({
        checks: { x: { run: [node, "-e", "0"], policy: () => result as never } },
        spawn: testSpawn,
        env: process.env,
      }).then(
        ({ verdict }) => verdict.passed,
        () => "rejected",
      )
      expect(outcome).not.toBe(true)
    }
  })
})
