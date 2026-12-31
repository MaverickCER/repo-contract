---
"repo-contract": patch
---

When Stryker exits without writing its report, `repo-contract mutation run` now puts the end of Stryker's output (its last 4,000 characters) in the error message. Before, the message said only "Its output is above, on stderr", which was wrong under a contract runner: the runner keeps a check's stderr in its log, so the verdict gave no reason. Stryker's output is still shown live as it runs. When Stryker printed nothing, the message now says so.
