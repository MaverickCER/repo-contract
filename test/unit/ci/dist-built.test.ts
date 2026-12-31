import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { requireBuilt } from "../../helpers/dist-built.js"

// A package root with dist/index.js built and dist/tiers.js missing.
const root = mkdtempSync(path.join(tmpdir(), "repo-contract-dist-built-"))
mkdirSync(path.join(root, "dist"))
writeFileSync(path.join(root, "dist", "index.js"), "")
afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

describe("requireBuilt, the build check every dist suite makes", () => {
  it("returns when every file is built", () => {
    expect(() => {
      requireBuilt(["index.js"], root)
    }).not.toThrow()
  })

  it("throws naming every missing file and npm run build", () => {
    let thrown: unknown
    try {
      requireBuilt(["index.js", "tiers.js", "helpers.js"], root)
    } catch (error) {
      thrown = error
    }
    expect(thrown).toStrictEqual(
      new Error("dist/ lacks tiers.js, helpers.js. Run npm run build before the tests."),
    )
  })

  it("throws with no CI variable set, so a local run without a build fails, never skips", () => {
    // requireBuilt takes no environment: nothing a caller sets can turn the failure into a skip.
    expect(requireBuilt.length).toBe(1)
    expect(() => {
      requireBuilt(["tiers.js"], root)
    }).toThrow("dist/ lacks tiers.js. Run npm run build before the tests.")
  })
})
