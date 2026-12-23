---
"repo-contract": patch
---

Every public export now explains itself on hover.

- **Each function has an example** that imports from the package and compiles against its published types. A unit test compiles all of them, so an example that drifts from the API fails the build.
- **Each type has a summary**, including `Verdict`, `Pillar`, `CacheOutcome`, `AffectedResult`, `WideningReason` and `FindingSeverity`.
- **Each option says its default**, or that it has none and what happens then. Examples are the mutation preset's `shard` and `timeoutMs`, `killProcessTree` and the cache's `maxAgeMs`.
- **Wording:** the docs say a check or a test "checks" something where they said "proves" or "guaranteed".
