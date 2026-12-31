import { describe, expect, it } from "vitest"
import { getIsStringList } from "../../../src/parsing/get-is-string-list.js"

describe("getIsStringList", () => {
  it.each([
    ["an empty list", [], true],
    ["a list of strings", ["a", ""], true],
    ["a list holding a number", ["a", 1], false],
    ["a list holding undefined", [undefined], false],
    ["a string", "a", false],
    ["an object with a length", { length: 0 }, false],
    ["null", null, false],
  ])("answers for %s", (_name, value, expected) => {
    expect(getIsStringList(value)).toBe(expected)
  })
})
