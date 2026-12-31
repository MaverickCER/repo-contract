---
"repo-contract": minor
---

A file that is there but cannot be read is no longer treated as missing. Only `ENOENT`, or `ENOTDIR` when a folder on the way is a file, counts as missing; any other failure stops with `REPO_CONTRACT_FS_UNREADABLE`.

- **Presets fail and name the file and the system's code** instead of falling back. This covers the license (`.licensee.json`), engines, lockfile, size, coverage, OpenSSF Scorecard, SBOM and dist-URL presets, and every preset that checks a report's age.
- **The affected engine widens to the full project** with the new `WideningReason` `"read-failed"` when its `readFile` rejects, instead of dropping the module from the graph.
- **New:** `FileUnreadableError` (root) and `readTextIfPresent` and `getHasPath` (`repo-contract/helpers`).
- **`mutation run` refuses to delete anything** when git cannot list what it tracks for a reason other than git being missing.
- **Migration:** a `readFile` you pass to the affected engine resolves `undefined` only for a missing file and rejects otherwise. See [docs/migrations/0.17.0.md](https://github.com/MaverickCER/repo-contract/blob/main/docs/migrations/0.17.0.md#9-a-file-that-is-there-but-cannot-be-read-fails).
