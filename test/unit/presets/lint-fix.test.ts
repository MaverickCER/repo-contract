// The lint preset offers `eslint --fix` as its next step only when ESLint reports a fixable problem.
import { describe, expect, it } from "vitest"
import { createLintCheck } from "../../../src/presets/lint.js"
import { fakeCheckEvidence, fakeContext } from "./fixtures.js"

const message = {
  ruleId: "semi",
  severity: 2 as const,
  message: "Missing semicolon.",
  line: 1,
  column: 9,
}

function eslintRun(file: Record<string, unknown>, exitCode = 1) {
  return fakeContext(
    fakeCheckEvidence({
      exitCode,
      output: { format: "json", success: true, value: [{ filePath: "src/a.ts", ...file }] },
    }),
  )
}

describe("lint preset fix", () => {
  it("offers eslint --fix on the linted path when ESLint can fix an error", async () => {
    const result = await createLintCheck({ path: "src" }).policy(
      eslintRun({
        messages: [message],
        errorCount: 1,
        warningCount: 0,
        fixableErrorCount: 1,
        fixableWarningCount: 0,
      }),
    )
    expect(result.outcome).toBe("fail")
    expect(result.fix).toEqual({ command: "npx eslint src --fix" })
  })

  it("offers it for a fixable warning", async () => {
    const result = await createLintCheck().policy(
      eslintRun({
        messages: [{ ...message, severity: 1 }],
        errorCount: 0,
        warningCount: 1,
        fixableErrorCount: 0,
        fixableWarningCount: 1,
      }),
    )
    expect(result.outcome).toBe("warn")
    expect(result.fix).toEqual({ command: "npx eslint . --fix" })
  })

  it.each([
    ["ESLint can fix nothing", { fixableErrorCount: 0, fixableWarningCount: 0 }],
    ["ESLint does not report fixable counts", {}],
  ])("offers no fix when %s", async (_label, counts) => {
    const result = await createLintCheck().policy(
      eslintRun({ messages: [message], errorCount: 1, warningCount: 0, ...counts }),
    )
    expect(result.outcome).toBe("fail")
    expect(result.fix?.command).toBeUndefined()
  })

  it("quotes a path a shell would split", async () => {
    const result = await createLintCheck({ path: "my src/it's" }).policy(
      eslintRun({
        messages: [message],
        errorCount: 1,
        warningCount: 0,
        fixableErrorCount: 1,
        fixableWarningCount: 0,
      }),
    )
    expect(result.fix).toEqual({ command: "npx eslint 'my src/it'\\''s' --fix" })
  })

  it("offers no command for a path with a line break, which one line cannot hold", async () => {
    const result = await createLintCheck({ path: "src\nlib" }).policy(
      eslintRun({
        messages: [message],
        errorCount: 1,
        warningCount: 0,
        fixableErrorCount: 1,
        fixableWarningCount: 0,
      }),
    )
    expect(result.outcome).toBe("fail")
    expect(result.fix?.command).toBeUndefined()
  })

  it("offers no fix on a pass", async () => {
    const result = await createLintCheck().policy(
      eslintRun(
        {
          messages: [],
          errorCount: 0,
          warningCount: 0,
          fixableErrorCount: 0,
          fixableWarningCount: 0,
        },
        0,
      ),
    )
    expect(result).toEqual({ outcome: "pass", rationale: expect.any(String) as string })
  })
})
