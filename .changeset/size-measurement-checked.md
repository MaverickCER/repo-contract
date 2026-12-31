---
"repo-contract": patch
---

`createSizeCheck()` now checks each entry the measuring step prints. Before, an entry with no `gzipBytes`, or with one that was not a number, met its budget, and an entry that was not an object stopped the policy with a JavaScript error. Now the check fails and names the field, such as "The size measurement printed entries[0].gzipBytes as undefined, not a byte count or null. Run it again." A `null` byte count still means the file is missing.
