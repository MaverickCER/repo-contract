---
"repo-contract": patch
---

`repo-contract mutation run` now starts the project's own Stryker: it resolves `@stryker-mutator/core` from the project root and runs its `stryker` binary with the same Node, with no shell. Called without `npx` or an npm script, it used to stop with `spawn stryker ENOENT` and a wrong install hint even when Stryker was installed. When Stryker is not installed, the error names the folder and the install command.
