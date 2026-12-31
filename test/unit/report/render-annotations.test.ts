import { describe, expect, it } from "vitest"
import { renderAnnotations } from "../../../src/report/render-annotations.js"
import type { Verdict } from "../../../src/types.js"
import { verdict } from "./_fixture.js"

describe("renderAnnotations", () => {
  it("writes one command per fail or warn, sorted by id", () => {
    expect(renderAnnotations(verdict)).toBe(
      [
        "::warning title=docs::1 link unreachable",
        "::error title=tests::2 failing%0Afoo.test.ts%0A%0AFix: npm test%0ADocs: https://example.com/tests",
        "",
      ].join("\n"),
    )
  })

  it("is empty when everything passes", () => {
    expect(
      renderAnnotations({
        version: 2,
        passed: true,
        checks: { a: { outcome: "pass", rationale: "ok" } },
      }),
    ).toBe("")
  })

  it("escapes data with %, CR and LF only", () => {
    const v: Verdict = {
      version: 2,
      passed: false,
      checks: { a: { outcome: "fail", rationale: "100%\r\nx: y, z" } },
    }
    expect(renderAnnotations(v)).toBe("::error title=a::100%25%0D%0Ax: y, z\n")
  })

  it("escapes properties with colon and comma too", () => {
    const v: Verdict = {
      version: 2,
      passed: false,
      checks: { "a:b,c%d\ne\rf": { outcome: "warn", rationale: "r" } },
    }
    expect(renderAnnotations(v)).toBe("::warning title=a%3Ab%2Cc%25d%0Ae%0Df::r\n")
  })
})

describe("renderAnnotations inline locations", () => {
  const located = (rationale: string, outcome: "fail" | "warn" = "fail"): Verdict => ({
    version: 2,
    passed: false,
    checks: { lint: { outcome, rationale } },
  })

  it("adds one command per file:line:column line, after the check's own", () => {
    const text = renderAnnotations(
      located("2 problems\nsrc/a.ts:3:7 no-unused-vars: 'x' is unused\n- src/b.ts:10 [kind] bad"),
    )
    expect(text.split("\n")).toEqual([
      "::error title=lint::2 problems%0Asrc/a.ts:3:7 no-unused-vars: 'x' is unused%0A- src/b.ts:10 [kind] bad",
      "::error file=src/a.ts,line=3,col=7,title=lint::no-unused-vars: 'x' is unused",
      "::error file=src/b.ts,line=10,title=lint::[kind] bad",
      "",
    ])
  })

  it("uses ::warning for a warn and keeps the message when the line holds only a location", () => {
    expect(renderAnnotations(located("./src/c.ts:4", "warn"))).toContain(
      "::warning file=src/c.ts,line=4,title=lint::./src/c.ts:4\n",
    )
  })

  it("places an absolute path under the given root and drops one outside it", () => {
    const verdict = located("/repo/src/a.ts:1:2 x\n/elsewhere/b.ts:1:1 y\nC:\\repo\\c.ts:1:1 z")
    const text = renderAnnotations(verdict, { root: "/repo/" })
    expect(text).toContain("::error file=src/a.ts,line=1,col=2,title=lint::x\n")
    expect(text).not.toContain("file=/elsewhere")
    expect(text).not.toContain("b.ts,line")
    expect(renderAnnotations(verdict)).not.toContain("file=")
  })

  it("never places a path that climbs out of the repository, a line 0, or text without an extension", () => {
    const text = renderAnnotations(
      located("../x.ts:1:1 a\nsrc/a.ts:0:1 b\nREADME:3 c\nsee 12:30 today"),
    )
    expect(text).not.toContain("file=")
  })

  it("places a Windows absolute path under a Windows root, whatever its slashes", () => {
    const verdict = located("C:\\repo\\src\\a.ts:5:2 x\nD:/other/b.ts:1 y")
    for (const root of ["C:\\repo", "C:\\repo\\", "C:/repo//"]) {
      const text = renderAnnotations(verdict, { root })
      expect(text).toContain("::error file=src/a.ts,line=5,col=2,title=lint::x\n")
      expect(text).not.toContain("b.ts,line")
    }
  })

  it("does not read a drive letter without a slash after it as part of the file", () => {
    expect(renderAnnotations(located("a:b.ts:3 x"))).not.toContain("file=")
    expect(renderAnnotations(located("x:src/a.ts:3 y"))).not.toContain("file=")
  })

  it("turns backslashes in a relative path into slashes", () => {
    expect(renderAnnotations(located("src\\a.ts:3 x"))).toContain(
      "::error file=src/a.ts,line=3,title=lint::x\n",
    )
  })

  it("strips any run of spaces, colons and tabs between the location and the message", () => {
    const text = renderAnnotations(
      located("src/a.ts:1:2: one\nsrc/b.ts:3\ttwo\nsrc/c.ts:4 : \t three\nsrc/d.ts:5:four"),
    )
    expect(text.split("\n").slice(1)).toEqual([
      "::error file=src/a.ts,line=1,col=2,title=lint::one",
      "::error file=src/b.ts,line=3,title=lint::two",
      "::error file=src/c.ts,line=4,title=lint::three",
      "::error file=src/d.ts,line=5,title=lint::four",
      "",
    ])
  })

  it("drops a location that runs on into other text", () => {
    expect(renderAnnotations(located("src/a.ts:12abc d\nsrc/b.ts:3:4x e"))).not.toContain("file=")
  })

  it("uses the trimmed line as the message when the location stands alone", () => {
    expect(renderAnnotations(located("  src/c.ts:4  "))).toContain(
      "::error file=src/c.ts,line=4,title=lint::src/c.ts:4\n",
    )
  })

  it.each([
    ["a line 0", "src/a.ts:0:1 b"],
    ["a dotfile with no other dot", ".eslintrc:3 c"],
    ["a name with no dot", "Makefile:3 c"],
    ["an extension with other characters", "src/a.t-s:3 c"],
    ["an extension followed by other characters", "src/a.ts-x:3 c"],
    ["a name ending in a dot", "src/a.:3 c"],
    ["a time", "12:30 today"],
  ])("never places %s", (_name, line) => {
    expect(renderAnnotations(located(line))).not.toContain("file=")
  })

  it("places a dotfile that has an extension", () => {
    expect(renderAnnotations(located(".github/ci.yml:3 c"))).toContain(
      "::error file=.github/ci.yml,line=3,title=lint::c\n",
    )
  })

  it("escapes a located file and message, so neither starts a command", () => {
    const text = renderAnnotations(located("src/a,b.ts:1:1 50% ::stop-commands::x\nnext"))
    expect(text).toContain(
      "::error file=src/a%2Cb.ts,line=1,col=1,title=lint::50%25 ::stop-commands::x\n",
    )
  })
})
