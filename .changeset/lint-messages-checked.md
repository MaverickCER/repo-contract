---
"repo-contract": patch
---

The lint and stylelint checks now check every message in the tool's JSON output against ESLint's `LintMessage` and stylelint's `Warning` types. A message without a line, rule, text or known severity, or a file entry without a path, fails the check instead of printing `undefined`. A stylelint warning with a severity other than `error` or `warning` used to be dropped; it now fails the check.
