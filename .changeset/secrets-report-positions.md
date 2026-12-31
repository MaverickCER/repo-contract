---
"repo-contract": patch
---

`createSecuritySecretsCheck()` now shows where each potential secret is. secretlint 13 places a finding with `loc.start`, which the check did not read, so every finding was listed as `file:undefined:undefined`. It now prints `file:line:column`, with the column counted from 1, and the file alone when a finding names no position. The check also fails closed on a report entry it cannot read, naming the entry, such as "Secretlint produced invalid JSON report data: results[0].messages is not a list." Before, such an entry was skipped, so a scan could pass, and a `null` message stopped the policy with a JavaScript error.
