---
"repo-contract": minor
---

`lockfile` now fails on an installed package with no `resolved` URL, because npm fetches such a package from whichever registry its config names, so its host cannot be checked. Set `allowUnresolved: true` if you lock with `omit-lockfile-registry-resolved` and control the registry config wherever `npm install` runs. Workspace folders, links and bundled packages are still skipped.
