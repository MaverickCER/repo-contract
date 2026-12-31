import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { ROOT } from "../../helpers/doc-comments.js"

/**
 * SECURITY.md promises that the engine never writes evidence, reports or baseline files to disk: the consumer owns
 * persistence. The engine is runRepoContract and what it runs on: config validation, execution, parsing, evidence and
 * policy. None of those files may import a file-system module, so the promise cannot quietly lapse.
 */
const ENGINE = [
  "src/run-repo-contract.ts",
  "src/config",
  "src/execution",
  "src/parsing",
  "src/evidence",
  "src/policy",
]
const FILE_SYSTEM =
  /\bfrom\s+["'](?:node:)?fs(?:\/promises)?["']|\bimport\(\s*["'](?:node:)?fs(?:\/promises)?["']\s*\)|\brequire\(\s*["'](?:node:)?fs(?:\/promises)?["']\s*\)/u

/** Lists the TypeScript sources under an engine path, recursively. */
function listSources(relative: string): string[] {
  const full = path.join(ROOT, relative)
  if (relative.endsWith(".ts")) return [full]
  return readdirSync(full, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".ts"))
    .map((name) => path.join(full, name))
}

describe("the engine", () => {
  const files = ENGINE.flatMap(listSources)

  it("reads its sources, so an empty list cannot pass", () => {
    expect(files.length).toBeGreaterThan(10)
  })

  it("imports no file-system module, so it cannot write evidence or reports to disk", () => {
    const offenders = files.filter((file) => FILE_SYSTEM.test(readFileSync(file, "utf8")))
    expect(offenders.map((file) => path.relative(ROOT, file))).toEqual([])
  })

  it.each([
    'import { writeFile } from "node:fs/promises"',
    "import fs from 'fs'",
    'const fs = await import("node:fs")',
    'const fs = require("fs")',
  ])("would catch %s", (line) => {
    expect(FILE_SYSTEM.test(line)).toBe(true)
  })
})
