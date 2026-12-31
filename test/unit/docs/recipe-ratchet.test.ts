import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import type { CheckDefinitionConfig, RepoContractConfig } from "../../../src/index.js"
import { runRepoContract } from "../../../src/index.js"
import { listTypescriptBlocks } from "../../helpers/compile-virtual.js"
import { ROOT } from "../../helpers/doc-comments.js"
import { createIsolatedGitEnv } from "../../helpers/isolated-git-env.js"
import { removeTempDir } from "../../helpers/remove-temp-dir.js"
import { assertScratchDir } from "../../helpers/scratch-dir.js"

/**
 * docs/recipes/ratchet-by-date.md promises that its policy prints `[WARN]` and still passes before the date, and
 * fails from the date with no config change. This runs the recipe's own code block, not a copy: its one import is
 * pointed at the source, and its `git grep` runs in a scratch repository with a TODO in src/.
 */
const recipe = listTypescriptBlocks(
  await import("node:fs").then((fs) =>
    fs.readFileSync(path.join(ROOT, "docs", "recipes", "ratchet-by-date.md"), "utf8"),
  ),
)[0]

let scratch = ""
let config: RepoContractConfig

beforeAll(async () => {
  scratch = realpathSync(mkdtempSync(path.join(tmpdir(), "rc-recipe-ratchet-")))
  assertScratchDir(scratch)
  const env = createIsolatedGitEnv(scratch)
  mkdirSync(path.join(scratch, "src"))
  writeFileSync(path.join(scratch, "src", "a.ts"), "// TODO: remove\n")
  for (const args of [
    ["init", "-q"],
    ["add", "src/a.ts"],
  ])
    execFileSync("git", args, { cwd: scratch, env, stdio: "ignore" })
  const source = (recipe ?? "").replace(
    'from "repo-contract"',
    `from ${JSON.stringify(pathToFileURL(path.join(ROOT, "src", "index.ts")).href)}`,
  )
  const file = path.join(scratch, "contract.ts")
  writeFileSync(file, source)
  config = ((await import(pathToFileURL(file).href)) as { default: RepoContractConfig }).default
})

afterEach(() => {
  vi.useRealTimers()
})

afterAll(async () => {
  await removeTempDir(scratch)
})

/** Runs the recipe's contract in the scratch repository on the given day. */
async function runOn(day: string) {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(day) })
  const noTodo: CheckDefinitionConfig | undefined = config.checks.noTodo
  if (noTodo === undefined) throw new Error("the recipe's config has no noTodo check")
  return runRepoContract({
    ...config,
    env: createIsolatedGitEnv(scratch),
    checks: { noTodo: { ...noTodo, cwd: scratch } },
  })
}

describe("docs/recipes/ratchet-by-date.md", () => {
  it("imports only repo-contract and node:child_process, so the rewrite reaches every import", () => {
    expect(recipe).toBeDefined()
    expect([...(recipe ?? "").matchAll(/from "([^"]+)"/g)].map(([, name]) => name)).toEqual([
      "node:child_process",
      "repo-contract",
    ])
  })

  it("warns before the date without failing the run, and fails from the date", async () => {
    const before = await runOn("2027-02-28T23:59:59Z")
    expect(before.verdict.checks.noTodo.outcome).toBe("warn")
    expect(before.verdict.checks.noTodo.rationale).toContain("This fails from 2027-03-01.")
    expect(before.verdict.passed).toBe(true)

    const from = await runOn("2027-03-01T00:00:00Z")
    expect(from.verdict.checks.noTodo.outcome).toBe("fail")
    expect(from.verdict.passed).toBe(false)
  })
})
