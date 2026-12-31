import { describe, expect, it } from "vitest"
import { createLintCheck } from "../../../src/presets/lint.js"
import { enoentEvidence, fakeContext, fakeCheckEvidence } from "./fixtures.js"

/** A well-formed entry; each malformed case below breaks one field of it. */
const MESSAGE = { ruleId: "r", severity: 2, message: "m", line: 1, column: 1 }

describe("lint preset", () => {
  it("defaults to path '.'", () => {
    expect(createLintCheck().run).toEqual(["eslint", ".", "--format", "json"])
  })

  it("threads a custom path option into the run command", () => {
    expect(createLintCheck({ path: "src" }).run).toEqual(["eslint", "src", "--format", "json"])
  })

  it("fails with an actionable message when eslint is not installed", async () => {
    const result = await createLintCheck().policy(fakeContext(enoentEvidence("eslint")))
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("`eslint`")
  })

  it("fails when output could not be parsed as JSON", async () => {
    const result = await createLintCheck().policy(
      fakeContext(fakeCheckEvidence({ output: { format: "json", success: false, error: "bad" } })),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "ESLint output could not be parsed as JSON.",
    })
  })

  it("fails when output is entirely absent (not just success: false)", async () => {
    const result = await createLintCheck().policy(
      fakeContext(fakeCheckEvidence({ output: undefined })),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "ESLint output could not be parsed as JSON.",
    })
  })

  it("passes when there are 0 errors and 0 warnings", async () => {
    const result = await createLintCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: [{ filePath: "a.ts", messages: [], errorCount: 0, warningCount: 0 }],
          },
        }),
      ),
    )
    expect(result).toEqual({
      outcome: "pass",
      rationale: "ESLint reported 0 errors and 0 warnings.",
    })
  })

  it.each([
    ["a non-array value", 42],
    ["an array element that is null", [null]],
    ["an array element with no messages array", [{ filePath: "a.ts" }]],
    ["an entry with no filePath", [{ messages: [] }]],
    ["a message that is null", [{ filePath: "a.ts", messages: [null] }]],
    [
      "a message with no line",
      [
        {
          filePath: "a.ts",
          messages: [{ ...MESSAGE, line: undefined }],
        },
      ],
    ],
    [
      "a message whose severity is text",
      [
        {
          filePath: "a.ts",
          messages: [{ ...MESSAGE, severity: "2" }],
        },
      ],
    ],
    [
      "a message with a numeric ruleId",
      [
        {
          filePath: "a.ts",
          messages: [{ ...MESSAGE, ruleId: 5 }],
        },
      ],
    ],
    [
      "a message with no text",
      [
        {
          filePath: "a.ts",
          messages: [
            {
              ...MESSAGE,
              message: undefined,
            },
          ],
        },
      ],
    ],
    ["a fixable count that is text", [{ filePath: "a.ts", messages: [], fixableErrorCount: "1" }]],
  ])("fails with the parse-failure rationale (never throws) for %s", async (_label, value) => {
    const result = await createLintCheck().policy(
      fakeContext(fakeCheckEvidence({ output: { format: "json", success: true, value } })),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "ESLint output could not be parsed as JSON.",
    })
  })

  it("fails and lists errors (with exact header, joined by newline), ignoring warnings", async () => {
    const result = await createLintCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: [
              {
                filePath: "a.ts",
                errorCount: 2,
                warningCount: 1,
                messages: [
                  { ruleId: "no-console", severity: 2, message: "no console", line: 1, column: 1 },
                  { ruleId: "no-unused", severity: 1, message: "unused var", line: 2, column: 1 },
                  { ruleId: "eqeqeq", severity: 2, message: "use ===", line: 3, column: 1 },
                ],
              },
            ],
          },
        }),
      ),
    )
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toBe(
      [
        "ESLint reported 2 error(s):",
        "- a.ts:1:1 [no-console]: no console",
        "- a.ts:3:1 [eqeqeq]: use ===",
      ].join("\n"),
    )
  })

  it("warns (with exact header, joined by newline) when there are 0 errors but at least one warning", async () => {
    const result = await createLintCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: [
              {
                filePath: "a.ts",
                errorCount: 0,
                warningCount: 2,
                messages: [
                  { ruleId: null, severity: 1, message: "unused var", line: 2, column: 1 },
                  {
                    ruleId: "no-magic-numbers",
                    severity: 1,
                    message: "magic number",
                    line: 4,
                    column: 3,
                  },
                ],
              },
            ],
          },
        }),
      ),
    )
    expect(result.outcome).toBe("warn")
    expect(result.rationale).toBe(
      [
        "ESLint reported 0 errors but 2 warning(s):",
        "- a.ts:2:1: unused var",
        "- a.ts:4:3 [no-magic-numbers]: magic number",
      ].join("\n"),
    )
  })
})
