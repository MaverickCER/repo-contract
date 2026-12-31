---
"repo-contract": minor
---

Add `repo-contract run`. `run --tier basic` (or `app`, `library`, `strict`) runs that tier in the current
directory with no config file, prints the same lines as the runner `init` writes, and ends with the `init`
command that keeps it. It takes the runner's `--format`, `--output`, `--summary` and `--json`, and `-C`.
In a project with `repo-contract.config.mts`, `run` without `--tier` runs the project's own `contract`
script through its package manager.
