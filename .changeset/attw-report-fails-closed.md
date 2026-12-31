---
"repo-contract": patch
---

The arethetypeswrong check now fails on a report it cannot read. A `problems` value that is not a record of lists, or a problem without a `kind`, used to count as no problems or be skipped, so the check could pass on a broken report. It now fails as invalid report data. The shape follows attw's `Problem` type.
