---
"repo-contract": patch
---

`verifyEvidenceManifest` reports a check entry that is not an object as a problem, as its documentation promises. It used to throw on a `null` entry.
