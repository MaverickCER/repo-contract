import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

// CLI and report output must read the same with colour off (no-color.org). Today nothing prints colour, so this test
// keeps it that way: adding colour means honouring NO_COLOR and FORCE_COLOR first, and changing this test with it.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")

function sources(dir: string): string[] {
  return readdirSync(path.join(root, dir), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(?:ts|mts|mjs|js)$/.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name))
}

// An escape written as \x1b, \u001b or \033 followed by "[", or a colour package imported by name.
const COLOUR = /\\(?:x1b|u001b|033)\[|from ["'](?:chalk|picocolors|kleur|ansi-colors|colorette)["']/

describe("shipped output has no colour", () => {
  it.each(["bin", "src"])("finds no ANSI escape or colour library in %s/", (dir) => {
    const offenders = sources(dir).filter((file) => COLOUR.test(readFileSync(file, "utf8")))
    expect(offenders.map((file) => path.relative(root, file))).toEqual([])
  })

  it("would catch an escape and a colour import", () => {
    expect(COLOUR.test(String.raw`console.log("\x1b[31mred")`)).toBe(true)
    expect(COLOUR.test(`import pc from "picocolors"`)).toBe(true)
    expect(COLOUR.test(`console.log("plain")`)).toBe(false)
  })
})
