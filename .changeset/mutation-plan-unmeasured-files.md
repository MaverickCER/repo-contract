---
"repo-contract": patch
---

`planMutationShards(files, { costs })` weighs a file the costs do not hold by its bytes, at the measured files' cost per byte. It used to weigh the mean cost. A large new file now counts as large, so the shards still finish together.
