---
"repo-contract": minor
---

`createChangesetCheck()`, `createCodeownersCheck()`, `createEditorconfigCheck()`, `createAdrGovernanceCheck()` and `createGithubActionsCheck()` now run `repo-contract <name>` (`repo-contract changeset`, `repo-contract codeowners`, `repo-contract editorconfig`, `repo-contract adr-governance`, `repo-contract github-actions`) instead of a `node -e` script, so the library bundles hold no code that reaches a child process or the environment. The generated `scripts/contract.mjs` reads `GITHUB_ACTIONS` from the config's `env` instead of the process environment.
