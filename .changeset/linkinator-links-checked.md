---
"repo-contract": patch
---

`createBrokenLinksCheck()` now checks each link in linkinator's report against linkinator's own link type: a text `url`, a `state` of `OK`, `BROKEN` or `SKIPPED`, and, when present, a numeric `status` and a text `parent`. Any other link fails the check with "linkinator produced invalid JSON report data." Before, a `null` link stopped the policy with a JavaScript error, and a link with a state linkinator never reports was not judged.
