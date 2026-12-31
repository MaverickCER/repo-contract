---
"repo-contract": patch
---

A tier's `Coverage: { thresholds }` override that is not an object, such as `5` or `null`, now fails with the coverage preset's own `RangeError`. The tier no longer swaps it for its default floors.
