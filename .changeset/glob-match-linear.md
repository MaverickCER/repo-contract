---
"repo-contract": patch
---

Glob matching is now linear in the path's length for each part of the pattern, where it was quadratic. It runs wherever a check compares paths to globs: affected scope (`affected.links[].when` and the changed paths), workspace globs, `distNoUrls` allow entries and exception-policy rules. Matching 1,000 long paths against 5 patterns went from 56–88 s to 1.6–1.8 s on a loaded machine. Every pattern matches exactly what it matched before.
