<!-- Reader: a developer with one task to finish. Goal: finish it. Framework: Diátaxis how-to, numbered steps, a working result at the end, then a Next: link. -->

# Turn a warning into a failure on a date

A new rule can warn first, so the team sees it, and fail from a date you choose. The date lives in the policy, so a
reviewer sees it in the config.

1. Write the check with a policy that warns before the date and fails after it:

   ```ts
   import { spawn } from "node:child_process"
   import { defineRepoContract } from "repo-contract"

   const FAIL_FROM = new Date("2027-03-01T00:00:00Z")

   export default defineRepoContract({
     spawn,
     env: process.env,
     checks: {
       noTodo: {
         run: ["git", "grep", "--count", "TODO", "--", "src"],
         policy: ({ result }) => {
           // git grep exits 1 when nothing matches.
           if (result.exitCode === 1) return { outcome: "pass", rationale: "No TODO left in src/." }
           const rationale = `src/ still has TODO comments:\n${result.stdout}`
           return new Date() < FAIL_FROM
             ? { outcome: "warn", rationale: `${rationale}This fails from 2027-03-01.` }
             : { outcome: "fail", rationale }
         },
       },
     },
   })
   ```

2. Run `npm run contract`. Until the date it prints `[WARN] noTodo` and the run passes.
3. On the date it prints `[FAIL] noTodo`, with no config change.

The result: one reviewed line holds the date, and the warning names it, so nobody is surprised.

Next: [Waive one finding until a date](waive-with-expiry.md)
