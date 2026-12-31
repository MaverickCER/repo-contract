import { describe, expect, it } from "vitest"
import { createStylelintCheck } from "../../../src/presets/stylelint.js"
import { enoentEvidence, fakeContext, fakeCheckEvidence } from "./fixtures.js"

/** A well-formed entry; each malformed case below breaks one field of it. */
const WARNING = { line: 1, column: 1, rule: "r", severity: "error", text: "t" }

describe("stylelint preset", () => {
  it("defaults to glob '**/*.{css,scss}'", () => {
    expect(createStylelintCheck().run).toEqual([
      "stylelint",
      "**/*.{css,scss}",
      "--formatter",
      "json",
    ])
  })

  it("threads a custom glob option into the run command", () => {
    expect(createStylelintCheck({ glob: "**/*.less" }).run).toEqual([
      "stylelint",
      "**/*.less",
      "--formatter",
      "json",
    ])
  })

  it("fails with an actionable message when stylelint is not installed", async () => {
    const result = await createStylelintCheck().policy(fakeContext(enoentEvidence("stylelint")))
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("`stylelint`")
  })

  it("fails when output could not be parsed as JSON", async () => {
    const result = await createStylelintCheck().policy(
      fakeContext(fakeCheckEvidence({ output: { format: "json", success: false, error: "bad" } })),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "stylelint output could not be parsed as JSON.",
    })
  })

  it.each([
    ["a non-array value", 42],
    ["an entry that is null", [null]],
    ["an entry with no warnings list", [{ source: "a.css" }]],
    ["a source that is not text", [{ source: 5, warnings: [] }]],
    ["a warning that is null", [{ warnings: [null] }]],
    [
      "a warning with no line",
      [
        {
          warnings: [{ ...WARNING, line: undefined }],
        },
      ],
    ],
    [
      "a warning with no rule",
      [
        {
          warnings: [{ ...WARNING, rule: undefined }],
        },
      ],
    ],
    [
      "a warning with an unknown severity",
      [
        {
          warnings: [
            {
              ...WARNING,
              severity: "fatal",
            },
          ],
        },
      ],
    ],
    [
      "a warning with no text",
      [
        {
          warnings: [{ ...WARNING, text: undefined }],
        },
      ],
    ],
  ])("fails with the parse-failure rationale (never throws) for %s", async (_label, value) => {
    const result = await createStylelintCheck().policy(
      fakeContext(fakeCheckEvidence({ output: { format: "json", success: true, value } })),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "stylelint output could not be parsed as JSON.",
    })
  })

  it("fails when output is entirely absent (not just success: false)", async () => {
    const result = await createStylelintCheck().policy(
      fakeContext(fakeCheckEvidence({ output: undefined })),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "stylelint output could not be parsed as JSON.",
    })
  })

  it("appends stylelint's printed output to the parse-failure rationale when it wrote to stderr", async () => {
    const result = await createStylelintCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          exitCode: 2,
          stderr: "Error: No configuration provided for stylelint\n",
          output: { format: "json", success: false, error: "Unexpected end of JSON input" },
        }),
      ),
    )
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("stylelint printed:")
    expect(result.rationale).toContain("No configuration provided for stylelint")
  })

  it("passes when there are 0 warnings across all files", async () => {
    const result = await createStylelintCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: [{ source: "a.css", errored: false, warnings: [] }],
          },
        }),
      ),
    )
    expect(result).toEqual({
      outcome: "pass",
      rationale: "stylelint reported 0 errors and 0 warnings.",
    })
  })

  it("fails and lists error-severity warnings only, exact header and newline join, across multiple files", async () => {
    const result = await createStylelintCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: [
              {
                source: "a.css",
                errored: true,
                warnings: [
                  {
                    line: 3,
                    column: 1,
                    rule: "color-no-invalid-hex",
                    severity: "error",
                    text: "bad hex",
                  },
                  {
                    line: 5,
                    column: 1,
                    rule: "no-empty-source",
                    severity: "warning",
                    text: "empty",
                  },
                ],
              },
              {
                source: "b.css",
                errored: true,
                warnings: [
                  { line: 1, column: 2, rule: "no-dupe", severity: "error", text: "dupe" },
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
        "stylelint reported 2 error(s):",
        "- a.css:3:1 [color-no-invalid-hex]: bad hex",
        "- b.css:1:2 [no-dupe]: dupe",
      ].join("\n"),
    )
  })

  it("falls back to '<unknown file>' when a file result carries no source", async () => {
    const result = await createStylelintCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: [
              {
                errored: true,
                warnings: [{ line: 1, column: 1, rule: "r", severity: "error", text: "t" }],
              },
            ],
          },
        }),
      ),
    )
    expect(result.rationale).toContain("<unknown file>:1:1 [r]: t")
  })

  it("warns (exact header and newline join) when there are 0 errors but multiple warnings", async () => {
    const result = await createStylelintCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: [
              {
                source: "a.css",
                errored: false,
                warnings: [
                  {
                    line: 5,
                    column: 1,
                    rule: "no-empty-source",
                    severity: "warning",
                    text: "empty",
                  },
                  { line: 6, column: 1, rule: "other", severity: "warning", text: "other issue" },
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
        "stylelint reported 0 errors but 2 warning(s):",
        "- a.css:5:1 [no-empty-source]: empty",
        "- a.css:6:1 [other]: other issue",
      ].join("\n"),
    )
  })
})
