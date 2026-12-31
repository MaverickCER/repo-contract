# MegaLinter

**In its words.** "MegaLinter is an **open-source** tool for **CI/CD workflows** that analyzes the **consistency of
your code**, **IaC**, **configuration**, and **scripts** in your repository", and it lists SARIF among its reporters.
(oxsecurity/megalinter `README.md` at 59e3ab393e7f, read 2026-12-23.)

**Where repo-contract differs.** MegaLinter brings its linters, by default in a Docker image. repo-contract runs the
tools in your devDependencies and adds what judges them: policies with reasons, a check that reads another check's
evidence, and exceptions that expire. Both write SARIF for code scanning.

**Use MegaLinter instead when** you want one image that lints many languages with no per-tool setup.

## Move a repository over

Run MegaLinter as one check and keep its reports:

```ts
// repo-contract.config.mts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createCommandCheck } from "repo-contract/presets"

export default defineRepoContract({
  spawn,
  env: process.env,
  checks: {
    MegaLinter: createCommandCheck({ id: "megalinter", run: ["npx", "mega-linter-runner"] }),
  },
})
```

Then move the linters your repository relies on most into their own presets, so each gets its own reason.

Next: [Danger JS](danger.md)
