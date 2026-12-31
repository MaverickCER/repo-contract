import { describe, expect, it } from "vitest"
import { getIsObject } from "../../../src/parsing/get-is-object.js"

const noPrototype: unknown = Object.create(null)

describe("getIsObject", () => {
  it.each([
    ["a plain object", {}],
    ["an object with no prototype", noPrototype],
    ["a list", []],
    ["a class instance", new Date(0)],
    ["a regular expression", /x/],
  ])("is true for %s", (_name, value) => {
    expect(getIsObject(value)).toBe(true)
  })

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a string", "{}"],
    ["a number", 1],
    ["a boolean", true],
    ["a symbol", Symbol("x")],
    ["a bigint", 1n],
    ["a function", () => ({})],
  ])("is false for %s", (_name, value) => {
    expect(getIsObject(value)).toBe(false)
  })

  it("lets a caller read a field it was given, with no cast", () => {
    const untrusted: unknown = JSON.parse('{"run":"npm test"}')
    expect(getIsObject(untrusted) ? untrusted.run : undefined).toBe("npm test")
  })
})
