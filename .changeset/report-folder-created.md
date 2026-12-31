---
"repo-contract": minor
---

Fix `createSecuritySecretsCheck()` failing on a fresh clone and passing on the second run. secretlint writes its report into `reports/` without creating the folder. The check now has the folder created first, whichever runner starts it. `createMarkdownlintCheck()` had the same problem and the same fix.

Your own checks can use this too. A check takes `prepare`, a function that runs right before its command starts, and `createReportFolderStep("reports/my-tool.json")` from `repo-contract/helpers` makes one that creates the report's folder. The engine itself still writes nothing to disk.
