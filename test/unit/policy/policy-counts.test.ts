// `PolicyResult.counts`: named numbers behind an outcome, so a tool reads them without parsing the rationale.
// runPolicies keeps a valid one verbatim and refuses a malformed one the way it refuses a malformed fix.
import { describe, expect, it } from "vitest"
import { PolicyThrewError } from "../../../src/errors.js"
import { runPolicies } from "../../../src/policy/run-policies.js"
import type { CheckDefinition, CheckEvidence, Evidence, PolicyResult } from "../../../src/types.js"

const raw: CheckEvidence = {
  command: "linkinator",
  args: ["."],
  startedAt: "2026-01-01T00:00:00.000Z",
  completedAt: "2026-01-01T00:00:01.000Z",
  durationMs: 1000,
  exitCode: 0,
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
  checks: { links: raw },
}

function checkReturning(result: unknown): CheckDefinition {
  return { run: "npm test", policy: () => result as PolicyResult }
}

async function causeOf(result: unknown): Promise<string> {
  try {
    await runPolicies([["links", checkReturning(result), raw]], evidence)
  } catch (error) {
    expect(error).toBeInstanceOf(PolicyThrewError)
    return ((error as PolicyThrewError).cause as Error).message
  }
  throw new Error("expected runPolicies to reject")
}

describe("PolicyResult.counts", () => {
  it("is kept verbatim in the verdict", async () => {
    const counts = { verified: 40, rateLimited: 2, broken: 0 }
    const verdict = await runPolicies(
      [["links", checkReturning({ outcome: "warn", rationale: "2 not verified.", counts }), raw]],
      evidence,
    )
    expect(verdict.checks.links).toEqual({ outcome: "warn", rationale: "2 not verified.", counts })
  })

  it("accepts an empty object and 32 names", async () => {
    const many = Object.fromEntries(Array.from({ length: 32 }, (_, i) => [`n${String(i)}`, i]))
    for (const counts of [{}, many]) {
      const verdict = await runPolicies(
        [["links", checkReturning({ outcome: "pass", rationale: "ok.", counts }), raw]],
        evidence,
      )
      expect(verdict.checks.links?.counts).toEqual(counts)
    }
  })

  it.each([
    [null, "null"],
    [[1], "array"],
    ["3", "string"],
  ])("refuses counts %j that is not an object", async (counts, kind) => {
    expect(await causeOf({ outcome: "pass", rationale: "ok.", counts })).toContain(
      `"counts" must be an object of named whole numbers, got ${kind}`,
    )
  })

  it.each([[-1], [1.5], [Number.NaN], [Number.POSITIVE_INFINITY], [2 ** 53], ["1"]])(
    "refuses the count %j, which is not a whole number from 0",
    async (value) => {
      expect(
        await causeOf({ outcome: "pass", rationale: "ok.", counts: { verified: value } }),
      ).toBe(
        'Policy for check "links" returned an invalid PolicyResult: "counts.verified" must be a whole number from 0 to 2^53 - 1.',
      )
    },
  )

  it.each(["", "Verified", "rate-limited", "a".repeat(65), "__proto__"])(
    "refuses the name %j",
    async (name) => {
      const counts = JSON.parse(`{${JSON.stringify(name)}: 1}`) as unknown
      expect(await causeOf({ outcome: "pass", rationale: "ok.", counts })).toContain(
        "must be a lowerCamelCase name of at most 64 characters",
      )
    },
  )

  it("refuses more than 32 names", async () => {
    const counts = Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`n${String(i)}`, i]))
    expect(await causeOf({ outcome: "pass", rationale: "ok.", counts })).toContain(
      '"counts" must hold at most 32 names, got 33',
    )
  })
})
