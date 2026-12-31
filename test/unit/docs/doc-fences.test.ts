import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { compileVirtual, listTypescriptBlocks } from "../../helpers/compile-virtual.js"
import { ROOT } from "../../helpers/doc-comments.js"

/**
 * The fences in the skill and the benchmark guides are copied into real files, so each must compile: the skill
 * against the package's own types, and the benchmark suites, which are `.mjs`, as checked JavaScript against
 * the benchmark kit's types.
 */
const read = (file: string): string => readFileSync(path.join(ROOT, file), "utf8")
const scratch = path.join(ROOT, "test", ".doc-fences")
const KIT = "@maverickcer/internal-package-contract/benchmark"
const CHECKED_JS = { allowJs: true, checkJs: true }

describe("skills/repo-contract/SKILL.md", () => {
  const [block, ...others] = listTypescriptBlocks(read("skills/repo-contract/SKILL.md"))

  it("has one TypeScript block, the demo config", () => {
    expect(others).toEqual([])
    const demo = read("examples/demo/repo-contract.config.ts")
    expect(demo.slice(demo.indexOf("import "))).toBe(`${block ?? ""}\n`)
  })

  it("compiles against the package's types", () => {
    const file = path.join(scratch, "skill.ts")
    expect(compileVirtual(new Map([[file, `${block ?? ""}\n`]]))).toEqual([])
  })
})

describe("benchmarks/README.md", () => {
  it("compiles the suite example against the benchmark kit's types", () => {
    const [suite, ...others] = listTypescriptBlocks(read("benchmarks/README.md"), "js")
    expect(others).toEqual([])
    // The example imports `../dist/index.js`, the package being measured: a stand-in gives it two functions.
    const files = new Map([
      [path.join(scratch, "benchmarks", "suite.mjs"), suite ?? ""],
      [
        path.join(scratch, "dist", "index.ts"),
        [
          "export const parse = (records: readonly { id: number }[]): number => records.length",
          "export const validate = (records: readonly { id: number }[]): boolean => records.length >= 0",
        ].join("\n"),
      ],
    ])
    expect(compileVirtual(files, CHECKED_JS)).toEqual([])
  })
})

describe("benchmarks/WRITING-BENCHMARKS.md", () => {
  const fragments = listTypescriptBlocks(read("benchmarks/WRITING-BENCHMARKS.md"), "js")

  it("compiles each benchmark-field fragment as part of a benchmark", () => {
    expect(fragments).toHaveLength(2)
    const files = new Map(
      fragments.map((fragment, at) => [
        path.join(scratch, `writing-${String(at)}.mjs`),
        `/** @type {Partial<import("${KIT}").SuiteBenchmark>} */\nexport const benchmark = {\n${fragment}\n}\n`,
      ]),
    )
    expect(compileVirtual(files, CHECKED_JS)).toEqual([])
  })
})
