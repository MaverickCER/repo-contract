---
"repo-contract": minor
---

Security fixes. One of them changes the `createSecurityDepsCheck()` record format, so existing records need one step.

- **A `createSecurityDepsCheck()` record now covers one advisory.** Its id is `security-deps:<package>@<range>#<advisory>`. It also holds `advisory` and `detected`, the date it was first written as `YYYY-MM-DD`. Before, one record could accept every advisory npm grouped under a package.
- **Migration:** a record without `advisory` fails with a message saying what to do. Delete it, run the check, and fill in the blank record it writes.
- **A record past `expires` accepts nothing.**
- **A preset trusts a report only from a finished run.** It fails when its tool exits in a way a finished run cannot, or when the report on disk is from an earlier run.
- **`mutation run` deletes only what a run made.** It refuses `.git`, tracked paths, nested repositories, and files or folders it did not create.
- **The file cache store stays inside its folder.** It no longer reads, writes, lists or removes files through a link that leads out of the cache.
- **`init` no longer reads or writes through a link.**
