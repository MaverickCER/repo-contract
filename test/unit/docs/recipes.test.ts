import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { compileVirtual, listTypescriptBlocks } from "../../helpers/compile-virtual.js"
import { ROOT } from "../../helpers/doc-comments.js"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"

/**
 * The recipes are copied, so their code must compile against the package's own types, and each page must lead
 * somewhere: it ends with a `Next:` link, and every relative link it holds names a file that exists.
 */
const folder = path.join(ROOT, "docs", "recipes")
const pages = readdirSync(folder)
  .filter((name) => name.endsWith(".md"))
  .map((name) => ({ name, text: readFileSync(path.join(folder, name), "utf8") }))

describe("docs/recipes", () => {
  it("has the nine recipes and an index that lists each one", () => {
    const index = pages.find((page) => page.name === "README.md")?.text ?? ""
    const recipes = pages.filter((page) => page.name !== "README.md")
    expect(recipes).toHaveLength(9)
    for (const recipe of recipes) expect(index).toContain(`](${recipe.name})`)
  })

  it("compiles every TypeScript block against the package's types", () => {
    const virtual = new Map(
      pages.flatMap((page) =>
        listTypescriptBlocks(page.text).map(
          (code, at) =>
            [
              path.join(ROOT, "test", ".recipes", `${page.name}-${String(at)}.ts`),
              `${code}\nexport {}\n`,
            ] as const,
        ),
      ),
    )
    expect(virtual.size).toBeGreaterThanOrEqual(5)
    expect(compileVirtual(virtual)).toEqual([])
  })

  it.each(pages.map((page) => [page.name, page.text] as const))(
    "%s ends with a Next: link",
    (_name, text) => {
      const last = text.trim().split("\n").at(-1) ?? ""
      expect(last).toMatch(/^Next: \[[^\]]+\]\([^)]+\)/)
    },
  )

  it.each(pages.map((page) => [page.name, page.text] as const))(
    "%s links only to files that exist",
    (_name, text) => {
      const targets = [...text.matchAll(/\]\((?!https?:)([^)#\s]+)(?:#[^)]*)?\)/g)].map(
        ([, target]) => target ?? "",
      )
      for (const target of expectNonEmpty(targets, "targets"))
        expect(existsSync(path.resolve(folder, target)), target).toBe(true)
    },
  )
})

describe("GUIDE.md five levels of control", () => {
  const guide = readFileSync(path.join(ROOT, "GUIDE.md"), "utf8")
  const start = guide.indexOf("<!-- ladder:start -->")
  const end = guide.indexOf("<!-- ladder:end -->")
  const blocks = listTypescriptBlocks(guide.slice(start, end))

  it("shows one example per level, from a tier down to the bare runner", () => {
    expect(start).toBeGreaterThan(0)
    expect(blocks).toHaveLength(5)
    expect(blocks[0]).toContain('from "repo-contract/tiers"')
    expect(blocks[4]).toContain("runRepoContract(")
  })

  it("compiles every level's example against the package's types", () => {
    const virtual = new Map(
      blocks.map(
        (code, at) =>
          [
            path.join(ROOT, "test", ".ladder", `level-${String(at + 1)}.ts`),
            `${code}\nexport {}\n`,
          ] as const,
      ),
    )
    expect(compileVirtual(virtual)).toEqual([])
  })
})
