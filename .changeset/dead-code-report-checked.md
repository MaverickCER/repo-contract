---
"repo-contract": patch
---

The dead-code check now reads knip's JSON report field by field. An issue without a file, a category that is not a list, or an entry without a name fails the check with "Knip produced invalid JSON report data." instead of throwing or printing `undefined`.
