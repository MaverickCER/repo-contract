---
"repo-contract": patch
---

The dist URL check and the ADR governance check now check every item of the lists in their scan reports. A finding without a file, line or URL, or a file list that holds something other than text, fails the check as invalid report data instead of printing `undefined`.
