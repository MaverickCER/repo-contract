---
"repo-contract": minor
---

`repo-contract mutation run --shard <i>/<n>` takes `--shard-timings <report>`, and the mutation preset takes `shardTimings`. Shards are then cut by the time each file's mutants took in that report, not by file size. Use the merged report of the last full run, so the shards finish together. A file the report does not hold weighs its size at the measured files' time per byte. Every shard must name the same report.
