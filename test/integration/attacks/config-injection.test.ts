/**
 * Threat model row 1 (SECURITY.md, Config, elevation). The attacker writes a value that ends up in a check's
 * `run`, knowing the runner tokenizes a string itself and passes an array as argv. The promise: a string `run`
 * never reaches a shell unless `shell: true`, an unquoted shell operator is a config error, and an array element
 * is one argument, whatever it holds.
 */
import { existsSync, readdirSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { RepoContractError } from "../../../src/errors.js"
import { runRepoContract } from "../../../src/run-repo-contract.js"
import { testEnv } from "../../helpers/test-env.js"
import { testSpawn } from "../../helpers/test-spawn.js"
import { attackFolder } from "./helpers.js"

const cwd = attackFolder("config")
const node = process.execPath
const pass = () => ({ outcome: "pass" as const, rationale: "ran" })

describe("attack: shell injection through a check's run", () => {
  it.each([
    "node -e 1 ; touch pwned",
    "node -e 1 && touch pwned",
    "node -e 1 | touch pwned",
    "node -e 1 `touch pwned`",
    "node -e 1 $(touch pwned)",
    "node -e 1 > pwned",
    "node -e 1\ntouch pwned",
  ])("refuses %j as config before anything runs", (run) => {
    // Validation throws synchronously, before the run's promise exists.
    expect(() =>
      runRepoContract({
        checks: { x: { run, cwd, policy: pass } },
        spawn: testSpawn,
        env: testEnv,
      }),
    ).toThrow(RepoContractError)
    expect(existsSync(path.join(cwd, "pwned"))).toBe(false)
  })

  it("passes shell syntax in an array element to the tool as one literal argument", async () => {
    const hostile = "; touch pwned && $(touch pwned2) `touch pwned3` | tee pwned4 > pwned5"
    const { evidence } = await runRepoContract({
      checks: {
        x: {
          run: [node, "-e", "process.stdout.write(process.argv[1])", hostile],
          cwd,
          policy: pass,
        },
      },
      spawn: testSpawn,
      env: testEnv,
    })
    expect(evidence.checks.x.stdout).toBe(hostile)
    expect(readdirSync(cwd).filter((name) => name.startsWith("pwned"))).toEqual([])
  })

  it("keeps a quoted operator inside one argument of a string run", async () => {
    const { evidence } = await runRepoContract({
      checks: {
        x: {
          run: `"${node}" -e "process.stdout.write(process.argv[1])" "a ; touch pwned"`,
          cwd,
          policy: pass,
        },
      },
      spawn: testSpawn,
      env: testEnv,
    })
    expect(evidence.checks.x.stdout).toBe("a ; touch pwned")
    expect(existsSync(path.join(cwd, "pwned"))).toBe(false)
  })
})
