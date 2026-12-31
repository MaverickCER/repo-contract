---
"repo-contract": patch
---

The markdownlint check now checks each finding in markdownlint-cli2's JSON report against markdownlint's `LintError` fields. A finding without a file name, line number, rule names or description fails the check as invalid report data instead of throwing or printing `undefined`.
