import { describe, expect, it } from "vitest"
import { scriptFindingsPolicy } from "../../../../src/presets/shared/script-findings.js"
import { fakeCheckEvidence, fakeContext } from "../fixtures.js"

const fix = { command: "npm run fix" }
const policy = scriptFindingsPolicy("Thing", (n) => `${String(n)} problem(s):`, fix)
const report = (value: unknown, extra = {}) =>
  fakeContext(fakeCheckEvidence({ output: { format: "json", success: true, value }, ...extra }))

describe("scriptFindingsPolicy", () => {
  it("passes with the script's summary when there are no findings", () => {
    expect(policy(report({ findings: [], summary: "All fine." }))).toEqual({
      outcome: "pass",
      rationale: "All fine.",
    })
  })

  it("fails listing each finding after the headline, with the fix", () => {
    expect(policy(report({ findings: ["a", "b"], summary: "s" }))).toEqual({
      outcome: "fail",
      rationale: "2 problem(s):\n- a\n- b",
      fix,
    })
  })

  it("lists 20 findings, then a count of the rest, and no count at exactly 20", () => {
    const many = Array.from({ length: 23 }, (_, i) => `f${String(i + 1)}`)
    const result = policy(report({ findings: many, summary: "s" }))
    expect(result.rationale).toContain("- f20")
    expect(result.rationale).not.toContain("- f21")
    expect(result.rationale).toContain("- ...and 3 more")
    const exact = policy(report({ findings: many.slice(0, 20), summary: "s" }))
    expect(exact.rationale).not.toContain("more")
  })

  it("fails with the printed text when the script printed no JSON report", () => {
    const unparsed = policy(
      fakeContext(
        fakeCheckEvidence({
          exitCode: 1,
          stderr: "boom",
          output: { format: "json", success: false, error: "x" },
        }),
      ),
    )
    expect(unparsed).toEqual({
      outcome: "fail",
      rationale: "Thing script printed no valid JSON report. It printed:\nboom",
      fix,
    })
    const silent = policy(fakeContext(fakeCheckEvidence({ output: undefined })))
    expect(silent.rationale).toBe("Thing script printed no valid JSON report.")
  })

  it.each([
    null,
    7,
    {},
    { findings: [], summary: 1 },
    { findings: {}, summary: "s" },
    { findings: [1], summary: "s" },
    { findings: [] },
  ])("fails on a report of the wrong shape: %j", (bad) => {
    const result = policy(report(bad))
    expect(result).toMatchObject({ outcome: "fail", fix })
    expect(result.rationale).toContain("no valid JSON report")
  })

  it("reports an abnormal end with the fix", () => {
    const result = policy(fakeContext(fakeCheckEvidence({ status: "timed_out", exitCode: null })))
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("Thing did not finish")
    expect(result.fix).toEqual(fix)
  })

  it("does not trust a clean report from a script that exited non-zero", () => {
    const result = policy(report({ findings: [], summary: "ok" }, { exitCode: 3 }))
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("exited 3")
    expect(result.fix).toEqual(fix)
  })
})
