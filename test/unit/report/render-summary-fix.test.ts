// The summary prints a policy's `fix` after the rationale, so the next step is the last thing a reader sees.
import { describe, expect, it } from "vitest"
import { renderMarkdownSummary } from "../../../src/report/render-summary.js"
import type { PolicyResult, Verdict } from "../../../src/types.js"

const verdictOf = (checks: Record<string, PolicyResult>): Verdict => ({
  version: 2,
  passed: !Object.values(checks).some((result) => result.outcome === "fail"),
  checks,
})

describe("renderMarkdownSummary() with a fix", () => {
  it("prints a failing check's command and docs link after its rationale", () => {
    const md = renderMarkdownSummary(
      verdictOf({
        lint: {
          outcome: "fail",
          rationale: "src/a.ts:3:1 no-unused-vars",
          fix: {
            command: "npx eslint . --fix",
            docs: "https://eslint.org/docs/latest/rules/no-unused-vars",
          },
        },
      }),
    )
    expect(md).toContain(
      "#### lint\n\n```text\nsrc/a.ts:3:1 no-unused-vars\n```\n\nFix: `npx eslint . --fix`\n\nDocs: <https://eslint.org/docs/latest/rules/no-unused-vars>\n",
    )
  })

  it("appends a warning's command to its row", () => {
    const md = renderMarkdownSummary(
      verdictOf({
        docs: { outcome: "warn", rationale: "1 stale link", fix: { command: "npm run docs" } },
      }),
    )
    expect(md).toContain("- **docs**: `1 stale link` Fix: `npm run docs`")
  })

  it("prints nothing for a passing check's fix", () => {
    const md = renderMarkdownSummary(
      verdictOf({
        lint: { outcome: "pass", rationale: "Clean.", fix: { command: "npx eslint . --fix" } },
      }),
    )
    expect(md).not.toContain("Fix:")
  })

  it.each([
    ["a relative path", "GUIDE.md#lint", "Docs: `GUIDE.md#lint`"],
    ["a javascript: URL", "javascript:alert(1)", "Docs: `javascript:alert(1)`"],
    ["an http URL with a space", "https://example.com/a b", "Docs: `https://example.com/a b`"],
    ["a URL with an angle bracket", "https://example.com/<x>", "Docs: `https://example.com/<x>`"],
  ])("shows %s as plain text, not a link", (_label, docs, expected) => {
    const md = renderMarkdownSummary(
      verdictOf({ lint: { outcome: "fail", rationale: "x", fix: { docs } } }),
    )
    expect(md).toContain(expected)
    expect(md).not.toContain("Fix:")
  })

  it("keeps a command's backticks and markup as written", () => {
    const md = renderMarkdownSummary(
      verdictOf({
        lint: { outcome: "fail", rationale: "x", fix: { command: "echo `date` <b>@team</b>" } },
      }),
    )
    expect(md).toContain("Fix: ``echo `date` <b>@team</b>``")
  })
})

describe("renderMarkdownSummary() docs link", () => {
  it("shows text before an https URL as plain text, not a link", () => {
    const md = renderMarkdownSummary(
      verdictOf({
        lint: { outcome: "fail", rationale: "x", fix: { docs: "see https://example.com/a" } },
      }),
    )
    expect(md).toContain("Docs: `see https://example.com/a`")
    expect(md).not.toContain("<see")
  })

  it("leaves a blank line after the docs link", () => {
    const md = renderMarkdownSummary(
      verdictOf({
        lint: { outcome: "fail", rationale: "x", fix: { docs: "https://example.com/a" } },
        types: { outcome: "fail", rationale: "y" },
      }),
    )
    expect(md).toContain("Docs: <https://example.com/a>\n\n#### types")
  })
})
