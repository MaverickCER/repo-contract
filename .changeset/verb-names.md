---
"repo-contract": minor
---

Breaking: exported functions start with a verb, such as `createLintCheck()`, `createStrictTier()` and `createRepoContractLogs()`. The presets that were constants are now functions. Five helpers that took more than three arguments take one options object. `createCache` takes `getNow` (epoch milliseconds) in place of `now`. There are no aliases. Check ids, config keys and the CLI are unchanged. Every old and new name is in [docs/migrations/0.17.0.md](https://github.com/MaverickCER/repo-contract/blob/main/docs/migrations/0.17.0.md#7-exported-names-start-with-a-verb).

Behavior change: importing an old name fails, a preset that was a constant has to be called, and an old option key such as `now` or `exists` is refused by name.
