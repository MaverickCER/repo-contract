import { spawn } from "node:child_process"
import { describe, expect, it } from "vitest"
import {
  STEP_FILE_NAMES,
  defineRepoContract,
  runRepoContract,
  withholdStepFiles,
} from "../../src/index.js"

/**
 * A check spawned through the real spawn path sees only the environment the contract passes. With
 * `withholdStepFiles`, the five GitHub Actions step files are gone and everything else arrives.
 */
const STEP_FILES = Object.fromEntries(
  STEP_FILE_NAMES.map((name) => [name, `/home/runner/work/_temp/_runner_file_commands/${name}`]),
)

/** Runs one check that prints which of the step files and the probe variable it can see. */
const getSeenNames = async (env: NodeJS.ProcessEnv): Promise<readonly string[]> => {
  const names = [...STEP_FILE_NAMES, "GITHUB_ACTIONS", "RC_PROBE"]
  const result = await runRepoContract(
    defineRepoContract({
      spawn,
      env,
      checks: {
        probe: {
          run: [
            "node",
            "-e",
            `process.stdout.write(JSON.stringify(${JSON.stringify(names)}.filter((n) => process.env[n] !== undefined)))`,
          ],
          policy: () => ({ outcome: "pass", rationale: "printed" }),
        },
      },
    }),
  )
  return JSON.parse(result.evidence.checks.probe.stdout) as readonly string[]
}

describe("a contract run whose env went through withholdStepFiles", () => {
  const given = { PATH: process.env.PATH, GITHUB_ACTIONS: "true", RC_PROBE: "1", ...STEP_FILES }

  it("spawns checks that see none of the step files and everything else", async () => {
    expect(await getSeenNames(withholdStepFiles(given))).toEqual(["GITHUB_ACTIONS", "RC_PROBE"])
  })

  it("passes a step file named in stepFiles, and only that one", async () => {
    expect(await getSeenNames(withholdStepFiles(given, { stepFiles: ["GITHUB_OUTPUT"] }))).toEqual([
      "GITHUB_OUTPUT",
      "GITHUB_ACTIONS",
      "RC_PROBE",
    ])
  })

  it("passes all five when the env is given as is, so the probe can see them", async () => {
    expect(await getSeenNames(given)).toEqual([...STEP_FILE_NAMES, "GITHUB_ACTIONS", "RC_PROBE"])
  })
})
