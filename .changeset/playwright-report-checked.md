---
"repo-contract": patch
---

The e2e check now checks Playwright's JSON report down to each suite, spec, test and result, against Playwright's `JSONReportSuite` type. A suite without a title, a spec whose `ok` is not true or false, or an error message that is not text fails the check as invalid report data.
