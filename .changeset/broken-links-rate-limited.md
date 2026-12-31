---
"repo-contract": minor
---

`createBrokenLinksCheck()` no longer passes a link that answered HTTP 429. A rate limit says nothing about whether the page exists, so such a link is now "not verified (rate-limited)": the check warns, counts these links apart from the verified ones, and never counts them as a pass. A crawl where every link answered 429 now warns where it used to pass.

The new `maxRateLimited` option fails the check once more links answered 429 than it allows, and the `strict` tier sets it to `0`. Setting it also adds linkinator's `--retry-errors --retry-errors-count 3`. These retry both a 429 and a 5xx answer up to three times, with a backoff of 2, 4 and 8 seconds plus jitter. A flaky server error that clears within the retries now passes, where it used to fail.

A policy result can now carry `counts`, named whole numbers the JSON verdict holds verbatim. `createBrokenLinksCheck()` reports `checked`, `verified`, `rateLimited`, `broken`, `onDisk` and `skipped` there, so a tool reads the numbers without parsing the rationale.
