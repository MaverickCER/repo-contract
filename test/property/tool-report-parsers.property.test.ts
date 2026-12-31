import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { evaluateCoverageSummary } from "../../src/presets/rules/coverage-summary.js"
import { evaluateCrapReport } from "../../src/presets/rules/crap-report.js"
import { evaluateNpmScriptReport } from "../../src/presets/rules/npm-script-report.js"
import { isScorecardResult } from "../../src/presets/rules/scorecard-report.js"
import { auditReportProblem } from "../../src/presets/rules/security-deps-registry.js"
import type { PolicyResult } from "../../src/types.js"

/**
 * The parsers that read a tool's report face whatever the tool printed: a crashed run, an
 * older format, a truncated file. Each property feeds generated input, malformed included, and
 * requires a well-formed verdict, never a throw, and never a pass from input that is not a
 * report.
 */

const wellFormed = (result: PolicyResult): void => {
  expect(["pass", "warn", "fail"]).toContain(result.outcome)
  expect(typeof result.rationale).toBe("string")
  expect(result.rationale.length).toBeGreaterThan(0)
}

const METRICS = ["lines", "statements", "functions", "branches"] as const
const percent = fc.double({ min: 0, max: 100, noNaN: true })

describe("evaluateCoverageSummary", () => {
  it("returns a well-formed verdict for any input, and fails one with no `total` object", () => {
    fc.assert(
      fc.property(fc.anything(), (input) => {
        const result = evaluateCoverageSummary(input, { lines: 80 })
        wellFormed(result)
        const total = (input as { total?: unknown } | null)?.total
        if (
          typeof input !== "object" ||
          input === null ||
          typeof total !== "object" ||
          total === null
        ) {
          expect(result.outcome).toBe("fail")
        }
      }),
    )
  })

  it("passes exactly when every judged metric meets its threshold", () => {
    fc.assert(
      fc.property(
        fc.record({ lines: percent, statements: percent, functions: percent, branches: percent }),
        fc.record({ lines: percent, statements: percent, functions: percent, branches: percent }),
        (actual, thresholds) => {
          const total = Object.fromEntries(
            METRICS.map((metric) => [metric, { pct: actual[metric] }]),
          )
          const result = evaluateCoverageSummary({ total }, thresholds)
          const met = METRICS.every((metric) => actual[metric] >= thresholds[metric])
          expect(result.outcome).toBe(met ? "pass" : "fail")
        },
      ),
    )
  })
})

const limits = { threshold: 30, maxComplexity: 15 }

describe("evaluateCrapReport", () => {
  it("returns a well-formed verdict for any input, and fails one whose `functions` is not an array", () => {
    fc.assert(
      fc.property(fc.anything(), (input) => {
        const result = evaluateCrapReport(input, limits)
        wellFormed(result)
        const functions = (input as { functions?: unknown } | null)?.functions
        if (typeof input !== "object" || input === null || !Array.isArray(functions)) {
          expect(result.outcome).toBe("fail")
        }
      }),
    )
  })

  it("fails when any entry's score is not a finite number, or is above a ceiling, and passes otherwise", () => {
    const score = fc.oneof(
      fc.double({ min: 0, max: 100, noNaN: true }),
      fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, "12", null, undefined),
    )
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            file: fc.string(),
            name: fc.string(),
            startLine: fc.nat(),
            crap: score,
            complexity: score,
          }),
        ),
        (functions) => {
          const result = evaluateCrapReport({ functions }, limits)
          const ok = functions.every(
            (fn) =>
              typeof fn.crap === "number" &&
              Number.isFinite(fn.crap) &&
              typeof fn.complexity === "number" &&
              Number.isFinite(fn.complexity) &&
              fn.crap <= limits.threshold &&
              fn.complexity <= limits.maxComplexity,
          )
          expect(result.outcome).toBe(ok ? "pass" : "fail")
        },
      ),
    )
  })
})

describe("evaluateNpmScriptReport", () => {
  it("returns a well-formed verdict for any input, and fails any input without schemaVersion 1", () => {
    fc.assert(
      fc.property(fc.anything(), (input) => {
        const result = evaluateNpmScriptReport(input, { label: "Script" })
        wellFormed(result)
        if ((input as { schemaVersion?: unknown } | null)?.schemaVersion !== 1) {
          expect(result.outcome).toBe("fail")
        }
      }),
    )
  })
})

describe("isScorecardResult", () => {
  // fc.anything() alone almost never builds a valid result, so a property guarded by
  // `if (accepted)` asserted nothing. Valid results and each near miss are generated on purpose.
  const check = fc.record({ name: fc.string(), score: fc.double() }, { noNullPrototype: true })
  const extra = fc.dictionary(
    fc.string().filter((key) => key !== "score" && key !== "checks" && key !== "__proto__"),
    fc.anything(),
  )
  const valid = fc
    .tuple(fc.double(), fc.array(check), extra)
    .map(([score, checks, more]) => ({ ...more, score, checks }))

  it("accepts every object with a numeric score and named, scored checks, extra fields included", () => {
    fc.assert(
      fc.property(valid, (input) => {
        expect(isScorecardResult(input)).toBe(true)
      }),
    )
  })

  it("refuses each near miss: a non-numeric score, checks that are not a list, or a check without a string name or numeric score", () => {
    const notNumber = fc.anything().filter((value) => typeof value !== "number")
    const notString = fc.anything().filter((value) => typeof value !== "string")
    const nearMiss = fc.oneof(
      fc.tuple(valid, notNumber).map(([input, score]) => ({ ...input, score })),
      fc
        .tuple(
          valid,
          fc.anything().filter((value) => !Array.isArray(value)),
        )
        .map(([input, checks]) => ({ ...input, checks })),
      fc.tuple(valid, notString).map(([input, name]) => ({
        ...input,
        checks: [...input.checks, { name, score: 1 }],
      })),
      fc.tuple(valid, notNumber).map(([input, score]) => ({
        ...input,
        checks: [{ name: "x", score }, ...input.checks],
      })),
    )
    fc.assert(
      fc.property(nearMiss, (input) => {
        expect(isScorecardResult(input)).toBe(false)
      }),
    )
  })

  it("never throws on any value, and whatever it accepts has a numeric score and a list of checks", () => {
    fc.assert(
      fc.property(fc.oneof(fc.anything(), valid), (input) => {
        const accepted = isScorecardResult(input)
        expect(typeof accepted).toBe("boolean")
        if (accepted) {
          expect(typeof input.score).toBe("number")
          expect(Array.isArray(input.checks)).toBe(true)
        }
      }),
    )
  })
})

describe("auditReportProblem", () => {
  it("never throws, and names a problem for anything without a `vulnerabilities` object", () => {
    fc.assert(
      fc.property(fc.anything(), (input) => {
        const problem = auditReportProblem(input)
        const vulnerabilities = (input as { vulnerabilities?: unknown } | null)?.vulnerabilities
        const plain =
          typeof vulnerabilities === "object" &&
          vulnerabilities !== null &&
          !Array.isArray(vulnerabilities)
        if (typeof input !== "object" || input === null || !plain)
          expect(typeof problem).toBe("string")
      }),
    )
  })

  it("names a problem for a report with an error, even beside an empty `vulnerabilities`", () => {
    fc.assert(
      fc.property(
        fc.oneof(fc.string(), fc.record({ code: fc.string(), summary: fc.string() })),
        (error) => {
          expect(auditReportProblem({ error, vulnerabilities: {} })).toMatch(
            /^npm audit could not complete the scan/,
          )
        },
      ),
    )
  })
})
