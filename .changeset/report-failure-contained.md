---
"repo-contract": patch
---

A report that cannot be rendered no longer hides the run.

- **`repo-contract run` and the runner `init` writes name it and go on.** Before, a report that threw, such as a SARIF log over 25,000 results or an unknown `--format`, stopped the runner before it printed any check. Now each prints `Could not write the <format> report: <reason>` on stderr, writes nothing for that report, still prints every check and writes the `--summary`, and exits 1.
- **`repo-contract doctor --setup` tells you when your runner is an older one.** A runner a released `init` wrote gets a `runner-outdated` warning with the command that replaces it, `rm scripts/contract.mjs && npx repo-contract init`, since `init` never overwrites a file. A runner you changed by hand gets a `runner-edited` note and is left alone.
