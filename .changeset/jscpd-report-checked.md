---
"repo-contract": patch
---

The duplication check now checks each block of jscpd's report and the totals it prints. A block without line counts or file names, or a total without line or file counts, fails the check as invalid report data instead of printing `undefined`.
