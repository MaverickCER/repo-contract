---
"repo-contract": minor
---

Typed use now states what it needs. `@types/node` 22 or later is an optional peer dependency, and the published declarations keep `/// <reference types="node" />`, so a project without it gets only the errors GUIDE.md documents: "Cannot find type definition file for 'node'" and "Cannot find module" for each `node:` module the declarations import. Running the contract needs neither. Fixed: the declarations no longer use Node's global `NodeJS` and `Buffer` types, which added errors past those two; `CheckEvidence.signal` is typed as `ChildProcess["signalCode"]`, the same type as before, and `SyncSpawner` returns `SpawnSyncReturns<Uint8Array | string>`; `spawnSync` and cross-spawn's `sync` still fit, since a `Buffer` is a `Uint8Array`. `env` on the config is typed as a read-only record of names to values instead of Node's `NodeJS.ProcessEnv`; `process.env` and plain objects assign as before.
