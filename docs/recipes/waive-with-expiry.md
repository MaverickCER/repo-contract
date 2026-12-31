<!-- Reader: a developer with one task to finish. Goal: finish it. Framework: Diátaxis how-to, numbered steps, a working result at the end, then a Next: link. -->

# Waive one finding until a date

Sometimes a finding is real but cannot be fixed yet, such as an advisory with no patched release. A waiver is a record
with a reason and an end date, kept in the repository where review sees it.

1. Give `createSecurityDepsCheck()` a registry:

   ```ts
   import { spawn } from "node:child_process"
   import { defineRepoContract } from "repo-contract"
   import { createSecurityDepsCheck } from "repo-contract/presets"

   export default defineRepoContract({
     spawn,
     env: process.env,
     checks: {
       securityDeps: createSecurityDepsCheck({
         registry: ".repo-contract/exceptions/security-deps.json",
       }),
     },
   })
   ```

2. Run `npm run contract`. The check fails and writes a blank record for each advisory, with an id such as
   `security-deps:tar@<6.2.1#GHSA-...`.
3. Fill in the record and give it an end date:

   ```sh
   npx repo-contract except 'security-deps:tar@<6.2.1#GHSA-...' --set justification='Reached only through tooling.' --set expires=2027-06-01
   ```

   The command lists any field left blank. Set each one the same way.

4. Run the contract again. For a `low`, `moderate` or `high` advisory it passes, and the record stops counting on its
   `expires` date. A `critical` advisory fails whatever the record says: upgrade or remove the package.

The result: a waiver with a reason and an end, that `npx repo-contract exceptions` counts.

Next: [Share a standard across repositories](share-a-standard.md)
