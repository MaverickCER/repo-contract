---
"repo-contract": patch
---

The `securityDeps` preset passes `--offline=false` to `npm audit`. With npm's `offline` setting on, npm answers with an
empty report that looks complete, so the check passed without asking anyone.
