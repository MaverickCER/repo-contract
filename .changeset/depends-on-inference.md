---
"repo-contract": minor
---

`dependsOn` now compiles beside a policy that reads its context.

- **Before:** a config failed to compile when it had `dependsOn` and a policy written `({ result }) => ...`. Every id could be right, and the error was still "Type 'string' is not assignable to type 'never'".
- **Now:** the checks are inferred first. A `dependsOn` id that names no check still fails to compile.
- **A check that depends on itself** is refused when `runRepoContract` validates the config, before anything runs. It no longer fails to compile.
- **`ValidatedCheckSchema`** is now keyed by any string: each check is a `CheckDefinition` whose `dependsOn` names an id of the same config.
