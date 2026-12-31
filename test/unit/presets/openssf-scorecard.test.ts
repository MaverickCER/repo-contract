import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { createOpenssfScorecardCheck } from "../../../src/presets/openssf-scorecard.js"
import type { OpenssfScorecardOptions } from "../../../src/presets/openssf-scorecard.js"
import {
  evaluateScorecard,
  isScorecardResult,
} from "../../../src/presets/rules/scorecard-report.js"
import type {
  ScorecardCheck,
  ScorecardResult,
} from "../../../src/presets/rules/scorecard-report.js"
import type { CheckEvidence } from "../../../src/types.js"
import { fakeCheckEvidence, fakeContext } from "./fixtures.js"

const dir = mkdtempSync(path.join(tmpdir(), "scorecard-preset-"))
afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

const docs = "https://github.com/ossf/scorecard/blob/main/docs/checks.md"
const result = (score: number, checks: ScorecardCheck[] = []): ScorecardResult => ({
  score,
  checks,
})
const check = (name: string, score: number, reason?: string): ScorecardCheck =>
  reason === undefined ? { name, score } : { name, score, reason }

describe("isScorecardResult", () => {
  it("accepts a score with named, scored checks, and rejects every other shape", () => {
    expect(isScorecardResult(result(7, [check("A", 1)]))).toBe(true)
    expect(isScorecardResult(result(7))).toBe(true)
    expect(isScorecardResult(result(7, [check("A", 1, "no reviews")]))).toBe(true)
    for (const value of [
      null,
      "x",
      {},
      { score: "7", checks: [] },
      { score: 7 },
      { score: 7, checks: {} },
      { score: 7, checks: [null] },
      { score: 7, checks: [{ name: 1, score: 1 }] },
      { score: 7, checks: [{ name: "A", score: "1" }] },
      // A reason is printed in the verdict, so it must be text when present.
      { score: 7, checks: [{ name: "A", score: 1, reason: 5 }] },
      { score: 7, checks: [{ name: "A", score: 1, reason: { text: "x" } }] },
      { score: 7, checks: [Object.assign(() => undefined, { score: 1 })] },
    ]) {
      expect(isScorecardResult(value)).toBe(false)
    }
  })
})

describe("evaluateScorecard", () => {
  const floors = { minScore: 7, checkMinimums: {} }

  it("passes at exactly the floor, naming the score and the check floors held", () => {
    expect(evaluateScorecard(result(7), floors, "r.json")).toEqual({
      outcome: "pass",
      rationale: "OpenSSF Scorecard 7/10 meets the floor of 7, and 0 check floor(s) hold.",
    })
  })

  it("fails just under the floor, with the docs as the fix", () => {
    expect(evaluateScorecard(result(6.9), floors, "r.json")).toEqual({
      outcome: "fail",
      rationale:
        "OpenSSF Scorecard misses 1 floor(s) in r.json:\n- overall score 6.9/10 is under the floor of 7",
      fix: { docs },
    })
  })

  it("holds a named check to its floor, quoting Scorecard's reason when it gave one", () => {
    const withReason = evaluateScorecard(
      result(9, [check("Token-Permissions", 5, "write on top level")]),
      { minScore: 0, checkMinimums: { "Token-Permissions": 10 } },
      "r",
    )
    expect(withReason.rationale).toContain(
      "- Token-Permissions: 5/10 is under the floor of 10: write on top level",
    )
    const noReason = evaluateScorecard(
      result(9, [{ name: "A", score: 1 }]),
      { minScore: 0, checkMinimums: { A: 2 } },
      "r",
    )
    expect(noReason.rationale).toContain("- A: 1/10 is under the floor of 2")
    expect(noReason.rationale).not.toContain("of 2:")
  })

  it("passes a check at its floor and counts the floors held", () => {
    const passed = evaluateScorecard(
      result(9, [check("A", 3), check("B", 10)]),
      { minScore: 0, checkMinimums: { A: 3, B: 10 } },
      "r",
    )
    expect(passed.rationale).toBe(
      "OpenSSF Scorecard 9/10 meets the floor of 0, and 2 check floor(s) hold.",
    )
  })

  it("ends a miss at the floor when Scorecard gave no reason", () => {
    const failed = evaluateScorecard(
      result(9, [check("A", 2)]),
      { minScore: 0, checkMinimums: { A: 3 } },
      "r",
    )
    expect(failed.rationale).toBe(
      "OpenSSF Scorecard misses 1 floor(s) in r:\n- A: 2/10 is under the floor of 3",
    )
  })

  it("fails a floor on a check that is missing or inconclusive", () => {
    const missing = evaluateScorecard(result(9), { minScore: 0, checkMinimums: { A: 1 } }, "r")
    expect(missing.rationale).toContain(
      "- A: the result has no such check, so its floor of 1 cannot be met",
    )
    const unknown = evaluateScorecard(
      result(9, [check("A", -1)]),
      { minScore: 0, checkMinimums: { A: 0 } },
      "r",
    )
    expect(unknown.rationale).toContain(
      "- A: Scorecard could not decide it, so its floor of 0 cannot be met",
    )
  })

  it("lets a check scoring 0 meet a floor of 0, since only -1 means undecided", () => {
    const zero = evaluateScorecard(
      result(9, [check("A", 0)]),
      { minScore: 0, checkMinimums: { A: 0 } },
      "r",
    )
    expect(zero.outcome).toBe("pass")
  })

  it("counts every miss", () => {
    const both = evaluateScorecard(
      result(1, [check("A", 0)]),
      { minScore: 7, checkMinimums: { A: 5 } },
      "r",
    )
    expect(both.rationale).toContain("misses 2 floor(s)")
  })
})

describe("createOpenssfScorecardCheck preset: config", () => {
  it("rejects malformed options", () => {
    expect(() => createOpenssfScorecardCheck(null as never)).toThrow(TypeError)
    expect(() => createOpenssfScorecardCheck({ report: "" })).toThrow("report")
    expect(() => createOpenssfScorecardCheck({ minScore: -1 })).toThrow(
      "minScore must be a number from 0 to 10",
    )
    expect(() => createOpenssfScorecardCheck({ minScore: 11 })).toThrow("minScore")
    expect(() => createOpenssfScorecardCheck({ minScore: Number.NaN })).toThrow("minScore")
    expect(() => createOpenssfScorecardCheck({ minScore: "7" as never })).toThrow("minScore")
    expect(() => createOpenssfScorecardCheck({ checkMinimums: [] as never })).toThrow(TypeError)
    expect(() => createOpenssfScorecardCheck({ checkMinimums: { A: 11 } })).toThrow(
      'checkMinimums["A"]',
    )
  })

  it("accepts the 0 and 10 bounds", () => {
    expect(() =>
      createOpenssfScorecardCheck({ minScore: 0, checkMinimums: { A: 10 } }),
    ).not.toThrow()
  })

  it("reads the default report path", () => {
    expect((createOpenssfScorecardCheck().run as string[]).slice(0, 2)).toEqual(["node", "-e"])
    expect((createOpenssfScorecardCheck().run as string[])[3]).toBe("reports/scorecard.json")
    expect((createOpenssfScorecardCheck({ report: "x.json" }).run as string[])[3]).toBe("x.json")
  })
})

describe("createOpenssfScorecardCheck preset: reader script", () => {
  function read(text: string | undefined): { status: number | null; out: unknown } {
    const file = path.join(dir, `r-${String(Math.random())}.json`)
    if (text !== undefined) writeFileSync(file, text)
    const [, ...args] = createOpenssfScorecardCheck({ report: file }).run as string[]
    const spawned = spawnSync(process.execPath, args, { encoding: "utf8" })
    return { status: spawned.status, out: JSON.parse(spawned.stdout) }
  }
  it("prints the parsed result, or says the file is missing or invalid", () => {
    expect(read('{"score":8,"checks":[]}')).toEqual({
      status: 0,
      out: { result: { score: 8, checks: [] } },
    })
    expect(read(undefined)).toMatchObject({ status: 1, out: { error: "missing" } })
    expect(read("{nope")).toMatchObject({ status: 1, out: { error: "invalid" } })
  })
})

describe("createOpenssfScorecardCheck preset: policy", () => {
  const run = (
    value: unknown,
    options: OpenssfScorecardOptions = {},
    overrides: Partial<CheckEvidence> = {},
  ) =>
    createOpenssfScorecardCheck(options).policy(
      fakeContext(
        fakeCheckEvidence({ output: { format: "json", success: true, value }, ...overrides }),
      ),
    )

  it("judges the printed result against the floors", async () => {
    expect((await run({ result: result(7) })).outcome).toBe("pass")
    expect((await run({ result: result(6) })).outcome).toBe("fail")
    expect((await run({ result: result(6) }, { minScore: 5 })).outcome).toBe("pass")
    const holds = await run({ result: result(9, [check("A", 1)]) }, { checkMinimums: { A: 2 } })
    expect(holds.outcome).toBe("fail")
  })

  it("fails with the command that writes the report when it is missing or not a result", async () => {
    const missing = await run(
      { error: "missing", file: "reports/scorecard.json" },
      {},
      { exitCode: 1 },
    )
    expect(missing.outcome).toBe("fail")
    const fix = {
      command: "scorecard --local . --format json --output reports/scorecard.json",
      docs: "https://github.com/ossf/scorecard#usage",
    }
    const noFile = await run({ error: "missing" })
    expect(noFile).toEqual({
      outcome: "fail",
      rationale:
        "OpenSSF Scorecard: reports/scorecard.json does not exist. Run Scorecard and write its JSON there first.",
      fix,
    })
    const invalid = await run({ error: "invalid" })
    expect(invalid.rationale).toBe(
      "OpenSSF Scorecard: reports/scorecard.json is not a Scorecard JSON result with a score and a list of checks.",
    )
    expect(invalid.fix).toEqual(fix)
    expect((await run({ result: { score: 1 } })).rationale).toContain(
      "is not a Scorecard JSON result",
    )
    expect((await run(undefined)).outcome).toBe("fail")
  })

  it("does not trust a clean result from a run that exited non-zero or was killed", async () => {
    expect((await run({ result: result(10) }, {}, { exitCode: 2 })).outcome).toBe("fail")
    expect(
      (await run({ result: result(10) }, {}, { exitCode: null, status: "timed_out" })).outcome,
    ).toBe("fail")
  })
})
