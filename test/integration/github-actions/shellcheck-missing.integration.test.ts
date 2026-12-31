// The github-actions check with no shellcheck on PATH: it must fail and name the cause, never skip `run:` steps.
// The rest of the real-path tests are in check.integration.test.ts.
import { mkdir, mkdtemp, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { evaluateGitHubActionsPolicy } from "../../../checks/github-actions.js"
import { checkWorkflows } from "../../../scripts/github-actions/lint.mjs"
import { removeTempDir } from "../../helpers/remove-temp-dir.js"

let root: string

async function writeWorkflow(name: string, yaml: string): Promise<void> {
  await writeFile(path.join(root, ".github", "workflows", name), yaml, "utf8")
}

const CLEAN_WORKFLOW = `name: CI
on:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - run: echo hello
`

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "repo-contract-github-actions-shellcheck-"))
  await mkdir(path.join(root, ".github", "workflows"), { recursive: true })
})

afterEach(async () => {
  await removeTempDir(root)
})

describe("github-actions check: full real path", () => {
  it("fails, naming the cause, when shellcheck cannot be found, instead of skipping the run: steps", async () => {
    await writeWorkflow("ci.yml", CLEAN_WORKFLOW)
    const evidence = checkWorkflows(root, { ...process.env, PATH: "" })
    expect(evidence.ok).toBe(false)
    expect(evidence.ok ? "" : evidence.error).toContain("exited with status 3")
    expect(evidence.ok ? "" : evidence.error).toContain("no-shellcheck")
    expect(evaluateGitHubActionsPolicy({ evidence }).outcome).toBe("fail")
  }, 30_000)
})
