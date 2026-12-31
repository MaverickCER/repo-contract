# Capabilities, network surface and dependencies

What the published package may and may not reach on the machine, and how that is checked. The shipped surface holds
no process-spawning code, no environment access and no network access. The reasons are in
[ADR 4](decisions/0004-no-package-owned-ambient-capabilities.md). The threat model for users is in
[SECURITY.md](../SECURITY.md).

- [Consumer-supplied capabilities](#consumer-supplied-capabilities)
- [Windows](#windows)
- [The library bundles and the entry point](#the-library-bundles-and-the-entry-point)
- [No network surface](#no-network-surface)
- [Dependencies](#dependencies)
- [The glob matcher](#the-glob-matcher)

## Consumer-supplied capabilities

- `RepoContractConfig` has two required fields and two optional fields:
  - `spawn: Spawner` is required. It has the signature of `node:child_process`'s `spawn(command, args, options)`.
    `node:child_process.spawn` and `cross-spawn`'s `spawn` are both valid. A compile-time assignment check covers
    that. There is no default, because the only default that needs no opt-in is an internal import of
    `node:child_process`.
  - `env: NodeJS.ProcessEnv` is required. It has the type of `process.env`, so `env: process.env` needs no cast. An
    empty-object default would silently remove `PATH`, and most check commands would fail with no warning.
  - `shell?: boolean` is optional. It is the default for checks that set no `check.shell`. It defaults to `false`.
    Precedence is `check.shell ?? config.shell ?? false`.
  - `killProcessTree?: SyncSpawner` is optional. `SyncSpawner` has the signature of `spawnSync(command, args, options)`,
    so `node:child_process.spawnSync` and `cross-spawn`'s `sync` are both valid. Only `process-tree.ts`'s `killTree`
    uses it, only on Windows. `killTree` decides what is run (`taskkill` with OS-derived arguments). The consumer
    supplies only the synchronous execution.
- `killProcessTree` is optional because a safe fallback needs no import. Without it, a Windows timeout, abort or host
  signal ends only the check's own tracked process handle. POSIX needs no capability, because
  `process.kill(-pid, signal)` reaches the process group.
- A `killProcessTree` that takes `(pid, signal)` and owns the kill is not accepted. That moves Windows knowledge to
  every consumer.
- The package treats `spawn`, `env` and `killProcessTree` as trusted. It does not inspect, wrap, sanitize or change
  them. It calls `spawn` and `killProcessTree` with a resolved command, argv and options. It merges `env` with each
  check's own `env` and `inheritEnv` settings.
- `buildEnv` receives the ambient environment by reference. A consumer's change to `process.env` between checks is seen
  by later checks.
- An internal `ExecutionCapability` type, `{ spawn, env, shell }` with `shell` already resolved, is passed through
  `runChecks` and `spawnCheck`. It is not public.
- The package promises nothing about the security of an injected function. It promises that it does not reach for
  system capabilities itself. A consumer can pass a spawner that runs in a container, a sandbox or a logging proxy and
  gets exactly those limits.
- The `spawn` and `shell` options give these modes:

| Spawner primitive | `shell` | Mode                                                          |
| ----------------- | ------- | ------------------------------------------------------------- |
| Native `spawn`    | `false` | Argv only, no shell interpretation.                           |
| `cross-spawn`     | `false` | Windows `.cmd` shim resolution, `cmd.exe` quoting, argv only. |
| Either            | `true`  | Shell metacharacters are interpreted.                         |

- `cross-spawn` does not mean shell execution. The README says so, because the confusion is the one to prevent in a
  package that enforces engineering standards.
- A consumer with a spawner for POSIX only, who passes `spawn: child_process.spawn`, sees a `spawn_error` evidence
  entry when a `.cmd` shim fails on Windows. It does not hang.
- No `repo-contract/spawners/*` reference exports are shipped. A short example in the README and the compatibility
  tests cover both spawners.

## Windows

- On macOS and Linux, Node's `child_process.spawn` is enough.
- Windows resolves `.cmd` and shebang shims only in shell mode or through a library such as `cross-spawn`. A command
  like `npm run mutation` fails on Windows without help.
- A consumer targeting Windows passes cross-spawn's `spawn` and, for full process-tree cleanup, its `spawnSync`
  (`sync` in cross-spawn 7) or `child_process.spawnSync` as `killProcessTree`. `shell: true` is the other route and brings the
  shell's injection surface back.
- The package does not hand-write Windows command resolution or argument escaping. That is a class of subtle,
  security-adjacent bugs. A vetted library is the owner of it. `cross-spawn` is used inside npm's own CLI.
- `repo-contract.config.ts` supplies `killProcessTree`, because its own checks run on Windows CI and spawn
  subprocesses.
- The package validates the capability's shape. It does not promise that a given spawner supports every operating
  system.
- `cross-spawn` is a `devDependency`, used by `scripts/npm-pack.mjs` and the spawner-compatibility tests.

## The library bundles and the entry point

- The library entry points are `repo-contract`, `repo-contract/presets`, `repo-contract/helpers`,
  `repo-contract/affected`, `repo-contract/metrics`, `repo-contract/tiers` and `repo-contract/config/*`. None of them
  may import `node:child_process`, `cross-spawn` or any process-spawning module, or read `process.env`. Some of them
  read files by design (`helpers`, `presets`). The rule does not cover `fs`.
- The `bin` entry point, `bin/repo-contract.mjs`, is a program that supplies capabilities to the library. It is the
  one shipped file that may import `node:child_process` and read `process.env`. The check exempts entry points named
  in the manifest, not arbitrary files, so this code lives in that file.
- What the entry point starts:
  - `affected` and `doctor`: `git`, with the caller's directory authoritative (the `GIT_DIR` family is removed, as
    `scripts/git-env.ts` does), working-tree reads and the project's own TypeScript. Everything that decides or
    prints receives these as parameters (`bin/affected-cli.mjs`, the engine in `dist/affected.js`).
  - `quick-start`: packs the package, then runs the README's marked commands with npm and a shell. The record
    `preset-command:repo-contract` in `.repo-contract/exceptions/preset-commands.json` holds that review.
  - `npm-script <script>`: starts `npm --loglevel=silent run <script>` in the package directory.
    - On POSIX it passes arguments without a shell and leads its own process group. The time limit then stops npm and
      everything npm started. Windows needs a shell to start `npm.cmd`.
    - The child gets the environment without `npm_package_*`, `npm_lifecycle_*`, `npm_config_local_prefix`,
      `npm_command` and `INIT_CWD`. A nested npm then does not read the outer package's settings. The command reads
      no variable for itself.
  - `mutation run`: starts `stryker run <config> --force --reporters json,clear-text`, with `--mutate` when the run
    is restricted. It re-runs each timed-out mutant alone with `--concurrency 1 --mutate <file>:<lines>`. With the
    cache on, it also runs `git ls-files -co --exclude-standard -z` to key the cache on every tracked file.
  - `explain`: loads the consumer's config with the consumer's tsx. That runs the config's top-level code, as the
    generated runner does, and starts no check.
  - `init`: reads the local `package.json` and writes local files. With `--install` it runs the package manager that
    the lockfile names.
  - `except`, `exceptions`, `metrics`, `merge-mutation`, `cache`: read and write files only.
- Shard, cache and report settings reach the subcommand as flags from the preset's `shard`, `cache` and `report`
  options. They are not environment variables. A caller that keeps such a setting in a variable maps it onto the
  option in its own config, as internal-package-contract does with `IPC_MUTATION_SHARD`.
- The `AmbientCapabilities` check inspects a real `npm pack` tarball. It forbids `child_process` and `cross-spawn`
  imports and `process.env` references everywhere except the `bin` entry point. It also fails if `cross-spawn` is in
  the packed `package.json` `dependencies`. It runs inside `npm run contract`, so `prepublishOnly` and `prepush` run
  it, and `precommit` names it.
- A scanner that reads the tarball finds shell and environment access in that one file. The library bundles stay free
  of both.

## No network surface

The shipped source, `src/**/*.ts`, opens no socket, makes no request and sends no telemetry.

- Scope is `src/**/*.ts`, which is all that `package.json`'s `files` builds into `dist/`. It includes `src/presets/*.ts`,
  because a preset is code that ships and that a consumer's config invokes. `checks/`, `scripts/`, `test/` and the
  scanner's own directory are not shipped and are out of scope.
- The threat model, with its reasons, is in `scripts/security-network/network-surface.mjs`:
  - Node core network modules: `http`, `https`, `http2`, `net`, `tls`, `dgram`, `dns`, `dns/promises`, bare and
    `node:`-prefixed.
  - Well-known third-party network packages: `undici`, `ws`, `axios`, `node-fetch`, `got`, `superagent`, `request`,
    `cross-fetch`, `isomorphic-fetch`. None is a dependency. The list is defence in depth against a change that adds
    one and imports it together.
  - `createRequire`, from `node:module` or `module`. It would let ESM code build a `require()` and load a network
    module through a computed string. `src/` uses neither `require` nor `createRequire`.
  - The globals `fetch`, `WebSocket` and `EventSource`. They are import-free network capability in the supported Node
    runtime. `EventSource` is a Node global, behind `--experimental-eventsource` from Node 22.3 and on by default in
    newer lines, backed by undici. The browser-only globals `XMLHttpRequest` and `navigator.sendBeacon` are not
    listed, because the package has no browser target.
- Two layers cover the same invariant, so weakening one does not remove the property:
  1. ESLint, in `eslint.config.js`, scoped to `src/**/*.ts`: `no-restricted-imports` (module specifiers and the
     `createRequire` named import) and `no-restricted-globals` (`fetch`, `WebSocket`). It is feedback while typing.
  2. The `security-network` check (`scripts/security-network/scan.ts`, wired in `repo-contract.config.ts`). It scans
     the syntax tree with TypeScript's own compiler API, as `scripts/suppression-governance/discover-suppressions.ts`
     does, and covers every category above. It never runs ESLint and never loads `eslint.config.js`. A removed or
     weakened ESLint rule, or a suppressed violation, still fails there. It runs inside `npm run contract`.
- `network-surface.mjs` holds the module, global and named-import ban lists. `eslint.config.js` shares them. The scan
  does not read `run:` properties.
- A suppression of `no-restricted-imports` or `no-restricted-globals` gets no special entry in
  `scripts/suppression-governance/policy-config.ts`. Neither rule name is used elsewhere, so the `eslint` domain
  default applies: `exception` mode with its fields filled in. That is not an unconditional ban. A future reviewed
  preset that needs network may exist, but it cannot be added silently. The scan fails without the lint layer.
- The default posture is forbidden. `securityNetworkPolicy` in `scripts/security-network/policy-config.ts` sets the
  group default to `forbidden`. A finding in `src/**` fails the check.
- A reviewed waiver for a finding is a record in `.repo-contract/exceptions/security-network.json`. See
  [exceptions.md](exceptions.md#registries-in-this-repository).
- Preset commands are reviewed by the `preset-commands` check. See [exceptions.md](exceptions.md#preset-command-review).
- Out of scope, by design:
  - A dependency's own network behaviour. The package has no runtime or peer dependency that does network work. A new
    runtime dependency is a visible `package.json` change that `security-deps` and `license` review for other
    properties. Auditing transitive network behaviour is a different, larger problem.
  - A consumer's own config that starts a network-capable command. That is the tool's purpose: it runs what the
    repository's configuration says.
  - The `createBrokenLinksCheck()` preset runs `linkinator`, which makes HTTP requests. The consumer chose it, and that is its
    purpose. The property covers hidden, undeclared network capability in this package's own code.
- The check cannot verify that the binary a command name resolves to on a machine is trustworthy. The package bundles
  none of `attw`, `eslint`, `jscpd` and similar tools. A consumer installs and trusts each one.

## Dependencies

- The package has no runtime dependency and no required peer dependency. `typescript` (`>=5.8.0`) is an optional peer
  dependency, used only by `repo-contract/affected` and its command. The `affected` analysis takes the compiler API as a
  parameter.
- A dependency must be a reviewed, visible `package.json` change. A shipped dependency with a supply-chain alert is
  not waived. The `security-socket` check forbids exactly this class.
- The `StandardSchemaV1` interface is vendored (see [execution.md](execution.md#output-validation-with-standard-schema)),
  not depended on, to keep the dependency count at zero for that feature even though a types-only package carries no
  runtime risk.
- YAML is not an output format. `OutputFormat` is `"json" | "text"`. A check whose tool emits another format converts
  it in its own `run` step or reads it in its policy.
- A default validator library is not bundled. It would force one library on every consumer.

## The glob matcher

- `globMatch` (`src/helpers/glob-match.ts`) is a small pure matcher for exception-policy category keys. It reads no
  environment variable and no file, and imports nothing.
- Supported syntax: `*`, `**`, `?`, `[...]` classes (with `!` or `^` negation), `{a,b}` alternation and `\` escapes.
- Treated literally: extglobs, POSIX classes, dotfile rules and case folding. A reversed range in a class matches
  nothing.
- It builds no `RegExp` from its input. Patterns are tokenized and matched by a position-set simulation, polynomial in
  pattern and value size, so no pattern causes catastrophic backtracking. Brace expansion is capped at 1024
  alternatives. A pattern over 1000 characters is rejected.
- Tests: `test/unit/helpers/glob-match.test.ts` and the differential property test
  `test/property/exception-policy.property.test.ts`.
- Behaviour matches `minimatch` for every pattern shape this repository or its consumers use. Unsupported
  `minimatch` features are a documented narrowing.
- `picomatch`, `micromatch` and `zeebo-glob` are not used. None is promised a clean supply-chain score across every
  category, and each would need a new review on every release. A translation to `RegExp` is not used either, because
  the repository's `secure-coding` lint rules flag ReDoS and non-literal `RegExp` correctly.
