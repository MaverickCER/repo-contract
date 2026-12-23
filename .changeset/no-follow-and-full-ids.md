---
"repo-contract": patch
---

Files are checked and used through one handle, and CodeRabbit record ids use the full hash.

- **No gap between a link check and the read or write.** `loadExceptionRegistry`, `writeExceptionRegistry`, the exception inventory, the file cache store and `init` open each file without following a link, then check and use that same handle. A link swapped in after the earlier check fails with the same "is a symbolic link" message. Temporary files are created exclusively, so nothing already at their path is written through. A FIFO at a registry path fails as "not a regular file" instead of blocking the run.
- **CodeRabbit record ids hold the full 64-hex SHA-256 of the summary.** A record written with the earlier 12-hex id still matches when those 12 digits start the full hash, with the same file and severity, and the next write stores the full id. Any other 12-hex id fails as before.
