---
"repo-contract": patch
---

On Bun and Deno, repo-contract claims only its core: CI smoke-tests both entry points, the `./presets`, `./helpers`, `./affected` and `./metrics` exports, and the CLI's `--version` and `--help` under each. Every other CLI command is untested on them. `init` and `createQuickStartCheck()` no longer treat Bun as a package manager, and `init` says so when it finds only `bun.lock`.
