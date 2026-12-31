// A consumer that imports one preset should ship only that preset. Bundles a one-import file
// against the built dist/ with esbuild, as an app's bundler would, and checks what got in.
import path from "node:path"
import { build } from "esbuild"
import { describe, expect, it } from "vitest"
import { requireBuilt } from "../../helpers/dist-built.js"

const root = path.resolve(__dirname, "../../..")

/**
 * @param code - the entry file's source, importing from `dist/`.
 * @returns the bundled text and its size in bytes.
 */
async function bundle(code: string): Promise<{ text: string; bytes: number }> {
  const result = await build({
    stdin: { contents: code, resolveDir: path.join(root, "dist"), loader: "js" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    treeShaking: true,
    logLevel: "silent",
  })
  const text = result.outputFiles[0]?.text ?? ""
  return { text, bytes: Buffer.byteLength(text) }
}

describe("tree-shaking of the built entry points", () => {
  requireBuilt(["index.js", "presets.js", "tiers.js", "helpers.js", "config.js"])
  it("bundles one preset without the others", async () => {
    const one = await bundle(
      'import { createLintCheck } from "./presets.js"\nconsole.log(createLintCheck())\n',
    )
    expect(one.text).toContain("function createLintCheck(")
    for (const other of [
      "function createMutationCheck(",
      "function createCoverageCheck(",
      "function createAiReviewCheck(",
      "function createSbomCheck(",
    ]) {
      expect(one.text, other).not.toContain(other)
    }
  })

  // tiers.js is left out on purpose: one recipe table serves all four tiers, so importing createBasicTier()
  // bundles the presets createStrictTier() uses too (about 95% of the entry when measured).
  it.each([
    ["presets.js", "createLintCheck"],
    ["helpers.js", "createFileCacheStore"],
    ["config.js", "mergeExcludeGlobs"],
    ["index.js", "defineRepoContract"],
  ])("bundles one export of %s in under half of the whole entry", async (entry, name) => {
    const one = await bundle(`import { ${name} } from "./${entry}"\nconsole.log(${name})\n`)
    const all = await bundle(`import * as all from "./${entry}"\nconsole.log(all)\n`)
    expect(one.bytes).toBeGreaterThan(0)
    expect(one.bytes / all.bytes).toBeLessThan(0.5)
  })
})
