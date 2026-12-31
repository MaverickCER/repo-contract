---
"repo-contract": patch
---

`createGithubActionsCheck()` now checks each finding and the `skipped` list the workflow scan prints. A finding that is not an object, lacks a field the verdict prints, or has a `uses` that is not text, and a `skipped` that is not a list of names, now fail with "The workflow scan did not print a valid JSON report. Run it again." Before, they stopped the policy with a JavaScript error.
