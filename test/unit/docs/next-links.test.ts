import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { ROOT } from "../../helpers/doc-comments.js"

/**
 * Every page directly under docs/ and docs/migrations/ ends with a `Next:` link to a file that exists, so a reader who
 * finishes a page is sent to the one page they most need next. docs/recipes/ and docs/compare/ have their own tests
 * (recipes.test.ts, compare.test.ts). docs/ENVIRONMENT.md is written by internal-package-contract's `env` tool, which
 * has no place for the link yet; it is the one page left out, by name.
 */
const GENERATED_ELSEWHERE = new Set(["docs/ENVIRONMENT.md"])

/**
 * @param folder - a folder below the repository root, such as `docs`.
 * @returns the Markdown pages directly in it, as paths from the root.
 */
function listPages(folder: string): string[] {
  return readdirSync(path.join(ROOT, folder))
    .filter((name) => name.endsWith(".md"))
    .map((name) => `${folder}/${name}`)
}

/**
 * @param text - a Markdown page.
 * @returns the target of its closing `Next:` link, or `undefined` when its last line is not one.
 */
function readNextTarget(text: string): string | undefined {
  const last = text.trim().split("\n").at(-1) ?? ""
  return /^Next: \[[^\]]+\]\(([^)\s]+)\)/.exec(last)?.[1]
}

const pages = [...listPages("docs"), ...listPages("docs/migrations")].filter(
  (page) => !GENERATED_ELSEWHERE.has(page),
)

describe("Next: links across docs/", () => {
  it("reads the target of a closing Next: link, and nothing from a page that ends otherwise", () => {
    expect(readNextTarget("# A\n\nText.\n\nNext: [B](b.md#part)\n")).toBe("b.md#part")
    expect(readNextTarget("# A\n\nNext: [B](b.md)\n\nMore text.\n")).toBeUndefined()
    expect(readNextTarget("# A\n\nSee [B](b.md).\n")).toBeUndefined()
  })

  it("finds the pages, and the page left out is still there", () => {
    // concepts.md, errors.md and the migration page: what a clean checkout holds.
    expect(pages.length).toBeGreaterThanOrEqual(3)
    expect([...GENERATED_ELSEWHERE].filter((page) => !existsSync(path.join(ROOT, page)))).toEqual(
      [],
    )
  })

  it.each(pages)("%s ends with a Next: link to a file that exists", (page) => {
    const target = readNextTarget(readFileSync(path.join(ROOT, page), "utf8"))
    expect(target, `${page} has no closing Next: link`).toBeDefined()
    const file = (target ?? "").replace(/#.*$/, "")
    expect(
      existsSync(path.resolve(path.dirname(path.join(ROOT, page)), file)),
      `${page} -> ${file}`,
    ).toBe(true)
  })
})
