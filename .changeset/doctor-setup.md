---
"repo-contract": minor
---

Add `repo-contract doctor --setup`. It reports what stops `init` or the contract it sets up, each with the
command that fixes it: a Node.js version older than `engines.node`, a missing or broken `package.json`, a
link or a directory where `init` writes, a lockfile only an unsupported package manager reads, lockfiles of two package
managers, a `packageManager` field that disagrees with them, and a missing config, runner, `contract`
script, `tsx` or tier tool. It runs no git and changes nothing. Every `init` failure now ends with a
line that points to it.
