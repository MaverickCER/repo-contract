# Trunk

**In its words.** The trunk-io/plugins repository holds "Trunk's integrations for linters, formatters, security tools,
githooks, and default configs", enabled with `trunk check enable {linter}`. (trunk-io/plugins `README.md` at
f30666716325, read 2026-12-23.)

**Where repo-contract differs.** Trunk manages and runs many linters for you. repo-contract runs the tools you install
and judges each result with a policy you write, so a rule such as "warn until a date, then fail" lives in typed code
next to the check ([Ratchet by date](../recipes/ratchet-by-date.md)).

**Use Trunk instead when** you want linters installed, versioned and run for you.

## Move a repository over

Keep `trunk check` and wrap it as one check, so its exit code becomes evidence and a policy you can extend:

```ts
// repo-contract.config.mts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createCommandCheck } from "repo-contract/presets"

export default defineRepoContract({
  spawn,
  env: process.env,
  checks: { Trunk: createCommandCheck({ id: "trunk", run: ["trunk", "check"] }) },
})
```

Next: [MegaLinter](megalinter.md)
