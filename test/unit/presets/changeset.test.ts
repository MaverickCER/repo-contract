import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { checkCommand } from "../../helpers/check-command.js"
import { createChangesetCheck } from "../../../src/presets/changeset.js"
import { fakeCheckEvidence, fakeContext } from "./fixtures.js"
import { assertScratchDir } from "../../helpers/scratch-dir.js"

const root = mkdtempSync(path.join(tmpdir(), "changeset-"))
afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

let counter = 0
/** A repository whose `main` holds `base` files and whose HEAD adds or edits `branch` files. */
function scan(
  base: Record<string, string>,
  branch: Record<string, string>,
  options: Parameters<typeof createChangesetCheck>[0] = { base: "main" },
  env: Record<string, string> = {},
): { findings: string[]; summary: string } {
  const cwd = path.join(root, `case-${String(counter++)}`)
  mkdirSync(cwd)
  const git = (...args: string[]) =>
    spawnSync(
      "git",
      [
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@example.com",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd },
    )
  const write = (files: Record<string, string>) => {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(cwd, name)), { recursive: true })
      writeFileSync(path.join(cwd, name), content)
    }
  }
  assertScratchDir(cwd)
  git("init", "-q", "-b", "main")
  // No global or system hook runs in this scratch repository: its commits test this code alone.
  git("config", "core.hooksPath", "")
  write({ "keep.txt": "k", ...base })
  git("add", "-A")
  git("commit", "-q", "-m", "base")
  git("checkout", "-q", "-b", "feature")
  write(branch)
  git("add", "-A")
  git("commit", "-q", "--allow-empty", "-m", "change")
  const argv = createChangesetCheck(options).run as readonly string[]
  const run = spawnSync(...checkCommand(argv), {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...env, GIT_CEILING_DIRECTORIES: root },
  })
  expect(run.stderr).toBe("")
  expect(run.status).toBe(0)
  return JSON.parse(run.stdout) as { findings: string[]; summary: string }
}
const main = { base: "main" }

describe("changeset preset: options", () => {
  it("runs repo-contract changeset with src/ and origin/main by default and no skipEnv", () => {
    const [command, scan, json] = createChangesetCheck().run as readonly string[]
    expect([command, scan]).toEqual(["repo-contract", "changeset"])
    expect(JSON.parse(json!)).toEqual({ paths: ["src/"], base: "origin/main" })
    expect(createChangesetCheck().output).toEqual({ format: "json" })
  })

  it("passes the given options to the script", () => {
    const argv = createChangesetCheck({ paths: ["lib/"], base: "origin/dev", skipEnv: "SKIP_CS" })
      .run as readonly string[]
    expect(JSON.parse(argv[2]!)).toEqual({
      paths: ["lib/"],
      base: "origin/dev",
      skipEnv: "SKIP_CS",
    })
  })

  it.each([null, [], "x"])("rejects options that are not an object: %j", (bad) => {
    expect(() => createChangesetCheck(bad as never)).toThrow(
      /createChangesetCheck: options must be an object/,
    )
  })

  it.each([[[]], ["src"], [[""]], [[" "]], [[1]]])("rejects paths %j", (paths) => {
    expect(() => createChangesetCheck({ paths: paths as never })).toThrow(RangeError)
    expect(() => createChangesetCheck({ paths: paths as never })).toThrow(
      /createChangesetCheck: paths must be a non-empty list of paths/,
    )
  })

  it.each(["", " ", "-p", 3])("rejects base %j", (base) => {
    expect(() => createChangesetCheck({ base: base as never })).toThrow(
      /createChangesetCheck: base must be a git ref that does not start with "-"/,
    )
  })

  it.each(["", "1A", "A-B", "A B", 3, "$X"])("rejects skipEnv %j", (skipEnv) => {
    expect(() => createChangesetCheck({ skipEnv: skipEnv as never })).toThrow(
      /createChangesetCheck: skipEnv must be an environment variable name/,
    )
  })

  it.each(["SKIP", "_x", "Skip_1"])("accepts skipEnv %j", (skipEnv) => {
    expect(() => createChangesetCheck({ skipEnv })).not.toThrow()
  })
})

describe("changeset preset: the real script", () => {
  it("passes when nothing under paths changed", () => {
    expect(scan({}, { "docs/a.md": "x" }, main)).toEqual({
      findings: [],
      summary: "No file under src/ changed against main.",
    })
  })

  it("passes when src changed and a new changeset exists", () => {
    const report = scan({}, { "src/a.ts": "x", ".changeset/brave-owl.md": "x" }, main)
    expect(report).toEqual({
      findings: [],
      summary: "1 file(s) under src/ changed and .changeset/brave-owl.md is new.",
    })
  })

  it("fails when src changed and no changeset was added, naming up to three files", () => {
    const report = scan({}, { "src/a.ts": "1", "src/b.ts": "2", "src/sub/c.ts": "3" }, main)
    expect(report).toEqual({
      findings: [
        "3 file(s) under src/ changed against main (src/a.ts, src/b.ts, src/sub/c.ts), but no new .changeset/*.md was added.",
      ],
      summary: "",
    })
    const many = scan(
      {},
      { "src/a.ts": "1", "src/b.ts": "2", "src/c.ts": "3", "src/d.ts": "4" },
      main,
    )
    expect(many.findings[0]).toContain("(src/a.ts, src/b.ts, src/c.ts, ...)")
  })

  it("does not count README.md, a nested file, a non-markdown file or an edited changeset", () => {
    const report = scan(
      { ".changeset/old.md": "old" },
      {
        "src/a.ts": "x",
        ".changeset/README.md": "r",
        ".changeset/sub/x.md": "x",
        ".changeset/config.json": "{}",
        ".changeset/old.md": "edited",
      },
      main,
    )
    expect(report.findings).toHaveLength(1)
  })

  it("matches a path as a directory prefix or a whole file", () => {
    expect(scan({}, { "lib/a.ts": "x" }, { base: "main", paths: ["lib"] }).findings).toHaveLength(1)
    expect(
      scan({}, { "lib/a.ts": "x" }, { base: "main", paths: ["lib/a.ts"] }).findings,
    ).toHaveLength(1)
  })

  it("does not match a path that only shares a name prefix", () => {
    expect(scan({}, { "src-extra/a.ts": "x" }, main).findings).toEqual([])
    expect(scan({}, { "library/a.ts": "x" }, { base: "main", paths: ["lib"] }).findings).toEqual([])
  })

  it("scopes the message to every configured path", () => {
    const two = scan({}, { "app/a.ts": "x" }, { base: "main", paths: ["src/", "app/"] })
    expect(two.findings[0]).toContain("under src/, app/ changed")
  })

  it("passes without reading the diff when the skip variable is 1", () => {
    const options = { base: "main", skipEnv: "SKIP_CHANGESET" }
    expect(scan({}, { "src/a.ts": "x" }, options, { SKIP_CHANGESET: "1" })).toEqual({
      findings: [],
      summary: "Skipped: SKIP_CHANGESET is 1.",
    })
  })

  it("does not skip for any other value, or when skipEnv is not configured", () => {
    const options = { base: "main", skipEnv: "SKIP_CHANGESET" }
    expect(scan({}, { "src/a.ts": "x" }, options, { SKIP_CHANGESET: "0" }).findings).toHaveLength(1)
    expect(scan({}, { "src/a.ts": "x" }, options, {}).findings).toHaveLength(1)
    expect(scan({}, { "src/a.ts": "x" }, main, { SKIP_CHANGESET: "1" }).findings).toHaveLength(1)
  })

  it("explains a base ref git cannot find", () => {
    const report = scan({}, { "src/a.ts": "x" }, { base: "origin/nope" })
    expect(report.findings).toHaveLength(1)
    expect(report.findings[0]).toMatch(
      /^git diff against origin\/nope failed: .+\. Fetch the base ref first, for example git fetch origin\.$/,
    )
  })
})

describe("changeset preset: policy", () => {
  const evidence = (value: unknown) =>
    fakeContext(fakeCheckEvidence({ output: { format: "json", success: true, value } }))

  it("passes with the summary", async () => {
    expect(
      await createChangesetCheck().policy(evidence({ findings: [], summary: "fine" })),
    ).toEqual({
      outcome: "pass",
      rationale: "fine",
    })
  })

  it("fails with a fix that creates a changeset", async () => {
    expect(
      await createChangesetCheck().policy(evidence({ findings: ["a"], summary: "s" })),
    ).toEqual({
      outcome: "fail",
      rationale: "1 changeset problem(s):\n- a",
      fix: { command: "npx changeset" },
    })
  })
})
