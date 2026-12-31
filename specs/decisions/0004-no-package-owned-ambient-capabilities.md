# ADR 4: the package holds no ambient capability, so the consumer supplies process spawning and environment access

## Status

Accepted

## Context

repo-contract runs commands. That needs a process spawner, the environment (`PATH` above all) and, on Windows, help to
resolve `.cmd` shims and end a process tree. Two things pull in different directions.

### A package that owns these capabilities is quick to adopt and opaque to audit

A supply-chain scan flagged an earlier release of this package itself: "Shell access" on `child_process` and
"Environment variable access" on `process.env`, both in the package's own build output. The scanner does not tell
apart "a dependency does this" from "this package does this through a Node builtin". Replacing `cross-spawn` with
`node:child_process.spawn` closes neither alert. The behaviour is legitimate. A flag still starts a manual security
review, a policy exemption or a procurement block in a locked-down organization.

If the package owns the capability, a reviewer must trust its internal handling. If the consumer supplies it, the
consumer can instrument, restrict, mock or audit it, and a scanner reads the consumer's wrapper directly. The package
then promises only that it never reaches for a system capability on its own.

### The same reasoning applies to the network, to dependencies and to claims about runtimes

A claim of "no network calls" and "no telemetry" was true by inspection only. Nothing failed if a change added one.
An unenforced claim is one contradiction from being false. A runtime dependency with its own supply-chain alert (a glob
library that read an environment variable) brought the same scanner problem back. And a runtime support table that said
other runtimes were "likely to work" was an assertion with no test behind it.

### Safety and convenience on the command line

A `run` string must become an executable and arguments without a shell, so a value placed into it cannot start a second
command. Rejecting every character a shell might read would reject `eslint "src/**/*.ts"`, since many tools expand
their own globs. A command is often a wrapper (`npm test` starts `npm`, which starts the runner), so ending only the
direct child leaves the real work running.

## Decision

The rules the code follows are in [capabilities.md](../capabilities.md) and
[execution.md](../execution.md#command-tokenization).

### The consumer supplies the capabilities

`RepoContractConfig` requires `spawn` and `env` and accepts `shell` and `killProcessTree`. The library entry points
import no process-spawning module and read no `process.env`. The `bin` entry point is the one shipped file that does, as
the program that supplies capabilities to the library. The `AmbientCapabilities` check inspects the packed tarball and
fails on anything else.

### No shell unless asked

`run` is argv. A string is tokenized without a shell. Only true shell operators are rejected, and `shell: true` is an
explicit opt-in. Process cleanup ends the whole tree, and it is hand-written: an exited pid and a permission error are
no-ops.

### No network surface, held by two independent layers

`src/**` opens no socket and makes no request. An ESLint rule gives feedback while typing. A separate scan of the syntax
tree, which never runs ESLint, fails even if the lint rule is removed or suppressed.

### No runtime dependencies

The package has no runtime dependency. A glob matcher is written in the repository. The Standard Schema interface is
vendored as one type-only file.

### Runtimes are tested, not asserted

Node `>=22` is the fully supported runtime, and it is tested against the real packed tarball on Linux, macOS and
Windows. On Bun and Deno only the core is supported: CI smoke-tests it from the packed tarball under each
([execution.md](../execution.md#runtimes)). No other runtime is tested or claimed.

## Consequences

- **Good:** a published bundle with no ambient capability passes automated supply-chain audits clean, and a consumer's own
  scanners can read exactly how processes are spawned and what environment they get. The consumer controls the trust
  boundary. A claim of no network and no ambient capability is held by a check, not by inspection.
- **Cost, set-up:** every consumer passes `spawn` and `env`. Three lines in the README cover it.
- **Cost, Windows:** correct `.cmd` handling is a consumer choice (`spawn: crossSpawn`, or `shell: true`). A consumer who
  passes only `child_process.spawn` sees a `spawn_error` for a `.cmd` shim, not a hang. Full process-tree cleanup needs
  `killProcessTree` too. Without it, only the check's own process ends. The package validates the shape of a capability
  and does not promise that a spawner works on every operating system.
- **Cost, scanners:** a scanner that reads the tarball finds shell and environment access in the one `bin` file.
- **Cost, upkeep:** the allowed-module lists and the checks that hold them are maintained by hand. Adding one is a visible
  diff, which is the point.
- **Limits:** the network check does not audit a dependency's transitive network behaviour, and does not stop a consumer's
  config from starting a network-capable command. The `createBrokenLinksCheck()` preset runs `linkinator`, which makes HTTP requests
  because that is its purpose. The check does not decide whether a named binary is trustworthy.
- **Cost, ownership:** the glob matcher, the process-tree cleanup and the tokenizer are code this package maintains and
  tests (the matcher has a differential property test).

## Alternatives considered

- **Keep `cross-spawn` as a runtime dependency and accept the alerts as false positives.** The alerts describe legitimate
  behaviour, and the invariant (no ambient capability in the bundle) would still not hold. To use `cross-spawn`, supply it:

  ```ts
  import { spawn, spawnSync } from "cross-spawn"
  defineRepoContract({
    spawn,
    killProcessTree: spawnSync,
    env: process.env,
    checks,
  })
  ```

- **An optional `spawn` with an internal `node:child_process` default.** It is the alert this decision closes. Pass
  `spawn: child_process.spawn` yourself on macOS and Linux.
- **Default `env` to `{}`.** It would remove `PATH` and fail most real commands with no warning. If you want an empty
  environment, pass `env: {}` and `inheritEnv: false` on purpose.
- **Write Windows `.cmd` and `PATHEXT` resolution inside the package.** It is a class of subtle, security-adjacent bug.
  A vetted library (`cross-spawn` is used inside npm's own CLI) owns it. There is no built-in alternative.
- **Ship `repo-contract/spawners/*` reference wrappers.** More public surface for a three-line example. Copy the example in
  the README.
- **Re-bundle `cross-spawn` or add an internal default spawner later.** It is not offered. If real consumer feedback shows that
  passing `spawn` costs more than it protects, change this ADR then.
- **Require `killProcessTree`.** A safe fallback needs no import (end the tracked process), and POSIX needs none. A required
  option would burden every POSIX-only consumer for a Windows-only concern.
- **A `killProcessTree` shaped `(pid, signal) => void`.** It would push platform knowledge (`taskkill` and its arguments)
  onto every consumer. The package decides what to run and the consumer supplies only the synchronous execution.
- **A `tree-kill`-style dependency for cleanup.** The pattern is small enough to write, test against a real process tree
  and hold to its never-throw rule.
- **Reject every shell-special character, globs included.** It rejects the package's own main example for no security gain,
  since no shell expands them. Use an array `run` to bypass tokenization, or `shell: true` to pass a string to the shell.
- **Only the ESLint layer for the network rule.** A rule can be removed, weakened or suppressed in the same pull request
  that adds the violation. The second layer shares none of that. A custom ESLint rule was not needed, because the built-in
  rules express each restriction.
- **Forbid suppressing the network rules outright.** A reviewed future preset with a real need must stay possible. The
  default `exception` policy already makes adding one impossible to do silently.
- **Another glob package, or a glob-to-`RegExp` translation.** Neither is promised a clean supply-chain score, and the
  repository's own lint rules rightly flag non-literal `RegExp`. Use your own matcher in your own code if you need more
  syntax than `globMatch` offers.
- **A mandatory dependency on `@standard-schema/spec`, or a bundled validator library.** A types-only dependency is
  acceptable, and vendoring costs nothing at run time. A bundled validator would force one library on every consumer.
  Bring your own Zod, Valibot or ArkType schema.
- **Test other runtimes against the packed tarball too.** It costs a CI job for runtimes the toolkit's support matrix
  leaves out. An untested claim decays when `src/execution/` changes, so Node is the one runtime claimed.
