<!-- Reader: a developer with one task to finish. Goal: finish it. Framework: Diátaxis how-to, numbered steps, a working result at the end, then a Next: link. -->

# Adopt one check at a time

A contract can start with one check and grow. Each new check is one line, and the rest keep passing.

1. Install the package, `tsx` and the tool for your first check:

   ```sh
   npm install --save-dev repo-contract tsx typescript
   ```

2. Run `npx repo-contract init`. It writes `repo-contract.config.mts`, `scripts/contract.mjs` and a `contract` script.
3. Replace the config's checks with the one you want first:

   ```ts
   import { spawn } from "node:child_process"
   import { defineRepoContract } from "repo-contract"
   import { createTypecheckCheck } from "repo-contract/presets"

   export default defineRepoContract({
     spawn,
     env: process.env,
     checks: { typecheck: createTypecheckCheck() },
   })
   ```

4. Run `npm run contract`. You see one `[PASS]` or `[FAIL]` line with its reason.
5. When it passes, add the next check, such as `lint: createLintCheck()` after installing ESLint, and run the contract again.

The result: a contract that passes today, which you widen one check per change.

Next: [Turn a warning into a failure on a date](ratchet-by-date.md)
