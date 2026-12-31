import path from "node:path"
import { describe, expect, it } from "vitest"
import { compileVirtual } from "../../helpers/compile-virtual.js"
import {
  listDocExamples,
  listDocGaps,
  listPublicExports,
  ROOT,
} from "../../helpers/doc-comments.js"

/**
 * The hover a developer reads is the doc comment, so every public export carries one: a summary, `@returns` for a
 * function that returns something, an `@example` with a fenced block, and the default of every optional setting.
 * Each example compiles against the package's own types, so code copied from a hover works.
 */
describe("public doc comments", () => {
  it("give every public export a summary, a function its @returns and @example, a setting its default", () => {
    const seen = new Set<string>()
    const gaps: string[] = []
    for (const item of listPublicExports().exports) {
      if (seen.has(item.name)) continue
      seen.add(item.name)
      for (const gap of listDocGaps(item)) gaps.push(`${item.file} ${item.name}: ${gap}`)
    }
    expect(gaps).toEqual([])
  })

  it("compile every TypeScript @example against the package's types", () => {
    const examples = listDocExamples().filter((example) =>
      ["ts", "typescript", ""].includes(example.language),
    )
    expect(examples.length).toBeGreaterThan(0)
    const folder = path.join(ROOT, "test", ".doc-examples")
    const virtual = new Map(
      examples.map((example) => [
        path.join(folder, `${example.owner}-${String(example.index)}.ts`),
        `${example.code}\nexport {}\n`,
      ]),
    )
    // Many examples import the repository's config, as a runner does; this stands in for it, typed.
    virtual.set(
      path.join(folder, "repo-contract.config.mts"),
      'import type { RepoContractConfig } from "repo-contract"\ndeclare const config: RepoContractConfig\nexport default config\n',
    )
    const problems = compileVirtual(virtual)
    expect(problems).toEqual([])
  })
})
