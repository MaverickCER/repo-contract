import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { checkCommand } from "../../helpers/check-command.js"
import { createAdrGovernanceCheck } from "../../../src/presets/adr-governance.js"
import type { AdrGovernanceOptions } from "../../../src/presets/adr-governance.js"
import {
  evaluateAdrReport,
  isAdrReport,
} from "../../../src/presets/rules/adr-governance-evidence.js"
import type { AdrGovernanceReport } from "../../../src/presets/rules/adr-governance-evidence.js"
import type { CheckEvidence } from "../../../src/types.js"
import { createIsolatedGitEnv } from "../../helpers/isolated-git-env.js"
import { fakeCheckEvidence, fakeContext } from "./fixtures.js"
import { assertScratchDir } from "../../helpers/scratch-dir.js"

const tmp = mkdtempSync(path.join(tmpdir(), "adr-preset-"))
afterAll(() => {
  rmSync(tmp, { recursive: true, force: true })
})
let counter = 0

/** A scratch repository on `main` holding one ADR and one governed file. */
function repository(): {
  root: string
  git: (...args: string[]) => string
  write: (file: string, text?: string) => void
} {
  counter += 1
  const root = path.join(tmp, `repo-${String(counter)}`)
  mkdirSync(root)
  const git = (...args: string[]): string =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", env: createIsolatedGitEnv(root) })
  const write = (file: string, text = "x\n"): void => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  assertScratchDir(root)
  git("init", "-q", "-b", "main")
  git("config", "user.email", "t@example.com")
  git("config", "user.name", "T")
  git("config", "commit.gpgsign", "false")
  git("config", "core.hooksPath", "")
  write("docs/decisions/0001-first.md")
  write("src/core/a.ts")
  write("src/other/b.ts")
  git("add", "-A")
  git("commit", "-q", "-m", "initial")
  git("checkout", "-q", "-b", "feature")
  return { root, git, write }
}

function scan(root: string, options: AdrGovernanceOptions = { base: "main" }): AdrGovernanceReport {
  const run = createAdrGovernanceCheck({ base: "main", ...options }).run as string[]
  const spawned = spawnSync(...checkCommand(run), {
    cwd: root,
    encoding: "utf8",
    env: createIsolatedGitEnv(root),
  })
  expect(spawned.status).toBe(0)
  return JSON.parse(spawned.stdout) as AdrGovernanceReport
}

describe("createAdrGovernanceCheck scanner against a real repository", () => {
  it("reports nothing governed when only an ungoverned file changed", () => {
    const { root, git, write } = repository()
    write("README.md")
    git("add", "-A")
    git("commit", "-q", "-m", "docs")
    expect(scan(root, { base: "main", governed: ["src/core/"] })).toEqual({
      baseRef: "main",
      governedFilesTouched: [],
      adrFilesTouched: [],
      commitsScanned: 0,
      referencedAdrNumbers: [],
      resolvedAdrNumbers: [],
      satisfied: true,
    })
  })

  it("is satisfied without reading commits when the ADR folder changed", () => {
    const { root, git, write } = repository()
    write("src/core/a.ts", "y\n")
    write("docs/decisions/0002-second.md")
    git("add", "-A")
    git("commit", "-q", "-m", "change")
    const report = scan(root)
    expect(report).toMatchObject({
      governedFilesTouched: ["src/core/a.ts"],
      adrFilesTouched: ["docs/decisions/0002-second.md"],
      commitsScanned: 0,
      satisfied: true,
    })
  })

  it("is unsatisfied with no ADR touched and no reference, counting the commits", () => {
    const { root, git, write } = repository()
    write("src/core/a.ts", "y\n")
    git("add", "-A")
    git("commit", "-q", "-m", "one")
    write("src/core/c.ts")
    git("add", "-A")
    git("commit", "-q", "-m", "two")
    expect(scan(root)).toMatchObject({
      governedFilesTouched: ["src/core/a.ts", "src/core/c.ts"],
      adrFilesTouched: [],
      commitsScanned: 2,
      referencedAdrNumbers: [],
      satisfied: false,
    })
  })

  it("accepts a reference to an ADR that exists, in each spelling, and rejects one that does not", () => {
    for (const [message, resolved, satisfied] of [
      ["fix per ADR 0001", ["0001"], true],
      ["fix per adr-0001", ["0001"], true],
      ["fix per ADR0001", ["0001"], true],
      ["fix per ADR 0099", [], false],
      ["fix per ADR 12345", [], false],
    ] as const) {
      const { root, git, write } = repository()
      write("src/core/a.ts", "y\n")
      git("add", "-A")
      git("commit", "-q", "-m", message)
      const report = scan(root)
      expect([report.resolvedAdrNumbers, report.satisfied]).toEqual([resolved, satisfied])
    }
  })

  it("lists each referenced number once", () => {
    const { root, git, write } = repository()
    write("src/core/a.ts", "y\n")
    git("add", "-A")
    git("commit", "-q", "-m", "ADR 0001 and ADR 0001 and ADR 0007")
    expect(scan(root)).toMatchObject({
      referencedAdrNumbers: ["0001", "0007"],
      resolvedAdrNumbers: ["0001"],
    })
  })

  it("counts a file moved out of a governed path as a change to it", () => {
    const { root, git } = repository()
    renameSync(path.join(root, "src/core/a.ts"), path.join(root, "src/other/a.ts"))
    git("add", "-A")
    git("commit", "-q", "-m", "move")
    expect(scan(root, { base: "main", governed: ["src/core/"] }).governedFilesTouched).toEqual([
      "src/core/a.ts",
    ])
  })

  it("counts a file moved into a governed path as a change to the new path", () => {
    const { root, git } = repository()
    renameSync(path.join(root, "src/other/b.ts"), path.join(root, "src/core/b.ts"))
    git("add", "-A")
    git("commit", "-q", "-m", "move in")
    expect(scan(root, { base: "main", governed: ["src/core/"] }).governedFilesTouched).toEqual([
      "src/core/b.ts",
    ])
  })

  it("resolves a number only against a file named NNNN-, not a longer number", () => {
    const { root, git, write } = repository()
    write("longer/00012-x.md")
    write("src/core/a.ts", "y\n")
    git("add", "-A")
    git("commit", "-q", "-m", "ADR 0001")
    expect(scan(root, { base: "main", adrDir: "longer" }).resolvedAdrNumbers).toEqual([])
  })

  it("reads an unresolvable base as no change", () => {
    const { root } = repository()
    expect(scan(root, { base: "nowhere" })).toMatchObject({
      governedFilesTouched: [],
      satisfied: true,
    })
  })

  it("uses the configured ADR folder and governs every prefix given", () => {
    const { root, git, write } = repository()
    write("src/other/b.ts", "y\n")
    write("specs/0002-x.md")
    git("add", "-A")
    git("commit", "-q", "-m", "change")
    expect(
      scan(root, { base: "main", governed: ["src/core/", "src/other/"], adrDir: "specs" }),
    ).toMatchObject({
      governedFilesTouched: ["src/other/b.ts"],
      adrFilesTouched: ["specs/0002-x.md"],
    })
  })

  it("resolves ADR numbers against the configured folder, and treats a missing folder as empty", () => {
    const { root, git, write } = repository()
    write("src/core/a.ts", "y\n")
    git("add", "-A")
    git("commit", "-q", "-m", "ADR 0001")
    expect(scan(root, { base: "main", adrDir: "elsewhere" }).resolvedAdrNumbers).toEqual([])
  })
})

describe("evaluateAdrReport", () => {
  const report = (overrides: Partial<AdrGovernanceReport> = {}): AdrGovernanceReport => ({
    baseRef: "origin/main",
    governedFilesTouched: ["src/a.ts"],
    adrFilesTouched: [],
    commitsScanned: 3,
    referencedAdrNumbers: [],
    resolvedAdrNumbers: [],
    satisfied: false,
    ...overrides,
  })

  it("passes when nothing governed changed, naming the paths and base", () => {
    expect(
      evaluateAdrReport(report({ governedFilesTouched: [] }), ["src/"], "docs/decisions"),
    ).toEqual({
      outcome: "pass",
      rationale:
        "No files under src/ changed relative to origin/main. Nothing is governed by this check.",
    })
  })

  it("passes when the ADR folder was touched, listing the files", () => {
    const result = evaluateAdrReport(report({ adrFilesTouched: ["d/0002-x.md"] }), ["src/"], "d")
    expect(result).toEqual({
      outcome: "pass",
      rationale: "1 file(s) under d/ were touched in this diff:\n- d/0002-x.md",
    })
  })

  it("passes on a resolved reference", () => {
    const result = evaluateAdrReport(
      report({ satisfied: true, resolvedAdrNumbers: ["0001", "0003"] }),
      ["src/"],
      "d",
    )
    expect(result.rationale).toBe(
      "Governed files changed, but a commit message references existing ADR(s): 0001, 0003.",
    )
  })

  it("fails with the files, the count and a next step, joining prefixes as a phrase", () => {
    const result = evaluateAdrReport(report(), ["src/a/", "src/b/", "src/c/"], "d")
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toBe(
      [
        "1 file(s) under src/a/, src/b/ or src/c/ changed relative to origin/main, but no d/ file was touched and none of the 3 commit message(s) on this branch references an existing ADR:",
        "- src/a.ts",
        'Add or amend an ADR under d/, or reference one (for example "ADR 0002") in a commit message on this branch.',
      ].join("\n"),
    )
    expect(result.fix).toEqual({ docs: "https://adr.github.io/" })
    expect(evaluateAdrReport(report(), ["src/a/", "src/b/"], "d").rationale).toContain(
      "src/a/ or src/b/ changed",
    )
  })
})

describe("isAdrReport", () => {
  const valid = {
    baseRef: "b",
    governedFilesTouched: [],
    adrFilesTouched: [],
    commitsScanned: 0,
    resolvedAdrNumbers: [],
    satisfied: true,
  }
  it("accepts a full report and rejects any missing or mistyped field", () => {
    expect(isAdrReport(valid)).toBe(true)
    expect(isAdrReport(null)).toBe(false)
    expect(isAdrReport("x")).toBe(false)
    for (const key of Object.keys(valid)) {
      expect(isAdrReport({ ...valid, [key]: undefined })).toBe(false)
      expect(
        isAdrReport({
          ...valid,
          [key]: typeof (valid as Record<string, unknown>)[key] === "number" ? "x" : 5,
        }),
      ).toBe(false)
    }
  })

  it.each(["governedFilesTouched", "adrFilesTouched", "resolvedAdrNumbers"])(
    "rejects a %s list that holds something other than text",
    (key) => {
      expect(isAdrReport({ ...valid, [key]: ["a", 5] })).toBe(false)
      expect(isAdrReport({ ...valid, [key]: [null] })).toBe(false)
    },
  )
})

describe("createAdrGovernanceCheck preset", () => {
  it("rejects malformed options", () => {
    expect(() => createAdrGovernanceCheck(null as never)).toThrow(TypeError)
    expect(() => createAdrGovernanceCheck({ governed: [] })).toThrow("governed must be a list")
    expect(() => createAdrGovernanceCheck({ governed: "src/" as never })).toThrow(
      "governed must be a list",
    )
    expect(() => createAdrGovernanceCheck({ governed: [""] })).toThrow("governed[0]")
    expect(() => createAdrGovernanceCheck({ adrDir: "" })).toThrow("adrDir")
    expect(() => createAdrGovernanceCheck({ base: "" })).toThrow("base")
  })

  it("passes the base, governed prefixes and folder to the scanner with documented defaults", () => {
    const run = createAdrGovernanceCheck().run as string[]
    expect(run).toEqual([
      "repo-contract",
      "adr-governance",
      "origin/main",
      '["src/"]',
      "docs/decisions",
    ])
  })

  const verdict = (value: unknown, overrides: Partial<CheckEvidence> = {}) =>
    createAdrGovernanceCheck().policy(
      fakeContext(
        fakeCheckEvidence({ output: { format: "json", success: true, value }, ...overrides }),
      ),
    )

  it("judges the report through the configured paths", async () => {
    const result = await verdict({
      baseRef: "origin/main",
      governedFilesTouched: ["src/a.ts"],
      adrFilesTouched: [],
      commitsScanned: 1,
      referencedAdrNumbers: [],
      resolvedAdrNumbers: [],
      satisfied: false,
    })
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("under src/ changed")
    expect(result.rationale).toContain("docs/decisions/")
  })

  it("fails with a fix on an invalid report, an unclean exit or a killed run", async () => {
    const invalid = await verdict({ nope: true })
    expect(invalid.outcome).toBe("fail")
    expect(invalid.rationale).toContain("did not print a valid JSON report")
    expect(invalid.fix).toEqual({ docs: "https://adr.github.io/" })
    const report = {
      baseRef: "b",
      governedFilesTouched: [],
      adrFilesTouched: [],
      commitsScanned: 0,
      resolvedAdrNumbers: [],
      satisfied: true,
    }
    expect((await verdict(report, { exitCode: 1 })).outcome).toBe("fail")
    expect((await verdict(report, { exitCode: null, status: "timed_out" })).outcome).toBe("fail")
    expect((await verdict(report)).outcome).toBe("pass")
  })
})
