---
"repo-contract": minor
---

A check that judged nothing now shows as `SKIP` instead of `PASS`. That covers a tier check set to `false`, a library-only check on a `private` package, and `createNpmScriptCheck()` when package.json has no such script. Its rationale still says why. The console, `repo-contract run`, the per-check logs and the Markdown summary say it, and so do the other reports: `skipped` in JUnit and CTRF, `notApplicable` in SARIF, `skip` in a trace. The test-result attestation no longer lists such a check among the passed ones.

A policy says so with `skipped: true` beside `outcome: "pass"`. The outcome stays `"pass"`, so no run that passed starts to fail. A runner that `init` wrote earlier prints its own labels. If you never edited it, `npx repo-contract doctor --setup` gives the command that replaces it. Otherwise replace `result.outcome.toUpperCase()` in it with `result.skipped ? "SKIP" : result.outcome.toUpperCase()`.

Behavior change: a check that is turned off or does not apply reads `[SKIP]` in the console and counts as skipped, not passed, in every report.
