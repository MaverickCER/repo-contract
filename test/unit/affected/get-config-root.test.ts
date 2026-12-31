import { describe, expect, it } from "vitest"
import { getConfigRoot } from "../../../src/affected/get-config-root.js"

describe("getConfigRoot", () => {
  it("gives the root object when TypeScript reported no error", () => {
    const config = { compilerOptions: { strict: true } }
    expect(getConfigRoot({ config })).toBe(config)
    expect(getConfigRoot({ config: {}, error: undefined })).toEqual({})
  })

  it("gives nothing when TypeScript reported an error, even with an object as the config", () => {
    expect(
      getConfigRoot({ config: { extends: "./base.json" }, error: { code: 1005 } }),
    ).toBeUndefined()
    expect(getConfigRoot({ config: {}, error: null })).toBeUndefined()
  })

  it.each([
    ["a list", []],
    ["a list of objects", [{}]],
    ["null", null],
    ["a number", 5],
    ["a string", "x"],
    ["true", true],
    ["nothing", undefined],
  ])("gives nothing for %s as the root, with no error reported", (_name, config) => {
    expect(getConfigRoot({ config })).toBeUndefined()
  })
})
