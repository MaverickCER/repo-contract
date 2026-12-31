import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { compileVirtual, listTypescriptBlocks } from "../../helpers/compile-virtual.js"
import { ROOT } from "../../helpers/doc-comments.js"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"

/**
 * The comparison pages quote each tool from its own repository, so each names the commit and the date it was read,
 * its config examples compile, and it leads on with a `Next:` link to a file that exists.
 */
const folder = path.join(ROOT, "docs", "compare")
const pages = readdirSync(folder)
  .filter((name) => name.endsWith(".md"))
  .map((name) => ({ name, text: readFileSync(path.join(folder, name), "utf8") }))
const tools = pages.filter((page) => page.name !== "README.md")

describe("docs/compare", () => {
  it("has one page per tool in the README's alternatives table, each listed in the index", () => {
    const index = pages.find((page) => page.name === "README.md")?.text ?? ""
    expect(tools.map((page) => page.name).sort()).toEqual([
      "danger.md",
      "husky-lint-staged.md",
      "lefthook.md",
      "megalinter.md",
      "pre-commit.md",
      "trunk.md",
    ])
    for (const page of expectNonEmpty(tools, "tools")) expect(index).toContain(`](${page.name})`)
  })

  it.each(tools.map((page) => [page.name, page.text] as const))(
    "%s quotes its source with a commit and a read date",
    (_name, text) => {
      // A quote may wrap onto the next line, as prettier fills prose to the print width.
      expect(text).toMatch(/\*\*In (its|their) words\.\*\* [^\n]*"[^"]+"/)
      expect(text).toMatch(/at\s[0-9a-f]{12}/)
      expect(text).toMatch(/read \d{4}-\d{2}-\d{2}/)
    },
  )

  it("compiles every TypeScript block against the package's types", () => {
    const virtual = new Map(
      pages.flatMap((page) =>
        listTypescriptBlocks(page.text).map(
          (code, at) =>
            [
              path.join(ROOT, "test", ".compare", `${page.name}-${String(at)}.ts`),
              `${code}\nexport {}\n`,
            ] as const,
        ),
      ),
    )
    expect(virtual.size).toBeGreaterThanOrEqual(2)
    expect(compileVirtual(virtual)).toEqual([])
  })

  it.each(pages.map((page) => [page.name, page.text] as const))(
    "%s ends with a Next: link and links only to files that exist",
    (_name, text) => {
      expect(text.trim().split("\n").at(-1) ?? "").toMatch(/^Next: \[[^\]]+\]\([^)]+\)/)
      for (const [, target = ""] of expectNonEmpty(
        text.matchAll(/\]\((?!https?:)([^)#\s]+)(?:#[^)]*)?\)/g),
        "text.matchAll(/\\]\\((?!https?:)([^)#\\s]+)(?:#[^)]*)?\\)/g)",
      )) {
        expect(existsSync(path.resolve(folder, target)), target).toBe(true)
      }
    },
  )
})
