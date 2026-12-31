import fc from "fast-check"
import * as ts from "typescript"
import { describe, expect, it } from "vitest"
import { walkCommentTokens } from "../../src/helpers/walk-comment-tokens.js"

/**
 * walkCommentTokens reads a template's text after each substitution itself. This compares it with the parser's own
 * way of resuming a template, TypeScript's reScanTemplateToken, over random template texts: the same comments must
 * come out at the same places, escapes, stray `$` and `{`, nested templates and unclosed ones included.
 */
const PIECES = [
  "${",
  "}",
  "`",
  "a",
  " ",
  "{",
  "\n",
  "$",
  "{$",
  "/* c */",
  "// c\n",
  "\\`",
  "\\$",
  "\\\\",
  "\\",
  "\\u{41}",
  "\\x4",
]

/** Each comment the walk reports over `text`, with its position. */
const listWalked = (text: string): string[] => {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, text)
  const comments: string[] = []
  walkCommentTokens(ts, scanner, text.length + 1, () => {
    comments.push(`${String(scanner.getTokenStart())} ${scanner.getTokenText()}`)
  })
  return comments
}

/** Each comment over `text`, with its position, resuming every template with the scanner's own rescan. */
const listRescanned = (text: string): string[] => {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, text)
  const comments: string[] = []
  const outer: number[] = []
  let depth = 0
  let kind = scanner.scan()
  for (let turn = 0; turn <= text.length + 1; turn += 1) {
    if (kind === ts.SyntaxKind.EndOfFileToken) return comments
    if (
      kind === ts.SyntaxKind.SingleLineCommentTrivia ||
      kind === ts.SyntaxKind.MultiLineCommentTrivia
    ) {
      comments.push(`${String(scanner.getTokenStart())} ${scanner.getTokenText()}`)
    } else if (kind === ts.SyntaxKind.TemplateHead) {
      outer.push(depth)
      depth = 0
    } else if (kind === ts.SyntaxKind.OpenBraceToken) {
      depth += 1
    } else if (kind === ts.SyntaxKind.CloseBraceToken && depth === 0 && outer.length > 0) {
      kind = scanner.reScanTemplateToken(false)
      if (kind === ts.SyntaxKind.TemplateTail) depth = outer.pop() ?? 0
    } else if (kind === ts.SyntaxKind.CloseBraceToken) {
      depth -= 1
    }
    kind = scanner.scan()
  }
  return [...comments, "overrun"]
}

describe("walkCommentTokens against TypeScript's own template rescan", () => {
  it("finds the same comments at the same places", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...PIECES), { maxLength: 16 }), (pieces) => {
        const text = `x = \`${pieces.join("")}`
        expect(listWalked(text)).toEqual(listRescanned(text))
      }),
      { numRuns: 5000 },
    )
  })

  it("compares texts where a comment follows a substitution's end, so the comparison is not vacuous", () => {
    const text = "x = `a${b}c` // after\n"
    expect(listRescanned(text)).toEqual(["13 // after"])
    expect(listWalked(text)).toEqual(listRescanned(text))
  })
})
