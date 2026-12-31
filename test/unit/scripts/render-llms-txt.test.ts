import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it } from "vitest"
import {
  renderLlmsTxt,
  listSectionHeadings,
  writeLlmsTxt,
} from "../../../scripts/render-llms-txt.mjs"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
const temps: string[] = []
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("listSectionHeadings", () => {
  it("lists level-2 headings and skips ones inside fenced code", () => {
    const text = [
      "# Title",
      "## One",
      "### Sub",
      "```md",
      "## Not a heading",
      "```",
      "~~~",
      "## Nor this",
      "~~~",
      "## Two",
    ]
    expect(listSectionHeadings(text.join("\n"))).toEqual(["One", "Two"])
  })
})

describe("renderLlmsTxt", () => {
  const text = renderLlmsTxt({
    title: "repo-contract: one typed contract",
    description: "A summary.",
    headings: ["The model", "Supplying `spawn` and `env`"],
  })

  it("follows the llms.txt shape: one H1, then a blockquote summary, then H2 file lists", () => {
    const lines = text.split("\n")
    expect(lines[0]).toBe("# repo-contract")
    expect(lines[2]).toBe("> A summary.")
    expect(lines.filter((line) => line.startsWith("# "))).toHaveLength(1)
    // test/ helpers are out of bounds for this folder, so the list's length is asserted inline.
    const links = lines.filter((entry) => entry.startsWith("- "))
    expect(links.length).toBeGreaterThan(0)
    for (const line of links) {
      expect(line).toMatch(/^- \[[^\]]+\]\(https:\/\/[^)\s]+\)(?:: .+)?$/)
    }
  })

  it("links each Guide section by the anchor GitHub gives its heading, without the backticks", () => {
    expect(text).toContain(
      "- [Supplying spawn and env](https://github.com/MaverickCER/repo-contract/blob/main/GUIDE.md#supplying-spawn-and-env)",
    )
  })
})

describe("docs/llms.txt", () => {
  it("is current, and every repository file it links exists", () => {
    expect(writeLlmsTxt({ root, check: true }).stale).toBe(false)
    const text = readFileSync(path.join(root, "docs/llms.txt"), "utf8")
    const files = [...text.matchAll(/\/main\/([^)#\s]+)/g)].map(([, file]) => file ?? "")
    expect(files.length).toBeGreaterThan(5)
    const unique = new Set(files)
    expect(unique.size).toBeGreaterThan(5)
    for (const file of unique) expect(() => readFileSync(path.join(root, file))).not.toThrow()
  })

  it("is stale when the Guide gains a section, and writing makes it current", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "llms-"))
    temps.push(dir)
    mkdirSync(path.join(dir, "docs"))
    writeFileSync(
      path.join(dir, "docs/site.json"),
      JSON.stringify({ title: "x: y", description: "d" }),
    )
    writeFileSync(path.join(dir, "GUIDE.md"), "## One\n")
    expect(writeLlmsTxt({ root: dir, check: true }).stale).toBe(true)
    writeLlmsTxt({ root: dir })
    expect(writeLlmsTxt({ root: dir, check: true }).stale).toBe(false)
    writeFileSync(path.join(dir, "GUIDE.md"), "## One\n## Two\n")
    expect(writeLlmsTxt({ root: dir, check: true }).stale).toBe(true)
  })
})
