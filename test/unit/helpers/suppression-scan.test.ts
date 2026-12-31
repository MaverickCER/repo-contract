import * as ts from "typescript"
import { describe, expect, it } from "vitest"
import {
  canonicalizeComment,
  coverageRecognizer,
  discoverSuppressionsInFile,
  eslintRecognizer,
  prettierRecognizer,
  strykerRecognizer,
  typescriptRecognizer,
} from "../../../src/helpers/suppression-scan.js"
import type { CommentKind } from "../../../src/helpers/suppression-scan.js"

describe("canonicalizeComment", () => {
  it.each<[string, CommentKind, string]>([
    ["//x", "single", "x"],
    ["//  x  ", "single", "x"],
    ["// * x", "single", "* x"],
    ["/* a */", "multi", "a"],
    ["/* eslint-disable foo", "multi", "eslint-disable foo"],
    ["/*\n * a\n * b\n */", "multi", "a b"],
  ])("reduces %j (%s) to %j", (raw, kind, expected) => {
    expect(canonicalizeComment(raw, kind)).toBe(expected)
  })

  it("refuses a kind that is neither single nor multi", () => {
    expect(() => canonicalizeComment("/* a */", "block" as CommentKind)).toThrow(
      new TypeError('canonicalizeComment: kind is "single" or "multi", not "block".'),
    )
  })
})

describe("the recognizers' rule lists and reasons", () => {
  it.each([
    ["eslint-disable", ["*"], ""],
    ["eslint-disable -- why", ["*"], "why"],
    ["eslint-disable a, b -- why -- more", ["a", "b"], "why -- more"],
    ["eslint-disable-line a --why", ["a"], "why"],
    ["eslint-disable-next-line a,b", ["a", "b"], ""],
  ])("reads %j as eslint %j with reason %j", (text, rule, reason) => {
    expect(eslintRecognizer(text)).toStrictEqual({ domain: "eslint", rule, reason })
  })

  it("reads an eslint rule list of only separators as no directive", () => {
    expect(eslintRecognizer("eslint-disable , -- x")).toBeUndefined()
  })

  it("trims the reason after a TypeScript or Prettier directive", () => {
    expect(typescriptRecognizer("@ts-ignore  two spaces")?.reason).toBe("two spaces")
    expect(prettierRecognizer("prettier-ignore  two spaces")?.reason).toBe("two spaces")
  })

  it.each([
    ["v8 ignore next 12 -- why", "why"],
    ["v8 ignore next -- keep 3 lines", "keep 3 lines"],
    ["c8 ignore next 3", ""],
  ])("drops only a leading line count from %j", (text, reason) => {
    expect(coverageRecognizer(text)?.reason).toBe(reason)
  })

  it.each([
    ["Stryker disable", ["all"], ""],
    ["Stryker disable next-line", ["all"], ""],
    ["Stryker disable next-line all: why", ["all"], "why"],
    ["Stryker disable A,B: why", ["A", "B"], "why"],
    ["Stryker disable A -- why: more", ["A"], "why: more"],
    ["Stryker disable A:  why -- more", ["A"], "why -- more"],
    ["Stryker disable A,: x", ["A"], "x"],
    ["Stryker disable  A", ["A"], ""],
    ["Stryker disable :", ["all"], ""],
  ])("reads %j as stryker %j with reason %j", (text, rule, reason) => {
    expect(strykerRecognizer(text)).toStrictEqual({ domain: "stryker", rule, reason })
  })
})

describe("discoverSuppressionsInFile's scan", () => {
  const lines = (file: string, text: string) =>
    discoverSuppressionsInFile(ts, file, text).map((found) => found.line)

  it("reads `</` as one token in a .tsx or .jsx file, whatever its case, and not in a .ts file", () => {
    const text = "x = a <// eslint-disable-line no-console\n"
    expect(lines("a.ts", text)).toEqual([1])
    expect(lines("a.js", text)).toEqual([1])
    for (const file of ["a.tsx", "a.jsx", "A.TSX", "b.Jsx"]) expect(lines(file, text)).toEqual([])
  })

  it("does not take a string that holds directive words for a comment", () => {
    expect(lines("a.ts", "const s = 'xeslint-disable foo'\n")).toEqual([])
  })

  it("reads a star after // as part of a single-line comment", () => {
    expect(lines("a.ts", "// * eslint-disable-line no-console\n")).toEqual([])
    expect(lines("a.ts", "/* * eslint-disable-line no-console */\n")).toEqual([1])
  })

  it.each([
    ["a closing brace", "function f() {}\n"],
    ["an object inside a substitution", "const s = `${ {a: 1} }`\n"],
    ["two substitutions", "const s = `${a}${b}`\n"],
    ["a template inside a block", "function f() { const s = `${a}` }\n"],
    ["a template inside a substitution", "const s = `${`${a}`}`\n"],
  ])("finds the comment after %s", (_name, code) => {
    expect(lines("a.ts", `${code}// eslint-disable-next-line no-console\n`)).toEqual([2])
  })

  it("finds a comment inside a substitution after an object's closing brace, which does not end the substitution", () => {
    expect(lines("a.ts", "const s = `${ {a: 1} /* eslint-disable-line no-console */ }`\n")).toEqual(
      [1],
    )
  })

  it("reads files where every token is one character, and an empty file", () => {
    expect(lines("a.ts", "{}")).toEqual([])
    expect(lines("a.ts", "")).toEqual([])
    expect(lines("a.ts", `${"{}".repeat(500)}\n// eslint-disable-line no-console`)).toEqual([2])
  })

  it("counts lines across CRLF line ends", () => {
    expect(lines("a.ts", "a\r\nb\r\n// eslint-disable-line no-console\r\n")).toEqual([3])
  })
})
