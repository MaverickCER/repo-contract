// A file the package cannot read is not a missing file. `existsSync(file)` answers `false` for every failure, and
// `call().catch(() => undefined)` turns every error into "absent", so EACCES, EIO or ELOOP would quietly become
// defaults, a smaller test selection or a skipped check. Shipped code (src/ and bin/, the preset scripts inside src
// included) asks helpers that count only ENOENT and ENOTDIR as absent: src/helpers/read-if-present.ts,
// bin/fs-present.mjs and src/presets/shared/unreadable-file.ts. This finds every other use of the two shapes.
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import * as ts from "typescript"
import { describe, expect, it } from "vitest"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")

/** The shapes that turn every error into "absent". */
const SHAPES: readonly { readonly name: string; readonly pattern: RegExp }[] = [
  { name: "existsSync", pattern: /\bexistsSync\b/g },
  {
    name: "a catch that answers a blank value",
    pattern:
      /\.catch\(\s*(?:async\s+)?(?:\(\s*[\w$]*\s*\)|[\w$]+)\s*=>\s*(?:undefined|null|false|void 0|\[\s*\]|\{\s*\}|\(\s*\{\s*\}\s*\))\s*,?\s*\)/g,
  },
]

/** Uses of a shape that are not a file read, each with why it stays. Every entry must still match. */
const ALLOWED: readonly { readonly file: string; readonly code: string; readonly why: string }[] = [
  {
    file: "src/helpers/exclusive-cache-store.ts",
    code: "queue = turn.catch(() => undefined)",
    why: "keeps the serial queue alive after a failed turn; that turn's own rejection still reaches its caller",
  },
  {
    file: "bin/mutation-cache.mjs",
    code: 'await git(["ls-files", "-co", "--exclude-standard", "-z"], cwd).catch(() => undefined)',
    why: 'fails safe: git that cannot run turns the mutation cache off and every mutant runs, so nothing is skipped (test/unit/bin/mutation-cli.test.ts, "runs without the cache, skipping nothing")',
  },
]

/** One use of a banned shape: the file, the shape and the code it matched. */
interface Use {
  readonly file: string
  readonly shape: string
  readonly code: string
}

/**
 * @param file - the path, for the report and the script kind.
 * @param text - its source.
 * @returns every use of a banned shape in the code, comments left out and strings (the preset scripts) kept.
 */
function findShapes(file: string, text: string): Use[] {
  const kind = /\.[cm]?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind)
  const code = ts.createPrinter({ removeComments: true }).printFile(source)
  return SHAPES.flatMap(({ name, pattern }) =>
    [...code.matchAll(pattern)].map((match) => ({
      file,
      shape: name,
      code: lineAround(code, match.index),
    })),
  )
}

/**
 * @param text - printed code.
 * @param index - where a match starts.
 * @returns the trimmed line it is on.
 */
function lineAround(text: string, index: number): string {
  const start = text.lastIndexOf("\n", index) + 1
  const end = text.indexOf("\n", index)
  return text.slice(start, end === -1 ? undefined : end).trim()
}

/**
 * @param dir - a folder under the repository root.
 * @returns every source file below it, as repository paths.
 */
function sources(dir: string): string[] {
  const found: string[] = []
  const walk = (at: string): void => {
    for (const entry of readdirSync(path.join(root, at), { withFileTypes: true })) {
      const file = path.posix.join(at, entry.name)
      if (entry.isDirectory()) walk(file)
      else if (/\.(?:[cm]?ts|[cm]?js)$/.test(entry.name) && !entry.name.endsWith(".d.ts"))
        found.push(file)
    }
  }
  walk(dir)
  return found.sort()
}

/**
 * @param use - a use found.
 * @returns whether an allow entry covers it.
 */
const allowed = (use: Use): boolean =>
  ALLOWED.some((entry) => entry.file === use.file && use.code.includes(entry.code))

const SHIPPED = [...sources("src"), ...sources("bin")]
const USES = SHIPPED.flatMap((file) =>
  findShapes(file, readFileSync(path.join(root, file), "utf8")),
)

describe("shapes that read a file it cannot read as missing", () => {
  it("finds existsSync and each blank-answering catch, in code and in a script string", () => {
    const planted = [
      'if (existsSync("a")) {}',
      'fs.existsSync("b")',
      "const { existsSync } = fs",
      "read().catch(() => undefined)",
      "read().catch(() => null)",
      "read().catch(() => false)",
      "read().catch(() => [])",
      "read().catch(() => {})",
      "read().catch(() => ({}))",
      "read().catch((_error) => undefined)",
      "read().catch(async () => undefined)",
      "read().catch(error => null)",
      "read().catch(() => void 0)",
      "const SCRIPT = `\nconst found = require('node:fs').existsSync(file)\n`",
    ]
    const found = planted.map((code) => findShapes("planted.ts", code))
    const missed = planted.filter((_, index) => found[index]?.length !== 1)
    expect(missed, `Not found exactly once:\n${missed.join("\n")}`).toEqual([])
  })

  it("reads no comment, no catch that does something and no other name", () => {
    const clean = [
      "// existsSync is banned",
      "/** Unlike `existsSync`, it throws. */ export const x = 1",
      "read().catch((error) => { throw wrap(error) })",
      "read().catch((error) => (isAbsent(error) ? undefined : Promise.reject(error)))",
      "read().catch(() => 0)",
      "getHasPath(file)",
      "statIfPresent(file)?.isFile()",
      "try { read() } catch { return undefined }",
    ]
    const found = clean.flatMap((code) => findShapes("clean.ts", code))
    expect(found).toEqual([])
  })

  it("reads src and bin, the preset scripts and the CLI's scans included", () => {
    for (const file of [
      "src/presets/license.ts",
      "src/presets/sbom.ts",
      "bin/repo-contract.mjs",
      "bin/scans/codeowners.mjs",
      "bin/fs-present.mjs",
    ]) {
      expect(SHIPPED, file).toContain(file)
    }
    expect(SHIPPED.length).toBeGreaterThan(200)
  })

  it("keeps every allow entry in use, so a stale one cannot hide a new use", () => {
    const stale = ALLOWED.filter(
      (entry) => !USES.some((use) => use.file === entry.file && use.code.includes(entry.code)),
    )
    expect(
      stale.map((entry) => `${entry.file}: ${entry.code}`),
      "Allow entries that match nothing",
    ).toEqual([])
  })

  it("has no use of either shape in shipped code outside the allow list", () => {
    const left = USES.filter((use) => !allowed(use)).map(
      (use) => `${use.file}: ${use.shape}: ${use.code}`,
    )
    expect(
      left,
      `Each of these reads a file it cannot read as missing. Count only ENOENT/ENOTDIR as absent ` +
        `(src/helpers/read-if-present.ts, bin/fs-present.mjs, READ_IF_PRESENT_SOURCE):\n${left.join("\n")}`,
    ).toEqual([])
  })
})
