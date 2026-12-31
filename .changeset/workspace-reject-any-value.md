---
"repo-contract": patch
---

`runWorkspaceContracts` records a workspace as failed when its `run` rejects with a value that is not an `Error`, such as a string or `null`. It used to crash on `null` and record `undefined` for a string. The registry writers report such values the same way.
