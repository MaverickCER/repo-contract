import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { removeStrykerPrelude } from "../../helpers/original-source.js"

// Captured from @stryker-mutator/instrumenter 10.1.1 output, with a one-line body.
const instrumented = readFileSync(
  new URL("../../fixtures/stryker/instrumented.ts.txt", import.meta.url),
  "utf8",
)

describe("removeStrykerPrelude", () => {
  it("takes out Stryker's helpers and keeps the file's own code", () => {
    expect(instrumented).toContain("g.process.env")
    const code = removeStrykerPrelude(instrumented)
    expect(code).not.toMatch(/process\.env|function stry/)
    expect(code).toBe(
      '// @ts-nocheck\nexport const level = stryMutAct_9fa48("0") ? "" : (stryCov_9fa48("0"), "kept");\n',
    )
  })

  it("returns code without the helpers unchanged", () => {
    const code = "export const home = process.env.HOME\n"
    expect(removeStrykerPrelude(code)).toBe(code)
  })

  it("refuses a prelude whose end it does not recognise", () => {
    const truncated = instrumented.replace("return isActive(id);", "return isActive(id, 1);")
    expect(() => removeStrykerPrelude(truncated)).toThrow(/no known end/)
  })
})
