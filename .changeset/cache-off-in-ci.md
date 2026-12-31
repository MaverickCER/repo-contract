---
"repo-contract": minor
---

In CI the result cache is now off by default. `resolveCacheMode` returns `off` when `CI` is set, unless `REPO_CONTRACT_CACHE` or `--cache` names a mode. A cache restored in CI can hold an entry planted at the right key, and replaying it would pass a check that never ran. To keep a cached pull-request run, set `REPO_CONTRACT_CACHE=rw`, and only with a cache scoped to trusted branches. Local runs keep the read-write default, and a full run stays cold. See the 0.17.0 migration guide, section 10.
