import { describe, expect, it } from "vitest"
import { createE2eCheck } from "../../../src/presets/e2e.js"
import { enoentEvidence, fakeContext, fakeCheckEvidence } from "./fixtures.js"

/** A well-formed entry; each malformed case below breaks one field of it. */
const SPEC = { title: "t", ok: false, tests: [] }

describe("e2e preset", () => {
  it("shells out to playwright test --reporter=json", () => {
    expect(createE2eCheck().run).toEqual(["playwright", "test", "--reporter=json"])
    expect(createE2eCheck().output).toEqual({ format: "json" })
  })

  it("fails with an actionable message when @playwright/test is not installed", async () => {
    const result = await createE2eCheck().policy(fakeContext(enoentEvidence("playwright")))
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("`@playwright/test`")
  })

  it("fails when output could not be parsed as JSON", async () => {
    const result = await createE2eCheck().policy(
      fakeContext(fakeCheckEvidence({ output: { format: "json", success: false, error: "bad" } })),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "Playwright output could not be parsed as JSON.",
    })
  })

  it("fails when output is entirely absent (not just success: false)", async () => {
    const result = await createE2eCheck().policy(
      fakeContext(fakeCheckEvidence({ output: undefined })),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "Playwright output could not be parsed as JSON.",
    })
  })

  it("fails when stats is missing from an otherwise-parsed report", async () => {
    const result = await createE2eCheck().policy(
      fakeContext(fakeCheckEvidence({ output: { format: "json", success: true, value: {} } })),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "Playwright produced invalid JSON report data.",
    })
  })

  it.each([
    ["null", null],
    ["a primitive", 42],
  ])("fails without throwing when the parsed value is %s", async (_label, value) => {
    const result = await createE2eCheck().policy(
      fakeContext(fakeCheckEvidence({ output: { format: "json", success: true, value } })),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "Playwright produced invalid JSON report data.",
    })
  })

  it.each([
    ["suites is not a list", {}],
    ["a suite is null", [null]],
    ["a suite has no title", [{ specs: [] }]],
    ["a suite's specs is not a list", [{ title: "s", specs: {} }]],
    ["a spec is null", [{ title: "s", specs: [null] }]],
    ["a spec's ok is text", [{ title: "s", specs: [{ ...SPEC, ok: "no" }] }]],
    ["a spec has no title", [{ title: "s", specs: [{ ...SPEC, title: undefined }] }]],
    ["a spec's line is text", [{ title: "s", specs: [{ ...SPEC, line: "3" }] }]],
    ["a spec's file is a number", [{ title: "s", specs: [{ ...SPEC, file: 3 }] }]],
    ["a test is null", [{ title: "s", specs: [{ ...SPEC, tests: [null] }] }]],
    [
      "a test's results is not a list",
      [
        {
          title: "s",
          specs: [{ ...SPEC, tests: [{ results: 1 }] }],
        },
      ],
    ],
    [
      "a result is null",
      [
        {
          title: "s",
          specs: [{ ...SPEC, tests: [{ results: [null] }] }],
        },
      ],
    ],
    [
      "an error message is a number",
      [
        {
          title: "s",
          specs: [
            {
              ...SPEC,
              tests: [{ results: [{ error: { message: 5 } }] }],
            },
          ],
        },
      ],
    ],
    ["a nested suite is null", [{ title: "s", specs: [], suites: [null] }]],
  ])("fails without throwing when %s", async (_label, suites) => {
    const result = await createE2eCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: { stats: { expected: 0, unexpected: 1, flaky: 0, skipped: 0 }, suites },
          },
        }),
      ),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "Playwright produced invalid JSON report data.",
    })
  })

  it("passes when unexpected and flaky are both 0", async () => {
    const result = await createE2eCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: { stats: { expected: 8, unexpected: 0, flaky: 0, skipped: 0 }, suites: [] },
          },
        }),
      ),
    )
    expect(result).toEqual({
      outcome: "pass",
      rationale: "Playwright completed 8 test(s) with 0 unexpected failures.",
    })
  })

  it.each([
    ["no test matched", 0, "Playwright ran 0 tests (0 skipped)."],
    ["every test was skipped", 3, "Playwright ran 0 tests (3 skipped)."],
  ])("fails (not passes) when %s: 0 tests ran", async (_label, skipped, prefix) => {
    const result = await createE2eCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: { stats: { expected: 0, unexpected: 0, flaky: 0, skipped }, suites: [] },
          },
        }),
      ),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: `${prefix} Check that testDir/testMatch, --grep and --project select the intended tests.`,
    })
  })

  it("reports 0 skipped when a 0-test report has no numeric skipped counter", async () => {
    const result = await createE2eCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: { stats: { expected: 0, unexpected: 0, flaky: 0, skipped: "3" }, suites: [] },
          },
        }),
      ),
    )
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("Playwright ran 0 tests (0 skipped).")
  })

  it("passes when only a flaky-free single test ran (the 0-test guard counts every run test)", async () => {
    const result = await createE2eCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: { stats: { expected: 1, unexpected: 0, flaky: 0, skipped: 0 }, suites: [] },
          },
        }),
      ),
    )
    expect(result.outcome).toBe("pass")
  })

  it.each([
    ["equal expected and unexpected counts", { expected: 2, unexpected: 2, flaky: 0 }, "fail"],
    ["equal expected and flaky counts", { expected: 1, unexpected: 0, flaky: 1 }, "warn"],
    ["only flaky tests", { expected: 0, unexpected: 0, flaky: 1 }, "warn"],
  ])("does not treat a report with %s as a 0-test run", async (_label, counts, outcome) => {
    const result = await createE2eCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: { stats: { ...counts, skipped: 0 }, suites: [] },
          },
        }),
      ),
    )
    expect(result.outcome).toBe(outcome)
    expect(result.rationale).not.toContain("ran 0 tests")
  })

  it("fails as invalid data when stats.expected is not a number", async () => {
    const result = await createE2eCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: { stats: { unexpected: 0, flaky: 0, skipped: 0 }, suites: [] },
          },
        }),
      ),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "Playwright produced invalid JSON report data.",
    })
  })

  it("warns when unexpected is 0 but flaky is greater than 0", async () => {
    const result = await createE2eCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: { stats: { expected: 8, unexpected: 0, flaky: 2, skipped: 0 }, suites: [] },
          },
        }),
      ),
    )
    expect(result.outcome).toBe("warn")
    expect(result.rationale).toBe(
      "Playwright completed with 2 flaky test(s) that eventually passed on retry.",
    )
  })

  it("fails with exactly the header and no detail lines when unexpected > 0 but no suites carry a failing spec", async () => {
    // A data inconsistency by construction (stats say 1 unexpected, but no
    // spec in the tree is actually !ok): proves collectFailingSpecs
    // genuinely starts from an empty list, not a placeholder.
    const result = await createE2eCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: { stats: { expected: 0, unexpected: 1, flaky: 0, skipped: 0 }, suites: [] },
          },
        }),
      ),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "Playwright reported 1 unexpected failure(s):",
    })
  })

  it("fails and lists failing specs recursively across nested suites, joined by newline, rendering error message when present", async () => {
    const report = {
      stats: { expected: 1, unexpected: 2, flaky: 0, skipped: 0 },
      suites: [
        {
          title: "chromium",
          specs: [],
          suites: [
            {
              title: "login.spec.ts",
              specs: [
                {
                  title: "logs in",
                  file: "login.spec.ts",
                  line: 12,
                  ok: false,
                  tests: [{ results: [{ status: "failed", error: { message: "  timeout  " } }] }],
                },
                { title: "logs out", file: "login.spec.ts", ok: true, tests: [] },
              ],
            },
          ],
        },
        {
          title: "firefox",
          specs: [{ title: "broken elsewhere", ok: false, tests: [] }],
        },
      ],
    }
    const result = await createE2eCheck().policy(
      fakeContext(fakeCheckEvidence({ output: { format: "json", success: true, value: report } })),
    )

    expect(result.outcome).toBe("fail")
    expect(result.rationale).toBe(
      [
        "Playwright reported 2 unexpected failure(s):",
        "- login.spec.ts:12 logs in: timeout",
        "- firefox broken elsewhere",
      ].join("\n"),
    )
  })

  it("falls back to suite.title when a failing spec has no file, and omits the message suffix entirely when the last result has no error", async () => {
    const report = {
      stats: { expected: 0, unexpected: 1, flaky: 0, skipped: 0 },
      suites: [
        {
          title: "anonymous suite",
          specs: [
            {
              title: "broken",
              ok: false,
              tests: [{ results: [{ status: "failed" }] }],
            },
          ],
        },
      ],
    }
    const result = await createE2eCheck().policy(
      fakeContext(fakeCheckEvidence({ output: { format: "json", success: true, value: report } })),
    )

    expect(result.rationale).toBe(
      ["Playwright reported 1 unexpected failure(s):", "- anonymous suite broken"].join("\n"),
    )
  })

  it("treats a missing suite.specs, spec.tests, and test.results as empty rather than throwing", async () => {
    const report = {
      stats: { expected: 0, unexpected: 1, flaky: 0, skipped: 0 },
      suites: [
        // No `specs` at all on this suite: only its nested suite carries one.
        {
          title: "outer",
          suites: [
            {
              title: "inner",
              specs: [
                // No `tests` at all on this spec.
                { title: "no tests field", file: "f.spec.ts", ok: false },
                // `tests` present, but its one entry has no `results` field.
                { title: "no results field", file: "f.spec.ts", ok: false, tests: [{}] },
              ],
            },
          ],
        },
      ],
    }
    const result = await createE2eCheck().policy(
      fakeContext(fakeCheckEvidence({ output: { format: "json", success: true, value: report } })),
    )

    expect(result.rationale).toBe(
      [
        "Playwright reported 1 unexpected failure(s):",
        "- f.spec.ts no tests field",
        "- f.spec.ts no results field",
      ].join("\n"),
    )
  })

  it("treats a report with no suites field at all as zero failing specs, not a throw", async () => {
    const result = await createE2eCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: { stats: { expected: 0, unexpected: 1, flaky: 0, skipped: 0 } },
          },
        }),
      ),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "Playwright reported 1 unexpected failure(s):",
    })
  })

  it("does not throw when the last result's error has no message field", async () => {
    const report = {
      stats: { expected: 0, unexpected: 1, flaky: 0, skipped: 0 },
      suites: [
        {
          title: "s",
          specs: [
            {
              title: "broken",
              file: "f.spec.ts",
              ok: false,
              tests: [{ results: [{ status: "failed", error: {} }] }],
            },
          ],
        },
      ],
    }
    const result = await createE2eCheck().policy(
      fakeContext(fakeCheckEvidence({ output: { format: "json", success: true, value: report } })),
    )
    expect(result.rationale).toBe(
      ["Playwright reported 1 unexpected failure(s):", "- f.spec.ts broken"].join("\n"),
    )
  })

  it("uses the last result's error, not an earlier retry's, when a spec has multiple results", async () => {
    const report = {
      stats: { expected: 0, unexpected: 1, flaky: 0, skipped: 0 },
      suites: [
        {
          title: "s",
          specs: [
            {
              title: "flaky-then-fails",
              file: "f.spec.ts",
              ok: false,
              tests: [
                {
                  results: [
                    { status: "failed", error: { message: "first attempt error" } },
                    { status: "failed", error: { message: "final attempt error" } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    }
    const result = await createE2eCheck().policy(
      fakeContext(fakeCheckEvidence({ output: { format: "json", success: true, value: report } })),
    )

    expect(result.rationale).toContain("final attempt error")
    expect(result.rationale).not.toContain("first attempt error")
  })

  it("renders a failing spec with an empty results array without throwing", async () => {
    const report = {
      stats: { expected: 0, unexpected: 1, flaky: 0, skipped: 0 },
      suites: [
        {
          title: "s",
          specs: [{ title: "broken", file: "f.spec.ts", ok: false, tests: [{ results: [] }] }],
        },
      ],
    }
    const result = await createE2eCheck().policy(
      fakeContext(fakeCheckEvidence({ output: { format: "json", success: true, value: report } })),
    )

    expect(result.rationale).toBe(
      ["Playwright reported 1 unexpected failure(s):", "- f.spec.ts broken"].join("\n"),
    )
  })
})
