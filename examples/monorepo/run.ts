// Runs one repo-contract per workspace of this monorepo and prints one combined summary. The file
// list below stands in for `git diff --name-only`; change it to see other workspaces run.
// Run it with `npm run walkthrough` (or `tsx run.ts`) from this directory. It exits 1 the moment
// the summary differs from what ./README.md says.
import { spawn } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { defineRepoContract, runRepoContract } from "repo-contract"
import {
  readWorkspaces,
  renderWorkspaceSummary,
  runWorkspaceContracts,
} from "repo-contract/affected"

// The demo monorepo lives in ./repo, so this example installs like the others.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "repo")

/** Every package.json below the root (skipping node_modules), plus the root's lock files. */
function collect(directory: string, found: Record<string, string> = {}): Record<string, string> {
  for (const entry of readdirSync(path.join(root, directory), { withFileTypes: true })) {
    const relative = path.posix.join(directory, entry.name)
    if (entry.name === "node_modules") continue
    if (entry.isDirectory()) collect(relative, found)
    else if (entry.name === "package.json") {
      found[relative] = readFileSync(path.join(root, relative), "utf8")
    }
  }
  return found
}

const read = readWorkspaces({
  "package.json": readFileSync(path.join(root, "package.json"), "utf8"),
  ...collect("packages"),
  ...collect("apps"),
})
if (!read.ok) throw new Error(read.error)

// A change in the core package reaches the packages that use it, and the ones that use those.
const changedFiles = ["packages/core/index.ts"]

const summary = await runWorkspaceContracts({
  layout: read.layout,
  changedFiles,
  run: async (workspace) => {
    const { verdict } = await runRepoContract(
      defineRepoContract({
        spawn,
        env: process.env,
        checks: {
          // Each workspace's own checks go here: its test script, its lint, its typecheck.
          hello: {
            run: [process.execPath, "-e", `console.log(${JSON.stringify(workspace.name)})`],
            cwd: path.join(root, workspace.dir),
            policy: () => ({ outcome: "pass", rationale: "the workspace's checks ran" }),
          },
        },
      }),
    )
    return verdict
  },
})

console.log(renderWorkspaceSummary(summary))
const expected = [
  "[PASS] @mono/web",
  "[PASS] @mono/core",
  "[PASS] @mono/ui",
  "3 of 3 workspaces passed; 0 skipped.",
].join("\n")
if (renderWorkspaceSummary(summary) !== expected) {
  console.error("The summary differs from ./README.md.")
  process.exitCode = 1
}
