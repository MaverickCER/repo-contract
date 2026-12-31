---
"repo-contract": patch
---

`repo-contract mutation run` names a broken Stryker install for what it is. A `@stryker-mutator/core` whose `package.json` is not JSON used to be reported as not installed, and one whose `package.json` cannot be read as naming no binary. Each now has its own message, with the reinstall command.
