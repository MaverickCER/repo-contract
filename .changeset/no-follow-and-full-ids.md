---
"repo-contract": minor
---

Files are checked and used through one handle and read where the check ran. CodeRabbit record ids use the full hash.

- **No gap between a link check and the read or write.** `loadExceptionRegistry`, `writeExceptionRegistry`, the exception inventory, the file cache store and `init` open each file without following a link. They check and use that same handle. A link swapped in after the earlier check fails with the same "is a symbolic link" message. Temporary files are created exclusively, so nothing already at their path is written through. A FIFO at a registry path fails as "not a regular file" instead of blocking the run.
- **CodeRabbit record ids hold the full 64-hex SHA-256 of the summary.** A record with the earlier 12-hex id still matches when those digits start the full hash. Its file and severity must match too, and the next write stores the full id. Any other 12-hex id fails as before.
- **A preset reads its tool's files where the check ran.** Evidence now records a check's `cwd` when it sets one. Report-reading presets read their reports under it. Each report is read through the same no-follow handle, so a link or FIFO in its place fails.
- **The same goes for registries and `package.json`.** The `createSecurityDepsCheck()` and `createMutationCheck()` registries resolve against the check's `cwd`, as does the private-package verdict. A check can now run in a monorepo's package folder.
