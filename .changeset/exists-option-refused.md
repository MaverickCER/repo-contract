---
"repo-contract": patch
---

A renamed option or capability key is refused by name, so it can no longer be ignored without a word while the default runs in its place. `listEntryPoints`, `createKnipConfig`, `createTsupConfig` and `createTypedocConfig` throw a `TypeError` for `exists` (now `checkExists`). `createRepoContractLogs` and both log hooks throw one for any `fs` key that is not a file operation, naming the new name for `mkdir`, `readdir` and `rm`. `createCache` throws one for `now` (now `getNow`), and `computeAffectedFromGit` rejects for a `git` capability (now `runGit`). `writeExceptionRegistry` returns `{ ok: false }` for `isSymlink` (now `getIsSymlink`) and writes nothing.
