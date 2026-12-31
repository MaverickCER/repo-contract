import { describe, expect, it } from "vitest"
import type { ViteUserConfig } from "vitest/config"
import { mergeExcludeGlobs } from "../../../src/tool-config/exclude.js"
import { createVitestConfig } from "../../../src/tool-config/vitest.js"

describe("R3 vitest helper", () => {
  it("coverage reporter includes json-summary and json", () => {
    const { reporter } = createVitestConfig().test.coverage

    expect(reporter).toEqual(["text", "html", "lcov", "json", "json-summary"])
  })

  it("coverage writes to coverage/, where the coverage and crap presets read", () => {
    // json-summary writes coverage/coverage-summary.json and json writes coverage/coverage-final.json.
    expect(createVitestConfig().test.coverage.reportsDirectory).toBe("coverage")
  })

  it("coverage include is the source directory and exclude is the one exclude list", () => {
    const { coverage } = createVitestConfig({ srcDir: "lib/", exclude: ["lib/types.ts"] }).test

    expect(coverage.include).toEqual(["lib/**/*.{ts,tsx}"])
    expect(coverage.exclude).toEqual(mergeExcludeGlobs(["lib/types.ts"]))
  })

  it("include defaults to test/**/*.test.ts and honours the option", () => {
    expect(createVitestConfig().test.include).toEqual(["test/**/*.test.ts"])
    expect(createVitestConfig({ include: ["spec/**/*.spec.ts"] }).test.include).toEqual([
      "spec/**/*.spec.ts",
    ])
  })

  it("reportOnFailure is true", () => {
    expect(createVitestConfig().test.coverage.reportOnFailure).toBe(true)
    expect(createVitestConfig().test.coverage.provider).toBe("v8")
  })

  it("passes as Vitest's own config type", () => {
    const config: ViteUserConfig = createVitestConfig({ exclude: ["src/types.ts"] })

    expect(config.test?.coverage?.provider).toBe("v8")
  })
})
