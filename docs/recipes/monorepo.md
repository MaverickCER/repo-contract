<!-- Reader: a developer with one task to finish. Goal: finish it. Framework: Diátaxis how-to, numbered steps, a working result at the end, then a Next: link. -->

# Run a contract per workspace in a monorepo

In a monorepo, each workspace can have its own contract, and a change needs only the workspaces it reaches.

1. Read the layout. `readWorkspaces` takes the files, so it works the same for npm, pnpm and Yarn:

   ```ts
   import { readFileSync } from "node:fs"
   import { readWorkspaces } from "repo-contract/affected"

   const read = readWorkspaces({
     "package.json": readFileSync("package.json", "utf8"),
     "packages/core/package.json": readFileSync("packages/core/package.json", "utf8"),
     "packages/ui/package.json": readFileSync("packages/ui/package.json", "utf8"),
   })
   if (!read.ok) throw new Error(read.error)
   ```

2. Run each affected workspace's contract and print one summary:

   ```ts
   import { spawn } from "node:child_process"
   import { defineRepoContract, runRepoContract } from "repo-contract"
   import {
     readWorkspaces,
     renderWorkspaceSummary,
     runWorkspaceContracts,
   } from "repo-contract/affected"

   declare const read: Extract<ReturnType<typeof readWorkspaces>, { ok: true }>

   const summary = await runWorkspaceContracts({
     layout: read.layout,
     changedFiles: ["packages/core/index.ts"],
     run: async (workspace) => {
       const { verdict } = await runRepoContract(
         defineRepoContract({
           spawn,
           env: process.env,
           checks: {
             test: {
               run: ["npm", "test"],
               cwd: workspace.dir,
               policy: ({ result }) =>
                 result.exitCode === 0
                   ? { outcome: "pass", rationale: "tests passed" }
                   : { outcome: "fail", rationale: `npm test exited ${String(result.exitCode)}` },
             },
           },
         }),
       )
       return verdict
     },
   })
   console.log(renderWorkspaceSummary(summary))
   ```

   A change in `packages/core` also runs every workspace that depends on it. A changed file outside every workspace,
   such as the lockfile, runs them all.

The result: one `[PASS]` or `[FAIL]` line per workspace. [`examples/monorepo/`](../../examples/monorepo/README.md)
is a runnable copy.

Next: [the Guide](../../GUIDE.md), for every option.
