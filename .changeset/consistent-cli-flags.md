---
"repo-contract": minor
---

`init` takes `-C <dir>` and `-V`, and `security-network` and `suppression-governance` take `-C <dir>` beside `--cwd`, accept `--json`, and take `--dry-run` to scan without writing the registry, so every subcommand reads the same flags.
