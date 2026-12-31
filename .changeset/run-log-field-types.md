---
"repo-contract": patch
---

`parseRunLog` and `createRunRecord` now check the type of every run-record field, not just its range. A log line whose `startedAt` is a list, whose `checks` is missing or not a list, whose check entry is not an object, whose `shard` is not a whole number of at least 1, or whose `base`, `change` or `widenings` has the wrong type, is now listed in `errors` with a message that names the field. Before, some of these were kept as records and others gave a bare JavaScript error message. Only a record's own fields are read.
