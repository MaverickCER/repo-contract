---
"repo-contract": patch
---

The test check now checks Vitest's JSON report against Vitest's `JsonTestResults` type before reading it. A suite or assertion that is `null` used to throw out of the policy. It now fails as invalid report data, as does a missing or non-numeric counter, which used to print `undefined` in the verdict.
