---
"repo-contract": patch
---

Fix the first `npm run contract` after `init` in a new project. The runner `init` writes now creates `reports/`
before the run, since secretlint writes its report there without creating the folder. `run --tier` does the same.
With Prettier, `init` also writes a `.prettierignore` that skips `reports/`. The runner it writes is formatted to
match the `.prettierrc.json` it writes, so `format` no longer fails on it.

When `reports/` cannot be created, `createSecuritySecretsCheck()` now says so.
