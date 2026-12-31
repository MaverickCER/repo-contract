---
"repo-contract": minor
---

A result can now say what to do next.

- **`PolicyResult.fix`** holds a `command`, a `docs` link, or both, each on one line. `runRepoContract()` refuses any other shape with `PolicyThrewError`. The verdict schema keeps version 2: the field is optional, so a verdict without it reads as before.
- **The Markdown summary** prints a failing check's fix after its rationale, and a warning's command at the end of its row. Only an `https:` link becomes a link; anything else shows as written.
- **The runner `repo-contract init` writes** prints `Fix:` and `Docs:` lines after a failing or warning check.
- **Three presets fill it in.** `createLintCheck()` gives `npx eslint <path> --fix` when ESLint can fix a problem. `createSbomCheck({ fix })` gives your command, and now refuses a blank or multi-line one. `createSecurityDepsCheck()` gives `npx repo-contract except <id>` for the first record a person can fill in.
