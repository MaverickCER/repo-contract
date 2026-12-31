import { describe, expect, it } from "vitest"
import { renderJunit } from "../../../src/report/render-junit.js"
import type { Verdict } from "../../../src/types.js"
import { evidence, verdict } from "./_fixture.js"

describe("renderJunit", () => {
  it("writes one suite with counts and one testcase per check sorted by id", () => {
    const xml = renderJunit(verdict, evidence)
    expect(xml).toBe(
      [
        `<?xml version="1.0" encoding="UTF-8"?>`,
        `<testsuites name="repo-contract" tests="3" failures="1" skipped="0" time="5.000">`,
        `  <testsuite name="repo-contract" tests="3" failures="1" skipped="0" time="5.000" timestamp="2026-01-01T00:00:00.000Z">`,
        `    <testcase classname="repo-contract" name="docs" time="0.010">`,
        `      <system-out>1 link unreachable</system-out>`,
        `    </testcase>`,
        `    <testcase classname="repo-contract" name="lint" time="1.234"/>`,
        `    <testcase classname="repo-contract" name="tests" time="4.000">`,
        `      <failure message="2 failing" type="fail">2 failing\nfoo.test.ts\n\nFix: npm test\nDocs: https://example.com/tests</failure>`,
        `    </testcase>`,
        `  </testsuite>`,
        `</testsuites>`,
        ``,
      ].join("\n"),
    )
  })

  it("uses zero times and no timestamp without evidence", () => {
    const xml = renderJunit(verdict)
    expect(xml).toContain(`time="0.000"`)
    expect(xml).not.toContain("timestamp")
    expect(xml).not.toContain(`time="1`)
    expect(xml).toContain(
      `  <testsuite name="repo-contract" tests="3" failures="1" skipped="0" time="0.000">\n`,
    )
  })

  it("honours a custom suite name", () => {
    const xml = renderJunit(verdict, undefined, { suiteName: "gate" })
    expect(xml).toContain(`<testsuite name="gate"`)
    expect(xml).toContain(`classname="gate"`)
  })

  it("rejects an empty suite name", () => {
    expect(() => renderJunit(verdict, undefined, { suiteName: "" })).toThrow(
      /renderJunit: suiteName must be a non-empty string/,
    )
  })

  it("escapes hostile text and strips characters XML 1.0 forbids", () => {
    const hostile: Verdict = {
      version: 2,
      passed: false,
      checks: {
        "a\"b<c>&'": {
          outcome: "fail",
          rationale: `x]]><script>&amp;"q"'s'\u0000\u0008\u000B\uFFFE\uD800ok\u{1F600}\ttab`,
        },
      },
    }
    const xml = renderJunit(hostile)
    expect(xml).toContain(`name="a&quot;b&lt;c&gt;&amp;&apos;"`)
    expect(xml).toContain(
      `x]]&gt;&lt;script&gt;&amp;amp;&quot;q&quot;&apos;s&apos;ok\u{1F600}\ttab</failure>`,
    )
    for (const bad of ["\u0000", "\u0008", "\u000B", "\uFFFE"]) expect(xml).not.toContain(bad)
    expect(xml).not.toContain("\uD800")
  })

  it("keeps every character at the edges of XML 1.0's allowed ranges, and drops the ones just outside", () => {
    const kept = ["\r", "\uD7FF", "\uE000", "\uFFFD", "\u{10000}", "\u{10FFFF}"]
    const dropped = ["\u001F", "\uDFFF", "\uFFFF"]
    const xml = renderJunit({
      version: 2,
      passed: false,
      checks: { edges: { outcome: "fail", rationale: `[${[...kept, ...dropped].join("|")}]` } },
    })
    expect(xml).toContain(`[${kept.join("|")}${"|".repeat(dropped.length)}]</failure>`)
  })

  it("puts only the first line in the failure message", () => {
    const xml = renderJunit(verdict)
    expect(xml).toContain(`message="2 failing" type="fail">2 failing\n`)
  })

  it("puts a one-line rationale in the failure message whole", () => {
    const xml = renderJunit({
      version: 2,
      passed: false,
      checks: { tests: { outcome: "fail", rationale: "2 failing" } },
    })
    expect(xml).toContain('<failure message="2 failing" type="fail">')
  })

  it("counts a warning as a pass, not a failure", () => {
    const xml = renderJunit({
      version: 2,
      passed: true,
      checks: { w: { outcome: "warn", rationale: "meh" } },
    })
    expect(xml).toContain(`failures="0"`)
    expect(xml).not.toContain("<failure")
  })
})
