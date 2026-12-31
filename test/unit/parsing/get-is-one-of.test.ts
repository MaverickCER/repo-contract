import { describe, expect, it } from "vitest"
import { getIsOneOf } from "../../../src/parsing/get-is-one-of.js"

const FORMATS = ["json", "text"] as const

describe("getIsOneOf", () => {
  it.each(["json", "text"])("is true for the entry %j", (value) => {
    expect(getIsOneOf(FORMATS, value)).toBe(true)
  })

  it.each([
    ["another string", "xml"],
    ["a different case", "JSON"],
    ["the empty string", ""],
    ["undefined", undefined],
    ["null", null],
    ["a number", 0],
    ["a list holding an entry", ["json"]],
    ["a boxed string", Object("json")],
  ])("is false for %s", (_name, value) => {
    expect(getIsOneOf(FORMATS, value)).toBe(false)
  })

  it("is false for anything when the list is empty", () => {
    expect(getIsOneOf([], "json")).toBe(false)
  })

  it("compares numbers strictly too, so NaN is never an entry", () => {
    expect(getIsOneOf([1, 2], 2)).toBe(true)
    expect(getIsOneOf([1, 2], "2")).toBe(false)
    expect(getIsOneOf([Number.NaN], Number.NaN)).toBe(false)
  })

  it("narrows the value to the entry type, with no cast", () => {
    const value: unknown = JSON.parse('"text"')
    const format: (typeof FORMATS)[number] | undefined = getIsOneOf(FORMATS, value)
      ? value
      : undefined
    expect(format).toBe("text")
  })
})
