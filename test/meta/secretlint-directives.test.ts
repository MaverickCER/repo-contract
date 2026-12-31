// secretlint reads its directives with a raw regular expression over the whole text of every file, inside a comment
// or not, and takes rule ids up to `--` or the end of the line. A stray match can switch a rule off without anyone
// seeing it, and a directive with no `--` reads the comment's closing mark as part of its last rule id, which then
// never comes back on. This reads directives exactly as the installed preset does, with its own pattern, and pins the
// list: the repository holds none outside test/fixtures/secretlint/, whose files exercise this check and are still
// scanned. The test holds no directive text of its own.
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = path.resolve(import.meta.dirname, "../..")
const PRESET = path.join(ROOT, "node_modules", "@secretlint", "secretlint-rule-preset-recommend")
/** The preset version whose pattern and rule-id parsing this test copies. A new version is read again first. */
const PRESET_VERSION = "13.1.0"
const FIXTURES = "test/fixtures/secretlint/"
/** Each fixture by name and sha256, so a change to one is a reviewed change. */
const FIXTURE_SHAS: Readonly<Record<string, string>> = {
  "closed.txt": "248e1c78da563c0ee9afcacec1a97bfa2655f041a8915f46325725e659126e8d",
  "no-reason.txt": "fccf8560b88dd19815ff71c381450961ee3baec9e6c8cfb1d30a90cb3544de3f",
  "unclosed.txt": "b64951a51de4c3b9636e57a4a856545a21f23c54d2dac41001bd73d9bce84b8a",
}
/** The directives the repository holds outside the fixtures. */
const PINNED: readonly string[] = []
/** The shortest reason a directive may give after `--`. */
const MIN_REASON = 15

/** One directive as secretlint reads it. */
interface Directive {
  readonly file: string
  readonly line: number
  readonly kind: string
  readonly rules: readonly string[]
  readonly reason: string
}

/**
 * @returns The preset's directive pattern, read from its `const HTML_COMMENT_REGEXP = /…/g;` line.
 */
function presetPattern(): RegExp {
  const source = readFileSync(path.join(PRESET, "module", "index.js"), "utf8")
  const line = source.split("\n").find((text) => text.startsWith("const HTML_COMMENT_REGEXP = /"))
  const literal = line?.slice("const HTML_COMMENT_REGEXP = ".length).replace(/;$/, "") ?? ""
  const end = literal.lastIndexOf("/")
  if (!literal.startsWith("/") || end <= 0)
    throw new Error("the preset's directive pattern was not found")
  return new RegExp(literal.slice(1, end), literal.slice(end + 1))
}

/**
 * Reads every directive in a text, as the preset's parseComment does: rule ids are the comma-separated words before
 * `--`, or before the end of the line when there is none. The reason is what follows `--`, without a comment's
 * closing mark.
 * @param file - The file's path, relative to the root.
 * @param text - Its text.
 * @param pattern - The preset's pattern.
 * @returns Each directive, in order.
 */
function readDirectives(file: string, text: string, pattern: RegExp): Directive[] {
  const directives: Directive[] = []
  for (const match of text.matchAll(new RegExp(pattern.source, pattern.flags))) {
    const options = match.groups?.options ?? ""
    const cut = options.indexOf("--")
    const ruleText = cut === -1 ? options : options.slice(0, cut)
    directives.push({
      file,
      line: text.slice(0, match.index).split("\n").length,
      // The kind without the tool's prefix: disable, disable-line, disable-next-line or enable.
      kind: (match.groups?.type ?? "").replace(/^[a-z]+-/, ""),
      rules: ruleText
        .split(",")
        .map((rule) => rule.trim())
        .filter((rule) => rule !== ""),
      reason:
        cut === -1
          ? ""
          : options
              .slice(cut + 2)
              .replace(/(\*\/|--!?>)\s*$/, "")
              .trim(),
    })
  }
  return directives
}

/**
 * @param directives - One file's directives, in order.
 * @returns Each problem: a directive whose reason is shorter than MIN_REASON, and a block disable that no later
 *   enable naming the same rules closes.
 */
function problemsOf(directives: readonly Directive[]): string[] {
  const problems: string[] = []
  const where = (one: Directive): string => `${one.file}:${String(one.line)} ${one.kind}`
  for (let at = 0; at < directives.length; at++) {
    const one = directives[at]
    if (one === undefined) continue
    if (one.reason.length < MIN_REASON) {
      problems.push(
        `${where(one)}: give a reason of at least ${String(MIN_REASON)} characters after " -- "`,
      )
    }
    const block = one.kind === "disable"
    const same = (other: Directive): boolean =>
      other.kind === "enable" && other.rules.join(",") === one.rules.join(",")
    if (block && !directives.slice(at + 1).some(same)) {
      problems.push(`${where(one)}: no later enable names the same rules (${one.rules.join(", ")})`)
    }
  }
  return problems
}

/** @returns Every tracked or untracked, not ignored, text file under the root. */
function listFiles(): string[] {
  const listed = spawnSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    {
      cwd: ROOT,
      encoding: "utf8",
    },
  )
  if (listed.status !== 0) throw new Error(`git ls-files failed: ${listed.stderr}`)
  return listed.stdout.split("\0").filter((file) => file !== "")
}

const pattern = presetPattern()
const read = (file: string): string => readFileSync(path.join(ROOT, file), "utf8")

describe("secretlint directives", () => {
  it("reads the pattern of the preset version it was written for", () => {
    const manifest: unknown = JSON.parse(readFileSync(path.join(PRESET, "package.json"), "utf8"))
    const version: unknown =
      typeof manifest === "object" && manifest !== null
        ? Reflect.get(manifest, "version")
        : undefined
    expect(version).toBe(PRESET_VERSION)
    expect(pattern.flags).toBe("g")
  })

  it("holds no directive outside the fixtures", () => {
    const found = listFiles()
      .filter((file) => !file.startsWith(FIXTURES))
      .flatMap((file) => {
        const text = read(file)
        return text.includes("\0") ? [] : readDirectives(file, text, pattern)
      })
      .map(
        (one) =>
          `${one.file}:${String(one.line)} ${one.kind} ${one.rules.join(",")} -- ${one.reason}`,
      )
    expect(found).toEqual(PINNED)
  })

  it("pins each fixture by name and sha256", () => {
    const names = listFiles()
      .filter((file) => file.startsWith(FIXTURES))
      .map((file) => file.slice(FIXTURES.length))
      .sort()
    expect(names).toEqual(Object.keys(FIXTURE_SHAS).sort())
    for (const name of names) {
      const sha = createHash("sha256")
        .update(readFileSync(path.join(ROOT, FIXTURES, name)))
        .digest("hex")
      expect(sha, name).toBe(FIXTURE_SHAS[name])
    }
  })

  it("passes a block closed by an enable naming the same rules, with reasons", () => {
    const file = `${FIXTURES}closed.txt`
    const directives = readDirectives(file, read(file), pattern)
    expect([directives.map((one) => [one.kind, one.rules]), problemsOf(directives)]).toEqual([
      [
        ["disable", ["@secretlint/secretlint-rule-aws"]],
        ["enable", ["@secretlint/secretlint-rule-aws"]],
      ],
      [],
    ])
  })

  it("reports a block no enable closes", () => {
    const file = `${FIXTURES}unclosed.txt`
    expect(problemsOf(readDirectives(file, read(file), pattern))).toEqual([
      `${file}:3 disable: no later enable names the same rules (@secretlint/secretlint-rule-aws, @secretlint/secretlint-rule-github)`,
    ])
  })

  it("reads a directive with no reason as secretlint does: the closing mark joins the last rule id", () => {
    const file = `${FIXTURES}no-reason.txt`
    const directives = readDirectives(file, read(file), pattern)
    expect([directives.map((one) => one.rules), problemsOf(directives)]).toEqual([
      [["@secretlint/secretlint-rule-aws"], ["@secretlint/secretlint-rule-aws */"]],
      [
        `${file}:3 disable: no later enable names the same rules (@secretlint/secretlint-rule-aws)`,
        `${file}:5 enable: give a reason of at least 15 characters after " -- "`,
      ],
    ])
  })
})
