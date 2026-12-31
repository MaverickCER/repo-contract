<!-- Reader: a developer with one task to finish. Goal: finish it. Framework: Diátaxis how-to, numbered steps, a working result at the end, then a Next: link. -->

# Share a standard across repositories

A standard is an npm package that exports a config. Each repository installs it, so a changed rule arrives as an
update instead of a copy.

1. In a new package, export a function that returns your checks. Start from a tier and add your own:

   ```ts
   import type { CheckDefinitionConfig } from "repo-contract"
   import { createStrictTier } from "repo-contract/tiers"

   export function acmeStandard() {
     const tier = createStrictTier({ Commits: false })
     const license: CheckDefinitionConfig = {
       run: ["node", "-e", "process.exit(require('./package.json').license === 'MIT' ? 0 : 1)"],
       policy: ({ result }) =>
         result.exitCode === 0
           ? { outcome: "pass", rationale: "package.json names the MIT license." }
           : { outcome: "fail", rationale: "package.json must name the MIT license." },
     }
     return { ...tier, checks: { ...tier.checks, license } }
   }
   ```

2. Publish it, such as `@acme/contract`.
3. In each repository, install it and spread it:

   <!-- compile: skip, @acme/contract is the package from step 1 -->

   ```ts
   import { spawn } from "node:child_process"
   import { defineRepoContract } from "repo-contract"
   import { acmeStandard } from "@acme/contract"

   export default defineRepoContract({ spawn, env: process.env, ...acmeStandard() })
   ```

4. Run `npx repo-contract explain` in a repository to see what it runs and anything it loosened.

The result: one package holds the rules, and each repository's update pull request shows what changed.
[`internal-package-contract`](https://github.com/MaverickCER/internal-package-contract) is a standard built this way.

Next: [Run less on a pull request](run-less-on-a-pull-request.md)
