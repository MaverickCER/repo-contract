import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { runAdrGovernanceCheck } from "../../../scripts/adr-governance/check.js"
import { createIsolatedGitEnv } from "../../helpers/isolated-git-env.js"
import { assertScratchDir } from "../../helpers/scratch-dir.js"

/**
 * The complete path through to evidence. It uses a scratch git repository and a `git diff` against
 * a base branch. Commit messages are scanned for `ADR NNNN` references, which resolve against a
 * `specs/decisions/` directory. No subprocess is spawned for the check itself, per the project's
 * real-behavior-over-mocking house style.
 */

let root: string

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", env: createIsolatedGitEnv(root) })
}

function commitAll(message: string): void {
  git("add", "-A")
  git("commit", "-m", message)
}

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "repo-contract-adr-governance-integration-"))
  assertScratchDir(root)
  git("init", "-q")
  git("config", "user.email", "test@example.com")
  git("config", "user.name", "Test")
  // Isolate from a contributor's global config: signed commits would prompt/fail
  // in a scratch repo, and an inherited hooksPath could run unrelated hooks.
  git("config", "commit.gpgsign", "false")
  git("config", "core.hooksPath", "")
  await mkdir(path.join(root, "src/execution"), { recursive: true })
  await mkdir(path.join(root, "src/policy"), { recursive: true })
  await mkdir(path.join(root, "specs/decisions"), { recursive: true })
  await writeFile(
    path.join(root, "specs/decisions/0001-fixture-decision.md"),
    "# 0001: A fixture decision\n",
    "utf8",
  )
  commitAll("initial commit on main")
  // `-B` (create-or-reset, then switch) rather than assuming `git init`'s default branch name is
  // "main". On a host with a different `init.defaultBranch` it isn't. Every
  // `runAdrGovernanceCheck(root, "main")` call below would then diff against an unresolvable ref.
  // scripts/diff-files.ts swallows that failure and returns an empty file list. Every assertion in
  // this file would then pass vacuously. See test/unit/diff-files.test.ts's host-independent
  // pattern.
  git("checkout", "-q", "-B", "main")
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe("runAdrGovernanceCheck: full real path", () => {
  it("is unsatisfied when a governed file changes with no ADR touched and no commit-message reference", async () => {
    git("checkout", "-q", "-b", "feature")
    await writeFile(path.join(root, "src/execution/spawn-check.ts"), "// change\n", "utf8")
    commitAll("touch execution engine")

    const evidence = await runAdrGovernanceCheck(root, "main")

    expect(evidence.governedFilesTouched).toEqual(["src/execution/spawn-check.ts"])
    expect(evidence.adrFilesTouched).toEqual([])
    expect(evidence.satisfied).toBe(false)
  }, 30_000)

  it("still governs a file renamed OUT of src/execution/: reports the governed side, unsatisfied with no ADR", async () => {
    await writeFile(path.join(root, "src/execution/legacy.ts"), "export const x = 1\n", "utf8")
    commitAll("add src/execution/legacy.ts") // on main
    git("checkout", "-q", "-b", "feature")
    await mkdir(path.join(root, "src/util"), { recursive: true })
    git("mv", "src/execution/legacy.ts", "src/util/legacy.ts")
    commitAll("move legacy.ts out of the execution engine")

    const evidence = await runAdrGovernanceCheck(root, "main")

    expect(evidence.governedFilesTouched).toEqual(["src/execution/legacy.ts"])
    expect(evidence.adrFilesTouched).toEqual([])
    expect(evidence.satisfied).toBe(false)
  }, 30_000)

  it("is satisfied when the same change also touches specs/decisions/, even just amending an existing ADR", async () => {
    git("checkout", "-q", "-b", "feature")
    await writeFile(path.join(root, "src/policy/run-policies.ts"), "// change\n", "utf8")
    await writeFile(
      path.join(root, "specs/decisions/0001-fixture-decision.md"),
      "# 0001: A fixture decision\n\namended\n",
      "utf8",
    )
    commitAll("touch policy engine and amend an ADR")

    const evidence = await runAdrGovernanceCheck(root, "main")

    expect(evidence.governedFilesTouched).toEqual(["src/policy/run-policies.ts"])
    expect(evidence.adrFilesTouched).toEqual(["specs/decisions/0001-fixture-decision.md"])
    expect(evidence.satisfied).toBe(true)
  }, 30_000)

  it.each(["ADR 0001", "ADR-0001", "adr0001"])(
    "is satisfied by a valid commit-message reference in the form %j, resolved against a real ADR file",
    async (reference) => {
      git("checkout", "-q", "-b", "feature")
      await writeFile(path.join(root, "src/execution/spawn-check.ts"), "// change\n", "utf8")
      commitAll(`refactor(execution): touch spawn-check\n\nSee ${reference} for the reasoning.`)

      const evidence = await runAdrGovernanceCheck(root, "main")

      expect(evidence.referencedAdrNumbers).toEqual(["0001"])
      expect(evidence.resolvedAdrNumbers).toEqual(["0001"])
      expect(evidence.satisfied).toBe(true)
    },
    30_000,
  )

  it("does not accept a near-miss like 'ADR 00012' as a reference to ADR 0001", async () => {
    git("checkout", "-q", "-b", "feature")
    await writeFile(path.join(root, "src/execution/spawn-check.ts"), "// change\n", "utf8")
    commitAll("refactor(execution): touch spawn-check\n\nSee ADR 00012 for the reasoning.")

    const evidence = await runAdrGovernanceCheck(root, "main")

    expect(evidence.referencedAdrNumbers).not.toContain("0001")
    expect(evidence.resolvedAdrNumbers).not.toContain("0001")
    expect(evidence.satisfied).toBe(false)
  }, 30_000)

  it("is unsatisfied when a commit references a number with no corresponding ADR file: proving cross-validation, not just regex-shape", async () => {
    git("checkout", "-q", "-b", "feature")
    await writeFile(path.join(root, "src/execution/spawn-check.ts"), "// change\n", "utf8")
    commitAll("refactor(execution): touch spawn-check\n\nSee ADR 9999 for the reasoning.")

    const evidence = await runAdrGovernanceCheck(root, "main")

    expect(evidence.referencedAdrNumbers).toEqual(["9999"])
    expect(evidence.resolvedAdrNumbers).toEqual([])
    expect(evidence.satisfied).toBe(false)
  }, 30_000)

  it("is satisfied trivially when nothing under src/execution/ or src/policy/ changed", async () => {
    git("checkout", "-q", "-b", "feature")
    await writeFile(path.join(root, "README.md"), "unrelated change\n", "utf8")
    commitAll("unrelated change")

    const evidence = await runAdrGovernanceCheck(root, "main")

    expect(evidence.governedFilesTouched).toEqual([])
    expect(evidence.satisfied).toBe(true)
  }, 30_000)
})
