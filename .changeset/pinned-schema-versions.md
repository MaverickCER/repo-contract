---
"repo-contract": minor
---

Each JSON Schema now has a copy pinned to its document version, `repo-contract/schema/evidence.v1` and `repo-contract/schema/verdict.v2`, with its own `$id`. Tests check that documents written by 0.11.4 and 0.16.0 still validate.
