// `PolicyResult.fix`: the next step a policy hands the reader. runPolicies keeps a valid one verbatim and
// refuses a malformed one the same way it refuses a malformed outcome, so a renderer can print it unchecked.
import { describe, expect, it } from "vitest"
import { PolicyThrewError } from "../../../src/errors.js"
import { runPolicies } from "../../../src/policy/run-policies.js"
import type { CheckDefinition, CheckEvidence, Evidence, PolicyResult } from "../../../src/types.js"

const raw: CheckEvidence = {
  command: "eslint",
  args: ["."],
  startedAt: "2026-01-01T00:00:00.000Z",
  completedAt: "2026-01-01T00:00:01.000Z",
  durationMs: 1000,
  exitCode: 1,
  signal: null,
  stdout: "",
  stderr: "",
  status: "completed",
}
const evidence: Evidence = {
  version: 1,
  startedAt: "2026-01-01T00:00:00.000Z",
  completedAt: "2026-01-01T00:00:01.000Z",
  durationMs: 1000,
  checks: { lint: raw },
}

function checkReturning(result: unknown): CheckDefinition {
  return { run: "npm test", policy: () => result as PolicyResult }
}

async function causeOf(result: unknown): Promise<string> {
  try {
    await runPolicies([["lint", checkReturning(result), raw]], evidence)
  } catch (error) {
    expect(error).toBeInstanceOf(PolicyThrewError)
    return ((error as PolicyThrewError).cause as Error).message
  }
  throw new Error("expected runPolicies to reject")
}

describe("PolicyResult.fix", () => {
  it("is kept verbatim in the verdict", async () => {
    const fix = { command: "npx eslint . --fix", docs: "GUIDE.md#lint" }
    const verdict = await runPolicies(
      [["lint", checkReturning({ outcome: "fail", rationale: "2 errors.", fix }), raw]],
      evidence,
    )
    expect(verdict.checks.lint).toEqual({ outcome: "fail", rationale: "2 errors.", fix })
  })

  it.each([[{ command: "npx eslint . --fix" }], [{ docs: "https://example.com/guide#lint" }]])(
    "accepts a fix with only one of its fields: %j",
    async (fix) => {
      const verdict = await runPolicies(
        [["lint", checkReturning({ outcome: "warn", rationale: "1 warning.", fix }), raw]],
        evidence,
      )
      expect(verdict.checks.lint?.fix).toEqual(fix)
    },
  )

  it("leaves a result without a fix unchanged", async () => {
    const verdict = await runPolicies(
      [["lint", checkReturning({ outcome: "pass", rationale: "Clean." }), raw]],
      evidence,
    )
    expect(verdict.checks.lint).toEqual({ outcome: "pass", rationale: "Clean." })
  })

  it.each([
    [
      "a string",
      "npx eslint . --fix",
      '"fix" must be an object with "command", "docs" or both, got string',
    ],
    ["null", null, '"fix" must be an object with "command", "docs" or both, got null'],
    [
      "an array",
      ["npx eslint"],
      '"fix" must be an object with "command", "docs" or both, got array',
    ],
    ["an empty object", {}, '"fix" must be an object with "command", "docs" or both, got neither'],
    ["a blank command", { command: "  " }, '"fix.command" must be a non-empty string on one line'],
    [
      "a command of two lines",
      { command: "npm ci\nnpm test" },
      '"fix.command" must be a non-empty string on one line',
    ],
    [
      "a command with a carriage return",
      { command: "npm ci\rnpm test" },
      '"fix.command" must be a non-empty string on one line',
    ],
    [
      "a command that is not a string",
      { command: 3 },
      '"fix.command" must be a non-empty string on one line',
    ],
    ["a blank docs link", { docs: "" }, '"fix.docs" must be a non-empty string on one line'],
    [
      "a docs link of two lines",
      { docs: "GUIDE.md\n#lint" },
      '"fix.docs" must be a non-empty string on one line',
    ],
  ])("refuses %s", async (_label, fix, message) => {
    expect(await causeOf({ outcome: "fail", rationale: "2 errors.", fix })).toContain(message)
  })
})
