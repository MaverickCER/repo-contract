---
"repo-contract": patch
---

The license check now shows a dependency's license the way licensee does: a legacy list as JSON and any other non-text value as "invalid license metadata", where it used to print `MIT,ISC` or `[object Object]`. An ndjson line that is not an object with a name and version fails the check as invalid evidence instead of throwing.
