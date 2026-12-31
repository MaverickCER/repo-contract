---
"repo-contract": minor
---

`renderAnnotations` places each rationale line that starts with `file:line` or `file:line:column` on the diff, with a new `root` option (also on `renderReport`) for absolute paths. In GitHub Actions the generated runner folds each check into a `::group::` and defuses rationale lines that would start a workflow command.
