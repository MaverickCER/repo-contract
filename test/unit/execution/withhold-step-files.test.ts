import { describe, expect, it } from "vitest"
import { STEP_FILE_NAMES, withholdStepFiles } from "../../../src/execution/withhold-step-files.js"

const CI_ENV = {
  PATH: "/usr/bin",
  GITHUB_ACTIONS: "true",
  GITHUB_SHA: "abc",
  GITHUB_ENV: "/runner/_temp/set_env",
  GITHUB_OUTPUT: "/runner/_temp/set_output",
  GITHUB_PATH: "/runner/_temp/add_path",
  GITHUB_STATE: "/runner/_temp/save_state",
  GITHUB_STEP_SUMMARY: "/runner/_temp/step_summary",
}

describe("withholdStepFiles()", () => {
  it("names the five files a GitHub Actions step writes to change the workflow", () => {
    expect([...STEP_FILE_NAMES].sort()).toEqual([
      "GITHUB_ENV",
      "GITHUB_OUTPUT",
      "GITHUB_PATH",
      "GITHUB_STATE",
      "GITHUB_STEP_SUMMARY",
    ])
  })

  it("withholds all five by default and keeps everything else", () => {
    expect(withholdStepFiles(CI_ENV)).toEqual({
      PATH: "/usr/bin",
      GITHUB_ACTIONS: "true",
      GITHUB_SHA: "abc",
    })
  })

  it("passes exactly the step files named in stepFiles", () => {
    expect(withholdStepFiles(CI_ENV, { stepFiles: ["GITHUB_OUTPUT"] })).toEqual({
      PATH: "/usr/bin",
      GITHUB_ACTIONS: "true",
      GITHUB_SHA: "abc",
      GITHUB_OUTPUT: "/runner/_temp/set_output",
    })
  })

  it("leaves the environment it was given unchanged", () => {
    const env = { ...CI_ENV }
    withholdStepFiles(env)
    expect(env).toEqual(CI_ENV)
  })

  it("refuses a name in stepFiles that is not a step file", () => {
    const error = captureError(() =>
      withholdStepFiles(CI_ENV, { stepFiles: ["GITHUB_TOKEN" as "GITHUB_OUTPUT"] }),
    )
    expect(error).toBeInstanceOf(RangeError)
    expect(error).toHaveProperty(
      "message",
      'stepFiles: "GITHUB_TOKEN" is not a step file. Name one of GITHUB_ENV, GITHUB_OUTPUT, GITHUB_PATH, GITHUB_STATE, GITHUB_STEP_SUMMARY.',
    )
  })

  it("refuses an option it does not know", () => {
    const error = captureError(() =>
      withholdStepFiles(CI_ENV, { stepFile: ["GITHUB_OUTPUT"] } as never),
    )
    expect(error).toBeInstanceOf(TypeError)
    expect(error).toHaveProperty(
      "message",
      'withholdStepFiles: unknown option "stepFile". The only option is stepFiles.',
    )
  })
})

/**
 * @param run - Code expected to throw.
 * @returns What it threw, or undefined.
 */
function captureError(run: () => unknown): unknown {
  try {
    run()
  } catch (error: unknown) {
    return error
  }
  return undefined
}
