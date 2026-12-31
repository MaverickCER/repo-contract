---
"repo-contract": patch
---

`writeExceptionRegistry`, `serializeExceptionRegistry` and the `update` callback of `updateExceptionRegistry` now accept records typed with an `interface`. Before, they required `Record<string, unknown>`, which an interface does not satisfy, so you had to declare your record with `type` instead. They now take the new `ExceptionRegistryRecord` type: any object with a string `id`. Object literals with extra keys are still accepted.
