import { describe, expect, it } from "vitest"
import { evaluateVitestJsonPolicy } from "../../../../src/presets/shared/vitest-json-policy.js"
import type { ParsedOutput } from "../../../../src/types.js"

function output(value: unknown): ParsedOutput<unknown> {
  return { format: "json", success: true, value }
}

function report(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    numTotalTests: 0,
    numTotalTestSuites: 0,
    numFailedTests: 0,
    numFailedTestSuites: 0,
    numPassedTests: 0,
    testResults: [],
    ...overrides,
  }
}

/** A well-formed entry; each malformed case below breaks one field of it. */
const ASSERTION = { status: "failed", fullName: "t" }

describe("evaluateVitestJsonPolicy", () => {
  it("fails with a fixed rationale when output is undefined", () => {
    const result = evaluateVitestJsonPolicy(undefined)
    expect(result).toEqual({
      outcome: "fail",
      rationale: "Vitest output could not be parsed as JSON.",
    })
  })

  it("fails with the same rationale when output.success is false", () => {
    const result = evaluateVitestJsonPolicy({
      format: "json",
      success: false,
      error: "boom",
    })
    expect(result).toEqual({
      outcome: "fail",
      rationale: "Vitest output could not be parsed as JSON.",
    })
  })

  it("fails cleanly (does not throw) on valid JSON that isn't Vitest's reporter shape", () => {
    // `numFailedTests`/`numFailedTestSuites` are `undefined` here, so the
    // pass branch is not taken and `testResults` would be walked: it must
    // be guarded, not throw a TypeError out of the policy.
    const result = evaluateVitestJsonPolicy(output({ someOtherTool: true }))
    expect(result).toEqual({
      outcome: "fail",
      rationale: "Vitest produced invalid JSON report data.",
    })
  })

  it.each([
    ["null", null],
    ["a primitive", 42],
    ["a string", "nope"],
  ])(
    "fails with the invalid-report-data rationale (never throws) when the parsed value is %s",
    (_label, value) => {
      const result = evaluateVitestJsonPolicy(output(value))
      expect(result).toEqual({
        outcome: "fail",
        rationale: "Vitest produced invalid JSON report data.",
      })
    },
  )

  it.each([
    ["a suite is null", report({ numFailedTests: 1, numFailedTestSuites: 1, testResults: [null] })],
    [
      "a suite has no name",
      report({
        numFailedTests: 1,
        numFailedTestSuites: 1,
        testResults: [{ assertionResults: [] }],
      }),
    ],
    [
      "a suite's assertionResults is not a list",
      report({
        numFailedTests: 1,
        numFailedTestSuites: 1,
        testResults: [{ name: "s", assertionResults: {} }],
      }),
    ],
    [
      "an assertion is null",
      report({
        numFailedTests: 1,
        numFailedTestSuites: 1,
        testResults: [{ name: "s", assertionResults: [null] }],
      }),
    ],
    [
      "an assertion's fullName is a number",
      report({
        numFailedTests: 1,
        numFailedTestSuites: 1,
        testResults: [
          {
            name: "s",
            assertionResults: [{ ...ASSERTION, fullName: 1 }],
          },
        ],
      }),
    ],
    [
      "an assertion has no status",
      report({
        numFailedTests: 1,
        numFailedTestSuites: 1,
        testResults: [
          {
            name: "s",
            assertionResults: [{ ...ASSERTION, status: undefined }],
          },
        ],
      }),
    ],
    [
      "a failure message is a number",
      report({
        numFailedTests: 1,
        numFailedTestSuites: 1,
        testResults: [
          {
            name: "s",
            assertionResults: [{ ...ASSERTION, failureMessages: [1] }],
          },
        ],
      }),
    ],
    [
      "a location line is text",
      report({
        numFailedTests: 1,
        numFailedTestSuites: 1,
        testResults: [
          {
            name: "s",
            assertionResults: [{ ...ASSERTION, location: { line: "1", column: 1 } }],
          },
        ],
      }),
    ],
    ["numFailedTests is missing", report({ numFailedTests: undefined, numFailedTestSuites: 1 })],
    ["numTotalTests is text", report({ numTotalTests: "3", numPassedTests: 3 })],
    ["numTotalTestSuites is missing", report({ numTotalTestSuites: undefined, numPassedTests: 3 })],
  ])("fails with the invalid-report-data rationale (never throws) when %s", (_label, value) => {
    expect(evaluateVitestJsonPolicy(output(value))).toEqual({
      outcome: "fail",
      rationale: "Vitest produced invalid JSON report data.",
    })
  })

  it("passes and reports the exact total counts when nothing failed", () => {
    const result = evaluateVitestJsonPolicy(
      output(report({ numTotalTests: 12, numPassedTests: 12, numTotalTestSuites: 3 })),
    )
    expect(result).toEqual({
      outcome: "pass",
      rationale: "Vitest completed 12 test(s) with 0 failures across 3 suite(s).",
    })
  })

  it.each([
    ["no test matched", 0],
    ["every test was skipped", 4],
  ])("fails (not passes) when %s: 0 tests ran", (_label, numTotalTests) => {
    const result = evaluateVitestJsonPolicy(
      output(report({ numTotalTests, numPassedTests: 0, numTotalTestSuites: 1 })),
    )
    expect(result).toEqual({
      outcome: "fail",
      rationale: `Vitest ran 0 tests (${String(numTotalTests)} skipped or todo). Check that the include/exclude config, file filters and -t pattern select the intended tests.`,
    })
  })

  it("passes when a single test ran", () => {
    const result = evaluateVitestJsonPolicy(
      output(report({ numTotalTests: 3, numPassedTests: 1, numTotalTestSuites: 1 })),
    )
    expect(result).toEqual({
      outcome: "pass",
      rationale: "Vitest completed 3 test(s) with 0 failures across 1 suite(s).",
    })
  })

  it("fails as invalid data when a report with no failures has no numeric numPassedTests", () => {
    const result = evaluateVitestJsonPolicy(
      output(report({ numTotalTests: 3, numPassedTests: "3" })),
    )
    expect(result).toEqual({
      outcome: "fail",
      rationale: "Vitest produced invalid JSON report data.",
    })
  })

  it("fails when numFailedTests is nonzero even though numFailedTestSuites is zero: proves && not ||", () => {
    const result = evaluateVitestJsonPolicy(
      output(report({ numFailedTests: 1, numFailedTestSuites: 0, testResults: [] })),
    )
    expect(result.outcome).toBe("fail")
  })

  it("fails when numFailedTestSuites is nonzero even though numFailedTests is zero: the other side of &&", () => {
    const result = evaluateVitestJsonPolicy(
      output(report({ numFailedTests: 0, numFailedTestSuites: 1, testResults: [] })),
    )
    expect(result.outcome).toBe("fail")
  })

  it("lists only the failed assertion within a suite, not a passing sibling", () => {
    const result = evaluateVitestJsonPolicy(
      output(
        report({
          numFailedTests: 1,
          numFailedTestSuites: 1,
          testResults: [
            {
              name: "suite.test.ts",
              assertionResults: [
                { status: "passed", fullName: "a passing test" },
                { status: "failed", fullName: "a failing test", failureMessages: ["boom"] },
              ],
            },
          ],
        }),
      ),
    )
    expect(result.outcome).toBe("fail")
    // Exact full-string equality, not a substring `toContain`. It pins three things at once:
    // the "- " bullet prefix, the ") " separators between suite/name/message, and the
    // "\n"-joined line structure. Three separate assertions could each pass against a subtly
    // malformed join, e.g. a dropped separator or an array coerced to a comma-joined string.
    expect(result.rationale).toBe(
      "Vitest reported 1 failing test(s) across 1 failing suite(s):\n- suite.test.ts: a failing test: boom",
    )
  })

  // Two tests can share a suite and full name (a RuleTester case, an it.each title). A judge
  // keyed by that name could let a later pass hide the failure; this one walks every result.
  it.each([
    ["failed, then passed", ["failed", "passed"]],
    ["passed, then failed", ["passed", "failed"]],
  ] as const)("fails and names the failure when two tests share a name, %s", (_label, order) => {
    const result = evaluateVitestJsonPolicy(
      output(
        report({
          numFailedTests: 1,
          numFailedTestSuites: 1,
          testResults: [
            {
              name: "suite.test.ts",
              assertionResults: order.map((status) =>
                status === "failed"
                  ? { status, fullName: "same name", failureMessages: ["boom"] }
                  : { status, fullName: "same name" },
              ),
            },
          ],
        }),
      ),
    )
    expect(result).toEqual({
      outcome: "fail",
      rationale:
        "Vitest reported 1 failing test(s) across 1 failing suite(s):\n- suite.test.ts: same name: boom",
    })
  })

  it("appends the exact :line:column location when the failed assertion has one", () => {
    const result = evaluateVitestJsonPolicy(
      output(
        report({
          numFailedTests: 1,
          numFailedTestSuites: 1,
          testResults: [
            {
              name: "suite.test.ts",
              assertionResults: [
                {
                  status: "failed",
                  fullName: "located test",
                  location: { line: 42, column: 7 },
                  failureMessages: ["boom"],
                },
              ],
            },
          ],
        }),
      ),
    )
    expect(result.rationale).toContain("suite.test.ts:42:7")
  })

  it("omits the location suffix entirely (no stray ':undefined:undefined') when the failed assertion has none", () => {
    const result = evaluateVitestJsonPolicy(
      output(
        report({
          numFailedTests: 1,
          numFailedTestSuites: 1,
          testResults: [
            {
              name: "suite.test.ts",
              assertionResults: [
                { status: "failed", fullName: "unlocated test", failureMessages: ["boom"] },
              ],
            },
          ],
        }),
      ),
    )
    expect(result.rationale).toContain("- suite.test.ts: unlocated test: boom")
    expect(result.rationale).not.toContain("undefined")
  })

  it("trims each failure message and drops empty ones, joining the rest with ' | '", () => {
    const result = evaluateVitestJsonPolicy(
      output(
        report({
          numFailedTests: 1,
          numFailedTestSuites: 1,
          testResults: [
            {
              name: "suite.test.ts",
              assertionResults: [
                {
                  status: "failed",
                  fullName: "messy test",
                  failureMessages: ["  first message  ", "", "   ", "second message"],
                },
              ],
            },
          ],
        }),
      ),
    )
    expect(result.rationale).toContain("first message | second message")
  })

  it("falls back to an empty message list (never throws) when failureMessages is absent", () => {
    const result = evaluateVitestJsonPolicy(
      output(
        report({
          numFailedTests: 1,
          numFailedTestSuites: 1,
          testResults: [
            {
              name: "suite.test.ts",
              assertionResults: [{ status: "failed", fullName: "no messages test" }],
            },
          ],
        }),
      ),
    )
    expect(result.outcome).toBe("fail")
    // Exact equality, not `toContain`: a failure with no messages must list as `suite: test` with no
    // trailing separator, which a substring check cannot tell apart from `suite: test: `.
    expect(result.rationale).toBe(
      "Vitest reported 1 failing test(s) across 1 failing suite(s):\n- suite.test.ts: no messages test",
    )
  })

  it("lists no failure detail for a failing suite that has no assertionResults at all", () => {
    const result = evaluateVitestJsonPolicy(
      output(
        report({
          numFailedTests: 1,
          numFailedTestSuites: 1,
          testResults: [{ name: "suite.test.ts" }],
        }),
      ),
    )
    expect(result).toEqual({
      outcome: "fail",
      rationale: "Vitest reported 1 failing test(s) across 1 failing suite(s):",
    })
  })

  it("fails with the invalid-report-data rationale when testResults is present but not an array", () => {
    expect(evaluateVitestJsonPolicy(output(report({ testResults: "none" })))).toEqual({
      outcome: "fail",
      rationale: "Vitest produced invalid JSON report data.",
    })
    expect(evaluateVitestJsonPolicy(output(report({ testResults: { 0: {} } })))).toEqual({
      outcome: "fail",
      rationale: "Vitest produced invalid JSON report data.",
    })
  })

  it("lists every failing suite/test across multiple suites, each as its own bullet", () => {
    const result = evaluateVitestJsonPolicy(
      output(
        report({
          numFailedTests: 2,
          numFailedTestSuites: 2,
          testResults: [
            {
              name: "a.test.ts",
              assertionResults: [
                { status: "failed", fullName: "test a", failureMessages: ["fail a"] },
              ],
            },
            {
              name: "b.test.ts",
              assertionResults: [
                { status: "failed", fullName: "test b", failureMessages: ["fail b"] },
              ],
            },
          ],
        }),
      ),
    )
    // Exact full-string equality: see the single-suite test above for why this is stronger
    // than per-line `toContain` checks: it also pins the "\n"-joined structure between bullets.
    expect(result.rationale).toBe(
      "Vitest reported 2 failing test(s) across 2 failing suite(s):\n" +
        "- a.test.ts: test a: fail a\n" +
        "- b.test.ts: test b: fail b",
    )
  })
})
