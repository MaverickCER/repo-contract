<!-- Reader: a security reviewer approving the dependency. Goal: decide whether it is safe to adopt. Framework: plain facts, what the package does, what you must do, how to report. -->

# Security policy

**In short:**

- Commands run with **no shell interpretation** unless a check opts in with `shell: true`.
- Process spawning and environment access are capabilities **the consumer supplies** to the
  library. Only the `repo-contract` CLI in `bin/` starts processes and reads `process.env` itself.
- The `init` CLI writes local files: `repo-contract.config.mts`, `scripts/contract.mjs`, a
  `contract` script in `package.json`, and, only where none exists, a minimal config per tool and a
  CI workflow (`--ci`). It overwrites nothing. With `--install` it runs the package manager your
  lockfile names, with no shell, and that package manager downloads from its registry. Otherwise
  neither `init` nor the library engine makes network calls, and nothing collects telemetry. An AST scan of `src/` fails the contract on any
  network import or global. A scan of the packed tarball rejects `child_process` and
  `process.env` outside `bin/`.
- Beyond `init`, eight features write or delete files in the project when you use them:
  `createSecurityDepsCheck({ registry })`, `createSbomCheck({ write: true })`, `repo-contract except`,
  `repo-contract mutation run`, `repo-contract doctor --fix`, `repo-contract merge-mutation --out`,
  `repo-contract cache clear` and `repo-contract cache prune`.
  `mutation run` also patches `@stryker-mutator/vitest-runner` in the project's own `node_modules`, unless
  `patchVitestRunner: false` or `--no-patch-vitest-runner` turns that off.
  [You own persistence](#application-responsibilities) says what each touches.

The rest of this document defines the security boundaries and threat model for
`repo-contract`. It covers the protections the package intentionally provides, the
responsibilities that remain with the application that configures it, and why those boundaries
exist. `specs/decisions/` holds the ADRs behind specific choices referenced below.

## Reporting a vulnerability

Report privately via a
[GitHub security advisory](https://github.com/maverickcer/repo-contract/security/advisories/new).
If that form is unavailable to you, open a public issue that says only "requesting a private
security contact", with no details. A maintainer will follow up. Please do not disclose the
substance of a suspected vulnerability in a public issue before it has been triaged.

## Disclosure

Reports are handled in private until they can be disclosed without helping an attacker. A report is
acknowledged, assessed and prioritised by severity, exploitability and impact. Acknowledgement does not
promise that it is accepted as a vulnerability or that a fix can be provided.

When a fix is available, a security advisory is published on this repository. It names:

- the affected versions and the patched version;
- the severity;
- what a user can do if they cannot upgrade at once;
- whether exploitation is known to have occurred.

It does not publish a working exploit, or details that expose other systems before their owners have
had time to update. If a vulnerability is being exploited, or a fix cannot be released promptly, users
are warned and given mitigations before the fix is complete. Resolved advisories stay public: a record
of vulnerabilities handled openly is part of what this package asks you to trust.

## Threat model

repo-contract runs commands you configured, reads the files they write, and judges them with your
policies. The diagram shows the eight places data crosses into or out of a run. The table lists, for each
one, the STRIDE threat that matters most and what stops it, or says that nothing in repo-contract does. Each row's attack test is written as if the attacker has read the source, and tries the likeliest way through.

```mermaid
flowchart LR
  config["Config and policies<br/>(your code, trusted)"] -->|1, 2| run["repo-contract run"]
  run -->|3: argv, env| tool["Spawned tool"]
  tool -->|4: report files| run
  cache[("Result cache")] <-->|5| run
  secrets["CI secrets"] -->|6: env| run
  run --> out["Evidence and verdict"]
  agent["MCP client<br/>(repo-contract mcp)"] -->|7: tool calls| run
  shared["Other libraries<br/>in the same process"] -->|8: Object.prototype| run
```

| #    | Boundary       | Threat (STRIDE)                                                                                                                                     | What stops it                                                                                                                                                                                                                                                                                                                                                                                                               | Attack test                                            |
| ---- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| 1    | Config         | Elevation: the config is code, so whoever edits it runs commands.                                                                                   | Nothing in repo-contract: treat the config like any build script and protect it with review. A string `run` never reaches a shell unless `shell: true`, and an unquoted shell operator is a config error.                                                                                                                                                                                                                   | `test/integration/attacks/config-injection.test.ts`    |
| 2    | Policy         | Tampering: a policy is your code and runs in the same process.                                                                                      | Not a sandbox. A policy that throws never stops another check's policy; the run then rejects with `PolicyThrewError` (an `AggregateError` when several throw). Rationales, fixes and thrown text are redacted.                                                                                                                                                                                                              | `test/integration/attacks/policy-isolation.test.ts`    |
| 3    | Spawned tool   | Spoofing: a different binary answers to the command name.                                                                                           | The command resolves through the `PATH` you pass in `env`; the library reads no environment of its own. Pass a `PATH` you control, or name `node_modules/.bin` directly.                                                                                                                                                                                                                                                    | `test/integration/attacks/spawned-tool.test.ts`        |
| 3    | Spawned tool   | Denial of service: a tool hangs or forks.                                                                                                           | `timeoutMs` kills the tool and the processes it started: the process group on POSIX, and on Windows the tree, through the `killProcessTree` you pass. `concurrency` defaults from cores and memory.                                                                                                                                                                                                                         | `test/integration/attacks/spawned-tool.test.ts`        |
| 4    | Report files   | Tampering: a report swapped for a link or a FIFO.                                                                                                   | Reports a preset reads are opened without following links and checked as regular files through the same handle. The limits are listed under [Links](#runtime-security-model).                                                                                                                                                                                                                                               | `test/integration/attacks/report-tampering.test.ts`    |
| 5    | Result cache   | Tampering: a poisoned entry replays a pass.                                                                                                         | Off by default. Entries are read without following links and written to an exclusive temporary file, then renamed. A shared remote store needs create-only writes (`If-None-Match`). Anyone who can write the cache can replay a result, so share it only with writers you trust.                                                                                                                                           | `test/integration/attacks/cache-poisoning.test.ts`     |
| 6    | CI secrets     | Information disclosure: a tool prints a token.                                                                                                      | Each check gets only the variables you give it (`inheritEnv: false` gives none it was not named); secret values are hidden in evidence and rationales, with the limits listed under [Application responsibilities](#application-responsibilities). In this repository's release, only the publish job holds the npm OIDC identity.                                                                                          | `test/integration/attacks/secrets.test.ts`             |
| 7    | MCP client     | Elevation: an agent calls `run_contract` or `except`.                                                                                               | Only connect the server to an agent you would let run `npm run contract`. Each tool starts one fixed command, with no shell except npm's on Windows; an argument that could read as an option is refused.                                                                                                                                                                                                                   | `test/integration/attacks/mcp-arguments.test.ts`       |
| 8    | Shared process | Tampering: another library has polluted `Object.prototype`, so a field nobody set reads as `shell: true`, a turned-off check or a wider allow list. | repo-contract copies the config, each check, tier overrides and every preset's options to their own fields before reading them, reads each check's parsed output and each report file a preset opens through copies with no prototype, and looks up its own tables by own keys only, so a check id such as `toString` is refused. A polluted prototype is a compromised process: your policies and tools are not protected. | `test/integration/attacks/prototype-pollution.test.ts` |
| none | Evidence       | Repudiation: a run's result is disputed later.                                                                                                      | Evidence records each command, its exit and timing; `renderTestResultAttestation` writes an in-toto statement you can sign in CI.                                                                                                                                                                                                                                                                                           | none: a record, not a defence                          |

## Runtime security model

repo-contract's core job is spawning processes you configured. That makes command construction
the most security-sensitive part of the package.

- **No shell by default, except where Windows itself requires one to resolve a command at all.**
  - `run` as a `string` is tokenized into an executable and its arguments. `run` as an array is
    used as argv verbatim.
  - On POSIX, neither ever passes through a shell. No untrusted value interpolated into `run` can
    inject a second command, a redirect, or a pipeline there, because no shell is invoked at all.
  - On Windows, resolving a `.cmd`/`.bat` shim unavoidably routes through `cmd.exe`. That is how
    essentially every npm-installed CLI is actually invoked there (e.g.
    `node_modules/.bin/eslint.cmd`). This is a Windows/PATHEXT constraint, not something
    repo-contract can opt out of while still resolving those shims. `cross-spawn` (see
    [Process cleanup](specs/execution.md#process-cleanup))
    exists specifically to handle it correctly. On that path, injection safety comes from
    `cross-spawn`'s own argument escaping for `cmd.exe`'s parsing rules, not from the absence of a
    shell.
  - On every platform, a string `run` with unquoted shell/multi-command operators (`;`, `&`, `|`,
    backticks, `$(`, `<`, `>`, newlines) is rejected outright as a configuration error. These
    characters are not silently passed through as literal arguments. Their presence almost always
    signals a mistaken assumption that shell interpretation is happening.
- **`shell: true` is an explicit, informed opt-in**, not a hidden default. When set, `run` (a
  `string`) is passed to the platform shell as-is. This is a deliberate escape hatch for
  legitimate uses (pipelines, redirects) that argv-only execution cannot express. It also means
  the same injection risks as any other shell invocation apply.
  - **Never build a `shell: true` `run` string by concatenating untrusted input** (content from a
    pull request, an issue body, an HTTP response, etc.) into it.
- **Glob characters are not shell metacharacters here.** `*`, `?`, `~`, `[`, `]`, `{`, `}` are
  deliberately _not_ rejected in string-form `run`. Many CLI tools (eslint, prettier, tsc)
  accept and internally expand glob patterns themselves. Since no shell is ever invoked, these
  characters carry no injection risk wherever they appear in the string.
- **Environment inheritance is deliberate, not automatic-by-accident.** A check inherits
  `process.env` by default (`inheritEnv: true`). Most real commands (npm scripts, locally
  installed CLIs) need `PATH` and similar to resolve at all. Set `inheritEnv: false` to run a check
  with a minimal environment: only what you explicitly pass via `env`, plus
  whatever the OS itself always provides. The package never filters which variables a check
  receives. If a check's environment could contain a secret it shouldn't have access to, control
  that via `inheritEnv`/`env`. What the package does by default is hide secret values from the
  evidence afterwards; see [You own secret hygiene in check output](#application-responsibilities).
- **Process-tree cleanup is a resource-exhaustion mitigation, not a sandbox.**
  - A timeout, an aborted run, or an external signal all terminate the _entire_ process tree a
    check spawned, not only the immediate child. This prevents orphaned processes from
    accumulating.
  - This is best-effort. A process that has already exited, or one repo-contract lacks permission
    to signal, is treated as a no-op, never a crash.
  - On POSIX, cleanup signals the whole process group. A descendant that detaches itself into its
    own group (e.g. via `setsid`) is not reachable this way and can survive cleanup. That is an
    inherent limitation of process-group-based termination, not specific to repo-contract.
  - Termination itself escalates. SIGTERM is sent first. If the tree hasn't exited within a short
    grace period, SIGKILL follows, so a check that traps or ignores SIGTERM cannot hang a run
    indefinitely.
- **stdout/stderr are captured as printed, up to a bound, and then secrets are hidden.**
  - Whatever the command printed becomes `result.stdout`/`stderr`, and (if requested)
    `result.output`. Before anything reads it, each secret of the run becomes `[redacted]`
    there, unless the config sets `redact: false`
    ([Secrets in evidence](GUIDE.md#secrets-in-evidence)). Nothing else in the output is changed.
  - Redaction hides values of eight characters or more, as written and URL-encoded, base64 or
    base64url on their own. A secret encoded with other text or in another encoding, one no check
    was given, or one inside a report file a check writes to disk still shows.
  - Capture per stream is capped (currently 10 MiB). The cap bounds memory and evidence size
    against a misbehaving or malicious command. Content beyond the cap is replaced with a
    truncation marker, not retained.
  - **A secret (an API key, a token) that redaction does not know becomes part of the evidence
    object**, exactly as captured.
  - repo-contract does not persist evidence anywhere itself (see
    [No package-owned persistence](#application-responsibilities) below). If _you_ log, store, or
    transmit evidence, you are responsible for whatever your checks printed.
  - **Worst-case memory is bounded but not small.** The `Evidence` object retains every check's
    captured output for the whole run. Peak retained output is therefore roughly
    `checks × 2 × 10 MiB` (stdout + stderr per check). A 30-check run whose commands all flood
    their output can hold ~600 MiB of strings before truncation caps each stream. Checks that
    legitimately produce large structured output should write it to a file
    (`--output report.json`) and keep stdout small. Every preset in this package that emits bulk
    data already does. `history.json`-style local logging is the consumer's own code; cap it
    yourself.
- **Parsing failures never execute anything.** `output: { format: "json" | "text" }` only ever
  calls `JSON.parse` (or a trimmed passthrough) on captured text. A malformed or even
  maliciously-crafted string cannot cause repo-contract to execute code, only to fail to parse
  (`{ success: false, error }`).
- **No `eval`, no `Function` construction, no dynamic code execution anywhere in the package.**
  CI enforces this: `no-eval`/`no-implied-eval`/`no-new-func` are lint errors, not only
  documentation.
- **No network calls anywhere in the package's shipped surface.** That surface is `src/**` (the
  programmatic API and every published preset) and `bin/**` (the CLI). Two independent layers
  enforce it mechanically:
  - An ESLint rule (`no-restricted-imports`/`no-restricted-globals`) rejects network-capable
    imports and globals at development time.
  - An independent, ESLint-free repository check (`scripts/security-network/scan.ts`) statically
    scans both `src/` and the shipped `bin/`. It also checks every preset's spawned command
    against a reviewed allowlist. A silently weakened lint rule or a suppressed violation
    therefore still fails the build.

  The one reviewed exception is the CLI's `createRequire(...)("typescript")`, which loads the
  project's own compiler for `affected` (`.repo-contract/exceptions/security-network.json`).
  This governs repo-contract's own code. It does not, and cannot, prevent a command _you_
  configure from making network calls. Nor can it stop a preset's spawned external tool (e.g.
  `createBrokenLinksCheck()`'s `linkinator`) from doing so on your explicit behalf. The same holds for the
  README commands `createQuickStartCheck()` runs: an install among them reaches your registry.
  [No network surface](specs/capabilities.md#no-network-surface) has the full threat model, exactly
  what's covered, and what's deliberately excluded.

## Application responsibilities

repo-contract executes what you configure; it does not sandbox, restrict, or review it. In
particular:

- **You own what commands you configure.** repo-contract does not attempt to detect or block a
  dangerous `run` command. If you configure `rm -rf /` with `shell: true`, it will run it.
- **You own persistence.** The engine never writes evidence, reports, or baseline files to disk.
  The opt-in result cache writes only to the path you pass, and run records are appended by the
  caller. These features write or delete files when you use them:
  - `createSecurityDepsCheck({ registry })` adds a blank record to that registry for each new advisory. Every
    tier turns the registry on.
  - `createSbomCheck({ write: true })` rewrites the documents at `output` and `productionOutput`.
  - `repo-contract except <id>` writes the registry that holds the record. It and every check that writes a registry
    hold it with a `<file>.lock` file beside it while they read and write, and remove that file when done.
  - The lock files (`history.json.lock`, `runs.jsonl.lock`, a registry's `<file>.lock`, the logs folder's `.lock`)
    hold the process id and the machine's name. A lock is broken only when this machine wrote it and its process is
    no longer running. Two limits follow. A process id the system has since given to another process reads as
    running, so the writer waits and then stops, naming that process: a false refusal, never a broken lock. Node.js
    has no portable way to read another process's start time, which would tell the two apart. A lock from another
    machine is never broken, so a crash there leaves a lock that must be deleted by hand; the refusal names its path.
  - `repo-contract doctor --fix` appends the cache rule to `.gitignore`, after printing the change.
  - `repo-contract merge-mutation --out <file>` writes the merged report to that file.
  - `repo-contract cache clear` and `cache prune` delete entries in the cache directory
    (`--cache-dir`, default `.repo-contract/cache`).
  - `repo-contract quick-start` packs the tarball and runs the README commands in a new folder under
    the system temp directory. It then tries to delete that folder.
  - `repo-contract mutation run`, which the `createMutationCheck()` preset runs, deletes Stryker's incremental
    file, the previous report and the temp directory. When one of those paths is not strictly
    inside the project once symbolic links resolve, it refuses and deletes nothing. It writes the
    report, and with `--cache read-write` an entry in `.repo-contract/cache`.
  - Before Stryker starts, `mutation run` patches `@stryker-mutator/vitest-runner` for Vitest 5
    (stryker-js#6210). It rewrites the test-name separator in two runner files of the nearest
    install, only when that install's realpath is inside the project. An install outside it is left
    untouched, and the run prints a note naming it. It does so only on Vitest 5 or later, and only when it
    recognises both files. `createMutationCheck({ patchVitestRunner: false })` or `--no-patch-vitest-runner`
    leaves them as installed.
  - `createEvidenceLogHandler` and `createVerdictLogHandler` write each check's evidence, as the run's redaction
    left it, and its verdict to `reports/contract/logs` (or the `directory` you pass). The first hook of a run
    removes the logs of an earlier run. A second run at the same time writes none.
  - `repo-contract mcp`'s `run_contract` writes the run's JSON to a file of its own under
    `node_modules/.cache/repo-contract` and removes it when the call ends.
  - [Files repo-contract keeps on disk](GUIDE.md#files-repo-contract-keeps-on-disk) lists each of these files, what
    happens when two runs write one at the same time, and what a stale or missing copy does.
  - Links: each exception registry, cache entry, `init` file and report a preset reads, and each file the CLI's
    `editorconfig` scan, `npm-script --must-not-change` hash and `doctor` read, is opened without following a link
    at its last path component, then checked and used through that one handle, so a link swapped in after an
    earlier check still fails. A temporary file is created exclusively, and `rename` replaces a link at the target
    rather than following it. For a cache entry, a file `init` creates and the `npm-script` hash, a directory along
    the path swapped for a link is refused too: on Linux each step opens through its parent's descriptor
    (`/proc/self/fd`), and on macOS every open carries `O_NOFOLLOW_ANY`, which refuses a link at any component. On
    macOS a directory `init` creates at that moment can be left, empty, where the link points; no file is written
    there. On other Unix systems only the last component is guarded at the open, and each directory is compared
    with its path afterwards, which misses a swap made and undone in between. For the other files a directory
    along the path is not guarded. Anyone who can swap a directory inside the project can already edit the config
    the run executes. Windows has no no-follow flag, so there the opened file's real path is compared with the
    expected one, which narrows the gap but is not free of races. A report the check's own command reads, such as the
    coverage summary its `node -e` child reads, is read as that tool reads it.

  If you persist evidence (for baseline comparison, audit trails, etc.), you are responsible for
  where it goes and who can read it. That includes whatever secrets a check's captured output
  might contain.

- **You own secret hygiene in check output.** By default a run hides the value of each
  secret-named variable any check was given, and any value you list in `redact.values`. It hides
  them in the evidence, in each policy's rationale and fix, and in an error or string a policy throws
  ([Secrets in evidence](GUIDE.md#secrets-in-evidence)). It hides each value as written and its
  URL-encoded, base64 and base64url forms, its Basic auth form when a username variable is set, and,
  with `redact.hex`, its hex. These stay visible: a secret encoded with other text the run cannot
  predict, or in another encoding, one the run was never given, and one in a report file on disk.
  So does one in a thrown object that is not an error, or in an error more than eight `cause` or
  `errors` levels below the thrown one. So does one written into a `run` string that no variable or
  `redact.values` names, since evidence records the command as written.
  Mind what a configured command might print or write before you persist or transmit it.
- **You own environment scoping.** `inheritEnv`/`env` are the tools. Deciding what a given check
  actually needs is a per-repository judgment call repo-contract does not make for you. One part
  is done by default: a config `init` writes passes `env: withholdStepFiles(process.env)`, so
  checks do not get GitHub Actions' step files (`GITHUB_ENV`, `GITHUB_OUTPUT`, `GITHUB_PATH`,
  `GITHUB_STATE`, `GITHUB_STEP_SUMMARY`) and cannot change later workflow steps through them.
  `stepFiles` passes one through for a check that needs it. Every other variable, secrets
  included, reaches checks unless you scope it.

  Concretely, for this repository's own pipeline:
  - Every check of `npm run contract` runs with `inheritEnv: false` and the explicit allowlist
    in `scripts/contract-env.mjs`. The allowlist covers the shell's furniture, Node's settings,
    CI metadata and the two tokens checks are written to use. A check therefore never sees the
    rest of the environment of the process that started it.
  - The release path is the shared `release-npm-changesets.yml` workflow from
    `@maverickcer/internal-package-contract`, at the version `package.json` pins.
  - Its check job runs `npm run build` with no publishing credential. It requires a passing
    `contract` run on the exact tree being released.
  - Its publish job is the only one holding the npm OIDC token, and it runs no repository code
    (`--ignore-scripts`).
  - `prepublishOnly` is not part of that path.

## Release provenance

Each release is published from GitHub Actions through npm's trusted publishing, so no long-lived npm token
exists. The publish step runs `npm publish --provenance`, which signs a provenance statement through Sigstore
and records it in a public transparency log. The statement links the tarball to this repository and to the
workflow run that built it. To check every installed package that carries a signature or a provenance
statement, run this in your project:

```sh
npm audit signatures
```

npm's docs say to use a current npm for this, which can be newer than the one that ships with Node.js.

This project claims no SLSA Build level. GitHub states a level for its artifact attestations, which this
release does not use, and npm's provenance docs state none. A level will be claimed only after the release
workflow is checked against the SLSA build requirements.

## SBOMs

This repository commits two [CycloneDX](https://cyclonedx.org/) 1.6 Software Bills of Materials.
Every `npm run contract` run regenerates them from `package-lock.json` with this package's own
`createSbomCheck()` preset in write mode. [Keep an SBOM current](GUIDE.md#keep-an-sbom-current) says what each
component carries and what the documents leave out. The two answer different questions:

- [`docs/sbom.production.cdx.json`](https://github.com/MaverickCER/repo-contract/blob/main/docs/sbom.production.cdx.json) is the **runtime inventory**: what installing `repo-contract` brings in. The package declares no runtime dependencies, so the document lists the package alone. This is the one to import into a vulnerability scanner to describe what you would deploy.
- [`docs/sbom.cdx.json`](https://github.com/MaverickCER/repo-contract/blob/main/docs/sbom.cdx.json) is the **build-environment inventory**: every direct and transitive dependency of this repository's own tooling, as resolved in `package-lock.json`. It is for auditing how the package is built and is not what installing the package adds.

Both cover npm only. Both are deterministic given an unchanged lockfile. They therefore stay normal,
diff-gated committed files rather than a special-cased exclusion.

## Risky components

A component is risky here when it runs code beyond being imported: at install time, or inside the
caller's process with the caller's files. The package itself has no runtime dependencies, so none of
these reaches an app that installs `repo-contract`, apart from the optional peers.

| Package       | Kind                          | Why it is risky                                                                                                                           | What limits it                                                                                                                               |
| ------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `typescript`  | optional peer                 | `repo-contract/affected` loads the project's own compiler in process, and it reads the project's files.                                   | Nothing else loads it, and it is the version the project already runs. [ADOPTION.md](ADOPTION.md#security-and-threat-model) lists the range. |
| `@types/node` | optional peer, types only     | The published declaration files refer to Node's types, so the version a project installs decides which Node APIs type-check against them. | It holds declarations only and never runs. The range starts at the oldest Node release the package supports, and the consumer installs it.   |
| `esbuild`     | dev, install script           | Its install script checks that the native binary for the platform is present and fetches it if not.                                       | The lockfile pins the version and its integrity hash. It builds this package and is never shipped.                                           |
| `fsevents`    | dev, optional, install script | A prebuilt native binary that runs inside any process that watches files on macOS. The lockfile flags it as having an install step.       | It installs on macOS only, at the version and hash in the lockfile, and is never shipped.                                                    |

A test (`test/unit/docs/asvs-risky-components.test.ts`) fails when `package-lock.json` gains or loses a
package with an install script and this table has not been updated to match.

## Dependency remediation time frames

A third-party component with a published vulnerability advisory is updated, replaced or removed within these times,
counted from the day the advisory is published. An advisory whose severity is not given is held to the high time frame.

| Severity | Time to remediate                |
| -------- | -------------------------------- |
| Critical | Before the next merge; no waiver |
| High     | 14 days                          |
| Moderate | 30 days                          |
| Low      | 90 days                          |
| Info     | 90 days                          |

A finding with no exception record fails the `security-deps` check at once. A record names the advisory's
`published` day, and the check stops accepting it the day after its time frame ends, so the contract fails until the
component is updated, replaced or removed. An `info` advisory never fails the check: it is listed as a warning and
reviewed within its time frame.

Libraries with no advisory are reviewed at least every 90 days. Patch and minor updates go into the next release; a
major update is taken, or declined with a reason in writing, within 180 days of its release.

These are this project's own targets, not a promise to anyone.

## Supported versions

This project has not reached a `1.0` release.

**Today, before `1.0`:** security fixes are provided on the latest published `0.x` version only.
There is no separate long-term-support branch and no extended security-support policy yet. An
application pinned to an older `0.x` release does not receive backported fixes. Upgrading to the
latest `0.x` is the only supported remediation path. See [VERSIONING.md](VERSIONING.md) for how
the Stable/Experimental/Private tiers carry forward.

**Starting at `1.0`:** once this project ships a `1.0` release, security fixes will be backported
to the latest minor release of the previous major version. The window lasts a minimum of six
months after a new major version ships.

- The window may be extended at the maintainer's discretion, for example to give large downstream
  consumers more migration time.
- Once a minimum end date has been stated for a given major version's backport window, it will
  never be shortened.
- Fixes for the current major version continue to target its latest published minor/patch
  release, exactly as fixes do today for `0.x`.
- The backport commitment only extends that same treatment one major version back, for a bounded
  time.

See [Support window for security fixes](specs/surface.md#support-window-for-security-fixes).

This is a forward commitment about a future release line, not a claim that
backporting has already been exercised.
