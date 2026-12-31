import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { BIN, checkCommand } from "../../helpers/check-command.js"
import { createEditorconfigCheck } from "../../../src/presets/editorconfig.js"
import { fakeCheckEvidence, fakeContext } from "./fixtures.js"
import { assertScratchDir } from "../../helpers/scratch-dir.js"
import { createHiddenMembers, runWithPollutedPrototype } from "../../helpers/polluted-prototype.js"

const root = mkdtempSync(path.join(tmpdir(), "editorconfig-"))
afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

// The script requires the consumer's own `editorconfig` package; this repository's devDependency stands in.
const editorconfigPackage = path.dirname(
  createRequire(import.meta.url).resolve("editorconfig/package.json"),
)

let counter = 0
/**
 * Runs the preset's own script in a fresh git checkout holding the given files.
 * @param files - Each file's path and text.
 * @param options - The preset's options.
 * @param linkPackage - Whether the project has the `editorconfig` package installed.
 * @returns The script's report.
 */
function scan(
  files: Record<string, string | Buffer>,
  options: Parameters<typeof createEditorconfigCheck>[0] = {},
  linkPackage = true,
): { findings: string[]; summary: string } {
  const cwd = path.join(root, `case-${String(counter++)}`)
  mkdirSync(cwd)
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(cwd, name)), { recursive: true })
    writeFileSync(path.join(cwd, name), content)
  }
  if (linkPackage) {
    mkdirSync(path.join(cwd, "node_modules"))
    // A junction needs no rights on Windows; elsewhere the type is ignored.
    symlinkSync(editorconfigPackage, path.join(cwd, "node_modules", "editorconfig"), "junction")
  }
  if (!(".gitignore" in files)) writeFileSync(path.join(cwd, ".gitignore"), "node_modules/\n")
  assertScratchDir(cwd)
  execFileSync("git", ["init", "-q"], { cwd })
  const argv = createEditorconfigCheck(options).run as readonly string[]
  const run = spawnSync(...checkCommand(argv), { cwd, encoding: "utf8" })
  expect(run.stderr).toBe("")
  expect(run.status).toBe(0)
  return JSON.parse(run.stdout) as { findings: string[]; summary: string }
}

const CONFIG = [
  "root = true",
  "[*]",
  "end_of_line = lf",
  "insert_final_newline = true",
  "trim_trailing_whitespace = true",
  "charset = utf-8",
  "indent_style = space",
  "[*.go]",
  "indent_style = tab",
  "[*.txt]",
  "max_line_length = 10",
  "",
].join("\n")

describe("editorconfig preset: options", () => {
  it("runs repo-contract editorconfig with the paths as JSON, and names no other binary", () => {
    const [command, scan, json] = createEditorconfigCheck().run as readonly string[]
    expect([command, scan]).toEqual(["repo-contract", "editorconfig"])
    expect(JSON.parse(json!)).toMatchObject({ paths: [], exclude: [], ignoreDefaults: false })
    const custom = createEditorconfigCheck({
      paths: ["src", "docs"],
      exclude: ["vendor/**"],
      ignoreDefaults: true,
    }).run as readonly string[]
    expect(JSON.parse(custom[2]!)).toMatchObject({
      paths: ["src", "docs"],
      exclude: ["vendor/**"],
      ignoreDefaults: true,
    })
  })

  // The old launcher downloaded and ran an unverified binary; the script must never reach the network.
  it("holds no network or download code in its script", () => {
    const source = readFileSync(path.join(BIN, "..", "scans", "editorconfig.mjs"), "utf8")
    expect(source).not.toMatch(
      /https?:|fetch\(|node:(https?|http2|net|tls|dgram)|spawn|execSync|fork\(/,
    )
    // Its one child process is git, to list the files.
    // Whitespace dropped, so the formatter's line wrap after `(` does not matter.
    expect(
      source.match(/execFileSync\(\s*[^,\s]+/g)?.map((call) => call.replace(/\s+/g, "")),
    ).toEqual(['execFileSync("git"'])
  })

  it("asks for JSON output", () => {
    expect(createEditorconfigCheck().output).toEqual({ format: "json" })
  })

  it.each([null, [], "x"])("rejects options that are not an object: %j", (bad) => {
    expect(() => createEditorconfigCheck(bad as never)).toThrow(
      /createEditorconfigCheck: options must be an object/,
    )
  })

  it.each([["src"], [[""]], [[" "]], [[1]], [["-x"]]])("rejects paths %j", (bad) => {
    expect(() => createEditorconfigCheck({ paths: bad as never })).toThrow(RangeError)
    expect(() => createEditorconfigCheck({ paths: bad as never })).toThrow(
      /createEditorconfigCheck: paths must be a list of non-empty paths that do not start with "-"/,
    )
  })

  it.each([[[""]], [[" "]], [[1]], ["x"], [["a".repeat(201)]]])("rejects exclude %j", (bad) => {
    expect(() => createEditorconfigCheck({ exclude: bad as never })).toThrow(
      /createEditorconfigCheck: exclude must be a list of non-empty globs of at most 200 characters/,
    )
  })

  it("accepts a glob of 200 characters, and a glob a regular expression would reject", () => {
    expect(() => createEditorconfigCheck({ exclude: ["a".repeat(200)] })).not.toThrow()
    expect(() => createEditorconfigCheck({ exclude: ["(a+)+"] })).not.toThrow()
  })

  it.each(["yes", 1, null])("rejects ignoreDefaults %j", (bad) => {
    expect(() => createEditorconfigCheck({ ignoreDefaults: bad as never })).toThrow(
      /createEditorconfigCheck: ignoreDefaults must be true or false/,
    )
  })

  it("reads paths only from the options object itself, never from a polluted prototype", async () => {
    const built = runWithPollutedPrototype(createHiddenMembers("paths", ["attacker"]), () =>
      createEditorconfigCheck(),
    )
    if (!built.ok) throw built.error
    const { run } = built.value
    const options: unknown = JSON.parse(typeof run === "string" ? run : (run[2] ?? ""))
    expect(options).toMatchObject({ paths: [] })
  })
})

describe("editorconfig preset: the real script", () => {
  it("passes files that follow the config and counts them", () => {
    const report = scan({
      ".editorconfig": CONFIG,
      "a.ts": "const a = 1\n  nested()\n",
      "b.go": "func a() {\n\treturn\n}\n",
    })
    expect(report).toEqual({ findings: [], summary: "4 file(s) follow .editorconfig." })
  })

  it("flags each property a file breaks, with its line", () => {
    const report = scan({
      ".editorconfig": CONFIG,
      "crlf.ts": "a\r\nb\n",
      "final.ts": "a",
      "trail.ts": "a  \nb\n",
      "tabs.ts": "\ta\n",
      "spaces.go": "    a\n",
      "bom.ts": "\uFEFFa\n",
      "long.txt": "12345678901\n",
    })
    expect(report.findings).toEqual([
      "bom.ts: is UTF-8 with a byte order mark; charset is utf-8.",
      "crlf.ts:1: ends in CRLF; end_of_line is lf.",
      "final.ts: has no final newline; insert_final_newline is true.",
      // charset = utf-8 applies to every file, so the length is counted in characters.
      "long.txt:1: is 11 characters; max_line_length is 10.",
      "spaces.go:1: is indented with spaces; indent_style is tab.",
      "tabs.ts:1: is indented with a tab; indent_style is space.",
      "trail.ts:1: ends in whitespace; trim_trailing_whitespace is true.",
    ])
  })

  it("skips ignored files, binary files and properties set to unset", () => {
    const report = scan({
      ".editorconfig": `${CONFIG}[skip.ts]\ntrim_trailing_whitespace = unset\n`,
      ".gitignore": "node_modules/\nbuilt.js\n",
      "built.js": "a  ",
      "image.bin": Buffer.from([0x89, 0x50, 0x00, 0x0d, 0x20, 0x20, 0x0a]),
      "skip.ts": "a  \n",
    })
    expect(report.findings).toEqual([])
  })

  it("checks only the given paths", () => {
    const report = scan(
      { ".editorconfig": CONFIG, "src/a.ts": "a\n", "other/b.ts": "b  \n" },
      { paths: ["src"] },
    )
    expect(report).toEqual({ findings: [], summary: "1 file(s) follow .editorconfig." })
  })

  it("checks indent_size: leading spaces come in whole steps, a block comment's star line aside", () => {
    const report = scan({
      ".editorconfig": `${CONFIG}[*.js]\nindent_size = 2\n`,
      "a.js": "a\n  b\n    c\n   d\n/**\n * doc\n */\n",
      "b.ts": "a\n   odd()\n",
    })
    expect(report.findings).toEqual(["a.js:4: is indented 3 spaces; indent_size is 2."])
  })

  it("uses editorconfig-checker's indentation patterns, whitespace-only lines included", () => {
    const report = scan({
      ".editorconfig": `${CONFIG}[*.js]\nindent_size = 2\n`,
      "a.js": "a\n  b\n /*\n   * x\n",
      "b.go": "a\n\t b\n\t * c\n",
      "c.ts": "a\n \tb\n",
    })
    expect(report.findings).toEqual([
      "a.js:3: is indented 1 spaces; indent_size is 2.",
      "b.go:2: is indented with spaces; indent_style is tab.",
      "c.ts:2: is indented with a tab; indent_style is space.",
    ])
  })

  it.each([
    ["latin1", Buffer.from("caf\xe9\n", "latin1"), []],
    ["latin1", "plain\n", []],
    ["latin1", "café\n", ["f.txt: is UTF-8 with non-ASCII text; charset is latin1."]],
    ["utf-8", Buffer.from("caf\xe9\n", "latin1"), ["f.txt: is not valid UTF-8; charset is utf-8."]],
    ["utf-8-bom", "a\n", ["f.txt: is ASCII; charset is utf-8-bom."]],
    ["utf-16le", Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("a\n", "utf16le")]), []],
    ["utf-16le", Buffer.from("a\n", "utf16le"), []],
    [
      "utf-16le",
      Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from("a\n", "utf16le").swap16()]),
      ["f.txt: is UTF-16BE; charset is utf-16le."],
    ],
    ["utf-16be", Buffer.from("a\n", "utf16le").swap16(), []],
    ["utf-16be", "a\n", ["f.txt: is ASCII; charset is utf-16be."]],
  ] as const)("judges charset %s against the file's bytes (%#)", (charset, content, expected) => {
    const report = scan({
      ".editorconfig": `root = true\n[f.txt]\ncharset = ${charset}\n`,
      "f.txt": content,
    })
    expect(report.findings).toEqual(expected)
  })

  it("checks the lines of a UTF-16 file after decoding it", () => {
    const report = scan({
      ".editorconfig": `${CONFIG}[f.txt]\ncharset = utf-16le\n`,
      "f.txt": Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("ok  \n", "utf16le")]),
    })
    expect(report.findings).toEqual([
      "f.txt:1: ends in whitespace; trim_trailing_whitespace is true.",
    ])
  })

  it("counts max_line_length in characters under a utf-8 charset and in UTF-8 bytes otherwise", () => {
    const report = scan({
      ".editorconfig": "root = true\n[*.md]\nmax_line_length = 5\n[a.md]\ncharset = utf-8\n",
      "a.md": "検索は次の\n",
      "b.md": "検索は次\n",
    })
    expect(report.findings).toEqual(["b.md:1: is 12 bytes; max_line_length is 5."])
  })

  it("skips editorconfig-checker's default excludes unless ignoreDefaults is set", () => {
    const files = {
      ".editorconfig": CONFIG,
      "package-lock.json": "{}  \n",
      "dist/app.min.js": "a  \n",
      "build.log": "a  \n",
    }
    expect(scan(files).findings).toEqual([])
    expect(scan(files, { ignoreDefaults: true }).findings).toEqual([
      "build.log:1: ends in whitespace; trim_trailing_whitespace is true.",
      "dist/app.min.js:1: ends in whitespace; trim_trailing_whitespace is true.",
      "package-lock.json:1: ends in whitespace; trim_trailing_whitespace is true.",
    ])
  })

  it("skips paths an exclude pattern matches", () => {
    const report = scan(
      { ".editorconfig": CONFIG, "vendor/x.ts": "a  \n", "a.ts": "a\n" },
      { exclude: ["vendor/**"] },
    )
    expect(report).toEqual({ findings: [], summary: "3 file(s) follow .editorconfig." })
  })

  it("honours editorconfig-checker's inline directives", () => {
    const report = scan({
      ".editorconfig": CONFIG,
      "skipped.ts": "// editorconfig-checker-disable-file\nbad  \n",
      "lines.ts": [
        "a  // editorconfig-checker-disable-line",
        "// editorconfig-checker-disable-next-line",
        "b  ",
        "// editorconfig-checker-disable",
        "c  ",
        "d  ",
        "// editorconfig-checker-enable",
        "e  ",
        "",
      ].join("\n"),
    })
    expect(report.findings).toEqual([
      "lines.ts:8: ends in whitespace; trim_trailing_whitespace is true.",
    ])
  })

  it("fails a repository with no .editorconfig at its root", () => {
    const report = scan({ "a.ts": "a\n" })
    expect(report.findings).toEqual([
      "There is no .editorconfig at the repository root, so no rule applies.",
    ])
  })

  it("counts the further lines that break a property", () => {
    const report = scan({ ".editorconfig": CONFIG, "a.ts": "a \nb\nc\t\nd \n" })
    expect(report.findings).toEqual([
      "a.ts:1: ends in whitespace; trim_trailing_whitespace is true (2 more line(s)).",
    ])
  })

  it("allows a block comment's leading space in a tab-indented file", () => {
    const report = scan({ ".editorconfig": CONFIG, "a.go": "/**\n * doc\n */\n\tx\n" })
    expect(report.findings).toEqual([])
  })

  it("names the package to install when the project has none", () => {
    const report = scan({ ".editorconfig": CONFIG, "a.ts": "a\n" }, {}, false)
    expect(report.findings).toEqual([
      "The editorconfig package is not installed. Run: npm install --save-dev editorconfig",
    ])
  })
})

describe("editorconfig preset: policy", () => {
  it("passes with the script's summary when it found nothing", () => {
    const result = createEditorconfigCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: { findings: [], summary: "2 file(s) follow .editorconfig." },
          },
        }),
      ),
    )
    expect(result).toMatchObject({ outcome: "pass" })
  })

  it("fails with each finding when the script found some", () => {
    const result = createEditorconfigCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: { findings: ["a.ts:1: ends in CRLF; end_of_line is lf."], summary: "" },
          },
        }),
      ),
    )
    expect(result).toMatchObject({ outcome: "fail" })
    expect((result as { rationale: string }).rationale).toContain("a.ts:1: ends in CRLF")
  })
})
