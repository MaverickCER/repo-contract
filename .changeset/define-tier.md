---
"repo-contract": minor
---

Add `defineTier` to `repo-contract/tiers`: an organization standard extends a tier with its own overrides and added checks, a repository's overrides merge over the standard's key by key, and `explain` names the standard and says which layer set each check. The Guide gains a "Five levels of control" section, from a tier down to the bare runner, whose examples a test compiles.
