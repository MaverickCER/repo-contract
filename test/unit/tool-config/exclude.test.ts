import { describe, expect, it } from "vitest"
import {
  mergeExcludeGlobs,
  createExclusionGlobs,
  sourceGlob,
} from "../../../src/tool-config/exclude.js"
import { DEFAULT_EXCLUDE } from "../../../src/tool-config/types.js"

describe("R3 one exclude list", () => {
  it("mergeExcludeGlobs returns DEFAULT_EXCLUDE with no input", () => {
    expect(mergeExcludeGlobs()).toEqual(DEFAULT_EXCLUDE)
    expect(mergeExcludeGlobs([])).toEqual(DEFAULT_EXCLUDE)
  })

  it("mergeExcludeGlobs appends the package's globs without duplicates", () => {
    const own = ["src/types.ts", "src/_ipc/**", "src/types.ts", "**/*.d.ts"]

    expect(mergeExcludeGlobs(own)).toEqual([...DEFAULT_EXCLUDE, "src/types.ts", "src/_ipc/**"])
  })

  it("mergeExcludeGlobs rejects a blank or already negated glob", () => {
    expect(() => mergeExcludeGlobs(["!src/types.ts"])).toThrow(
      'exclude takes plain globs; drop the leading "!" from "!src/types.ts"',
    )
    expect(() => mergeExcludeGlobs([" "])).toThrow("exclude takes plain globs; got a blank one")
  })

  it("createExclusionGlobs prefixes each glob with !", () => {
    expect(createExclusionGlobs(["src/types.ts", "**/*.d.ts"])).toEqual([
      "!src/types.ts",
      "!**/*.d.ts",
    ])
    expect(createExclusionGlobs([])).toEqual([])
  })

  it("createExclusionGlobs rejects an already negated glob, which would include the files again", () => {
    expect(() => createExclusionGlobs(["!src/types.ts"])).toThrow('drop the leading "!"')
  })

  it("DEFAULT_EXCLUDE leaves out tests, declarations and fixtures", () => {
    expect(DEFAULT_EXCLUDE).toEqual([
      "**/*.{test,spec}.{ts,tsx}",
      "**/__tests__/**",
      "**/__mocks__/**",
      "**/fixtures/**",
      "**/__fixtures__/**",
      "**/*.d.ts",
    ])
  })

  it("sourceGlob trims ./ and trailing slashes from srcDir and rejects an empty one", () => {
    expect(sourceGlob()).toBe("src/**/*.{ts,tsx}")
    expect(sourceGlob("./lib/")).toBe("lib/**/*.{ts,tsx}")
    expect(sourceGlob("./packages/core//")).toBe("packages/core/**/*.{ts,tsx}")
    expect(() => sourceGlob("./")).toThrow('srcDir must name a directory; got "./"')
    expect(() => sourceGlob("")).toThrow("srcDir must name a directory")
  })

  // A run of slashes before the end used to be retried from each slash in it: 1.5 s for 40,000 and
  // 73 s for 200,000. The 5 s bound leaves room for a loaded CI runner and still catches that.
  it("keeps a run of slashes before the end, in linear time", () => {
    expect(sourceGlob("a//b/")).toBe("a//b/**/*.{ts,tsx}")
    const srcDir = `a${"/".repeat(200_000)}b`
    const started = performance.now()
    expect(sourceGlob(srcDir)).toBe(`${srcDir}/**/*.{ts,tsx}`)
    expect(performance.now() - started).toBeLessThan(5_000)
  })

  it("returns a fresh array each call, so a caller's push changes no later config", () => {
    const first = mergeExcludeGlobs() as string[]
    first.push("src/leak.ts")

    expect(mergeExcludeGlobs()).not.toContain("src/leak.ts")
  })
})
