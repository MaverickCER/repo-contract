import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { checkCommand } from "../../helpers/check-command.js"
import { createCodeownersCheck } from "../../../src/presets/codeowners.js"
import { fakeCheckEvidence, fakeContext } from "./fixtures.js"
import { assertScratchDir } from "../../helpers/scratch-dir.js"

const root = mkdtempSync(path.join(tmpdir(), "codeowners-"))
afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

let counter = 0
/** Runs the script in a fresh git repository holding the files, all staged. */
function scan(
  files: Record<string, string>,
  options: Parameters<typeof createCodeownersCheck>[0] = {},
  asRepository = true,
): { findings: string[]; summary: string } {
  const cwd = path.join(root, `case-${String(counter++)}`)
  mkdirSync(cwd)
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(cwd, name)), { recursive: true })
    writeFileSync(path.join(cwd, name), content)
  }
  if (asRepository) {
    assertScratchDir(cwd)
    spawnSync("git", ["init", "-q"], { cwd })
    spawnSync("git", ["add", "-A"], { cwd })
  }
  const argv = createCodeownersCheck(options).run as readonly string[]
  const run = spawnSync(...checkCommand(argv), {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_CEILING_DIRECTORIES: root },
  })
  expect(run.stderr).toBe("")
  expect(run.status).toBe(0)
  return JSON.parse(run.stdout) as { findings: string[]; summary: string }
}
const coverage = { requireCoverage: true }

describe("codeowners preset: options", () => {
  it("runs repo-contract codeowners with requireCoverage as JSON, false by default", () => {
    const [command, scan, json] = createCodeownersCheck().run as readonly string[]
    expect([command, scan]).toEqual(["repo-contract", "codeowners"])
    expect(JSON.parse(json!)).toEqual({ requireCoverage: false })
    expect(JSON.parse((createCodeownersCheck(coverage).run as readonly string[])[2]!)).toEqual({
      requireCoverage: true,
    })
    expect(createCodeownersCheck().output).toEqual({ format: "json" })
  })

  it.each([null, [], "x"])("rejects options that are not an object: %j", (bad) => {
    expect(() => createCodeownersCheck(bad as never)).toThrow(
      /createCodeownersCheck: options must be an object/,
    )
  })

  it("rejects a requireCoverage that is not a boolean", () => {
    expect(() => createCodeownersCheck({ requireCoverage: "no" as never })).toThrow(
      /createCodeownersCheck: requireCoverage must be true or false/,
    )
  })
})

describe("codeowners preset: the real script", () => {
  it("passes valid rules with every owner form and comments", () => {
    const report = scan({
      CODEOWNERS: [
        "# who owns what",
        "",
        "*       @alice @my-org/core-team   # inline comment",
        "/docs/  docs@example.com",
        "*.md\t@bob",
        "/unowned/",
      ].join("\r\n"),
    })
    expect(report).toEqual({
      findings: [],
      summary: "CODEOWNERS has 4 rule(s) with valid syntax and owners.",
    })
  })

  it("reads .github/CODEOWNERS before the root file, and the root before docs/", () => {
    const github = scan({
      ".github/CODEOWNERS": "* @a",
      CODEOWNERS: "* bad",
      "docs/CODEOWNERS": "* bad",
    })
    expect(github.summary).toContain(".github/CODEOWNERS has 1 rule(s)")
    const rootFile = scan({ CODEOWNERS: "* @a", "docs/CODEOWNERS": "* bad" })
    expect(rootFile.findings).toEqual([])
    const docs = scan({ "docs/CODEOWNERS": "* bad" })
    expect(docs.findings).toEqual([
      "docs/CODEOWNERS:1 owner bad is not @user, @org/team or an email address.",
    ])
  })

  it("fails when there is no CODEOWNERS file", () => {
    expect(scan({ "a.txt": "x" }).findings).toEqual([
      "No CODEOWNERS file in .github/, the repository root or docs/.",
    ])
  })

  it("names the line of each syntax error and bad owner", () => {
    const report = scan({
      CODEOWNERS: [
        "!negated @a",
        "src/[ab].ts @a",
        "\\#hash @a",
        "/ok @a",
        "/x @user/team @-bad @ok @a@b",
        "/y @org/team/extra not-an-owner @",
      ].join("\n"),
    })
    const bad = " is not @user, @org/team or an email address."
    expect(report.findings).toEqual([
      "CODEOWNERS:1 pattern !negated starts with !, which CODEOWNERS does not support.",
      "CODEOWNERS:2 pattern src/[ab].ts uses [ ] character ranges, which CODEOWNERS does not support.",
      "CODEOWNERS:3 pattern \\#hash escapes #, which CODEOWNERS does not support.",
      `CODEOWNERS:5 owner @-bad${bad}`,
      `CODEOWNERS:5 owner @a@b${bad}`,
      `CODEOWNERS:6 owner @org/team/extra${bad}`,
      `CODEOWNERS:6 owner not-an-owner${bad}`,
      `CODEOWNERS:6 owner @${bad}`,
    ])
  })

  it("does not check coverage unless asked", () => {
    const report = scan({ CODEOWNERS: "/docs/ @a", "src/a.ts": "x" }, {}, false)
    expect(report.findings).toEqual([])
  })

  it("reports tracked files no rule owns, by GitHub's gitignore-style matching", () => {
    const files: Record<string, string> = {
      CODEOWNERS: [
        "*.js @a",
        "/build/ @a",
        "docs/** @a",
        "/src/*.ts @a",
        "**/gen/ @a",
        "lib/*/index.ts @a",
        "/exact.txt @a",
        "q?.txt @a",
        "web @a",
        "/web/vendor/ @a",
      ].join("\n"),
      "x.js": "",
      "deep/dir/y.js": "",
      "build/out/z.bin": "",
      "docs/a/b.md": "",
      "src/a.ts": "",
      "src/sub/b.ts": "",
      "a/b/gen/c.txt": "",
      "lib/pkg/index.ts": "",
      "lib/pkg/deep/index.ts": "",
      "exact.txt": "",
      "sub/exact.txt": "",
      "q1.txt": "",
      "q12.txt": "",
      "web/app.css": "",
      "web/vendor/v.js": "",
      "README.md": "",
    }
    const report = scan(files, coverage)
    expect(report.findings).toEqual([
      "CODEOWNERS has no owner in CODEOWNERS.",
      "README.md has no owner in CODEOWNERS.",
      "lib/pkg/deep/index.ts has no owner in CODEOWNERS.",
      "q12.txt has no owner in CODEOWNERS.",
      "src/sub/b.ts has no owner in CODEOWNERS.",
      "sub/exact.txt has no owner in CODEOWNERS.",
    ])
  })

  // GitHub's examples in "About code owners" (github/docs, about-code-owners.md, read 2026-12-23, sha256 700caf36).
  it("follows GitHub's documented examples: docs/* owns only direct files, apps/ and **/logs any depth", () => {
    const report = scan(
      {
        CODEOWNERS: ["/CODEOWNERS @a", "docs/* @a", "apps/ @a", "**/logs @a"].join("\n"),
        "docs/getting-started.md": "",
        "docs/build-app/troubleshooting.md": "",
        "apps/a.js": "",
        "deep/apps/b.js": "",
        "build/logs/c.log": "",
        "deeply/nested/logs/d.log": "",
      },
      coverage,
    )
    expect(report.findings).toEqual([
      "docs/build-app/troubleshooting.md has no owner in CODEOWNERS.",
    ])
  })

  it("lets the last matching rule win, including a rule with no owner", () => {
    const report = scan(
      {
        CODEOWNERS: ["* @a", "/private/", "/private/open/ @b"].join("\n"),
        "private/secret.txt": "",
        "private/open/x.txt": "",
        "top.txt": "",
      },
      coverage,
    )
    expect(report.findings).toEqual(["private/secret.txt has no owner in CODEOWNERS."])
  })

  it("passes with coverage when every tracked file has an owner", () => {
    const report = scan({ CODEOWNERS: "* @a", "a.txt": "" }, coverage)
    expect(report).toEqual({
      findings: [],
      summary:
        "CODEOWNERS has 1 rule(s) with valid syntax and owners, and all 2 tracked file(s) have an owner.",
    })
  })

  it("does not count an invalid rule as coverage", () => {
    const report = scan({ CODEOWNERS: "* @a\n!x.txt @b @-bad", "x.txt": "" }, coverage)
    expect(report.findings).toHaveLength(2)
    expect(report.findings.some((f) => f.includes("has no owner"))).toBe(false)
  })

  it("treats escaped characters and escaped spaces in a pattern literally", () => {
    const report = scan(
      {
        CODEOWNERS: "/CODEOWNERS @a\n/my\\ file.txt @a\n/a\\*b.txt @a",
        "my file.txt": "",
        // Windows allows no `*` in a file name; the file the pattern must not match exists everywhere.
        ...(process.platform === "win32" ? {} : { "a*b.txt": "" }),
        "axb.txt": "",
      },
      coverage,
    )
    expect(report.findings).toEqual(["axb.txt has no owner in CODEOWNERS."])
  })

  it("matches dots and other regex characters in a pattern literally", () => {
    const report = scan(
      { CODEOWNERS: "/CODEOWNERS @a\n/a.b @a\n/c+d @a", "a.b": "", axb: "", "c+d": "", ccd: "" },
      coverage,
    )
    expect(report.findings).toEqual([
      "axb has no owner in CODEOWNERS.",
      "ccd has no owner in CODEOWNERS.",
    ])
  })

  it("reports when git cannot list files", () => {
    const report = scan({ CODEOWNERS: "* @a" }, coverage, false)
    expect(report.findings).toHaveLength(1)
    expect(report.findings[0]).toMatch(/^git ls-files failed, so coverage cannot be checked: /)
  })
})

describe("codeowners preset: policy", () => {
  const evidence = (value: unknown) =>
    fakeContext(fakeCheckEvidence({ output: { format: "json", success: true, value } }))

  it("passes with the summary", async () => {
    expect(
      await createCodeownersCheck().policy(evidence({ findings: [], summary: "fine" })),
    ).toEqual({
      outcome: "pass",
      rationale: "fine",
    })
  })

  it("fails with a docs link", async () => {
    const result = await createCodeownersCheck().policy(evidence({ findings: ["a"], summary: "s" }))
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toBe("1 CODEOWNERS problem(s):\n- a")
    expect(result.fix?.docs).toMatch(/^https:\/\/docs\.github\.com\/.*about-code-owners$/)
  })
})
