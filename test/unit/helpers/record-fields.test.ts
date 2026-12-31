import { describe, expect, it } from "vitest"
import { checkPositiveInteger, checkRepoPath } from "../../../src/helpers/record-fields.js"

describe("checkRepoPath", () => {
  it.each(["src/a.ts", "a", "src/..a/b..ts", "C/x"])("takes %j", (file) => {
    const errors: string[] = []
    expect([checkRepoPath(file, "exceptions[0]", errors), errors]).toEqual([true, []])
  })

  it.each([
    "",
    "/etc/hosts",
    "C:/x",
    "c:\\x",
    "src\\a.ts",
    "..",
    "../a",
    "src/../a",
    "src/..",
    7,
    null,
    ["src/a.ts"],
  ])("refuses %j and names the record", (file) => {
    const errors: string[] = []
    expect([checkRepoPath(file, "exceptions[2]", errors), errors]).toEqual([
      false,
      [
        `exceptions[2].file must be a non-empty, repository-relative POSIX path with no ".." segments (got ${JSON.stringify(file)}).`,
      ],
    ])
  })
})

describe("checkPositiveInteger", () => {
  it.each([1, 2, 900])("takes %j", (value) => {
    const errors: string[] = []
    expect([checkPositiveInteger(value, "exceptions[0]", "line", errors), errors]).toEqual([
      true,
      [],
    ])
  })

  it.each([0, -1, 1.5, "1", [1], true, null])("refuses %j and names the field", (value) => {
    const errors: string[] = []
    expect([checkPositiveInteger(value, "exceptions[1]", "line", errors), errors]).toEqual([
      false,
      [`exceptions[1].line must be a positive integer (got ${JSON.stringify(value)}).`],
    ])
  })
})
