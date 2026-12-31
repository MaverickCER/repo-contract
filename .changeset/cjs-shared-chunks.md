---
"repo-contract": patch
---

The CommonJS build now shares code between entry points, as the ESM build already did. An app that loads two entries with `require()` gets one copy of the code they share, not two.
