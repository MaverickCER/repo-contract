import { describe, expect, it } from "vitest"
import { pathGlobMatches } from "../../../../bin/scans/glob.mjs"

describe("pathGlobMatches: the scans' path glob, with no RegExp", () => {
  it.each([
    ["a.ts", "a.ts", true],
    ["a.ts", "b.ts", false],
    ["src/a.ts", "src/*.ts", true],
    ["src/x/a.ts", "src/*.ts", false],
    ["src/x/a.ts", "src/**", true],
    ["src/x/a.ts", "src/**/a.ts", true],
    ["src/a.ts", "src/**/a.ts", true],
    ["a.ts", "**/a.ts", true],
    ["deep/er/a.ts", "**/a.ts", true],
    ["deep/er/ba.ts", "**/a.ts", false],
    ["a.ts", "?.ts", true],
    ["ab.ts", "?.ts", false],
    ["/.ts", "?.ts", false],
    ["x/y", "x*y", false],
    ["x/y", "x**y", true],
    ["app.min.js", "**/*min.js", true],
    ["notes~", "**/*~", true],
  ])("%s against %s is %s", (value, glob, expected) => {
    expect(pathGlobMatches(value, glob)).toBe(expected)
  })

  it("reads \\x as the literal x, so a glob character can be matched as itself", () => {
    expect(pathGlobMatches("a*b", "a\\*b")).toBe(true)
    expect(pathGlobMatches("axb", "a\\*b")).toBe(false)
    expect(pathGlobMatches("a b", "a\\ b")).toBe(true)
  })

  it("treats brackets and braces as plain characters, as CODEOWNERS does", () => {
    expect(pathGlobMatches("[ab].ts", "[ab].ts")).toBe(true)
    expect(pathGlobMatches("a.ts", "[ab].ts")).toBe(false)
    expect(pathGlobMatches("{a,b}.ts", "{a,b}.ts")).toBe(true)
    expect(pathGlobMatches("a.ts", "{a,b}.ts")).toBe(false)
  })

  it("takes time linear in the path for a glob of many stars, where a backtracking matcher would not", () => {
    const value = `${"a".repeat(20_000)}b`
    const started = performance.now()
    expect(pathGlobMatches(value, `${"*a".repeat(30)}c`)).toBe(false)
    expect(performance.now() - started).toBeLessThan(2_000)
  })
})
