import * as ts from "typescript"
import { describe, expect, it } from "vitest"
import { walkCommentTokens } from "../../../src/helpers/walk-comment-tokens.js"

/** The text of every comment the walk reports in `text`, with the turn limit callers use unless one is given. */
const getComments = (text: string, maxTurns = text.length + 1): string[] => {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, text)
  const comments: string[] = []
  walkCommentTokens(ts, scanner, maxTurns, (single) => {
    comments.push(`${single ? "single" : "multi"} ${scanner.getTokenText()}`)
  })
  return comments
}

describe("walkCommentTokens", () => {
  it("reports each comment in order, and whether it is a single-line one", () => {
    expect(getComments("/* a */ x // b\n")).toEqual(["multi /* a */", "single // b"])
  })

  it("ends at the file's end with a turn per token and one for the end, and throws one turn short", () => {
    expect(getComments("{}", 3)).toEqual([])
    expect(() => getComments("{}", 2)).toThrow(
      "discoverSuppressionsInFile: the TypeScript scanner did not reach the end of the file within one token per character. Please report it with the file.",
    )
  })

  it("reads a stray closing brace outside any template as a brace, so the comment after it is found", () => {
    expect(getComments("}\n// after\n")).toEqual(["single // after"])
  })

  it("restores the depth outside a template nested in a block inside a substitution", () => {
    expect(getComments("const s = `${ { a: `${b}` } /* inside */ }`\n// after\n")).toEqual([
      "multi /* inside */",
      "single // after",
    ])
  })

  it("skips escaped backticks and dollar signs, and a lone $ or {$, in a template's text", () => {
    expect(
      getComments("const s = `${a} \\` // no \\${ // no $ // no {$ // no ${b} // no`\n// after\n"),
    ).toEqual(["single // after"])
  })

  it("ends the template at the file's end when it never closes after a substitution", () => {
    expect(getComments("const s = `${a} // no")).toEqual([])
    expect(getComments("const s = `${a} \\")).toEqual([])
  })

  it("takes the template text after a substitution in the same turn as its closing brace", () => {
    const text = "`${a}bcdef`"
    // Tokens: the head, a, the closing brace with the text after it, the end of file.
    expect(getComments(text, 4)).toEqual([])
    expect(() => getComments(text, 3)).toThrow("did not reach the end of the file")
  })

  it("reads code again inside the next substitution of the same template", () => {
    expect(getComments("const s = `${a} x ${ /* in */ { b } }`\n// after\n")).toEqual([
      "multi /* in */",
      "single // after",
    ])
  })

  it("resumes a template after each of several substitutions", () => {
    expect(getComments("const s = `${a} // not a comment ${b}`\n// after\n")).toEqual([
      "single // after",
    ])
  })
})
