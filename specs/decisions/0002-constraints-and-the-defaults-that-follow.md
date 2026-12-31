# ADR 2: the defaults follow the constraints that apply to running a repository's own commands, and each default has a setting that changes it

## Status

Accepted

## Context

Each subject below names its source, what the source asks for, and the default that follows. A source with no read date
recorded is marked, and is to be re-read before anyone relies on it. Naming a rule here says what it asks for. It does
not say that the package or an app that uses it meets it.

### Running a command without injecting another

- **Source:** the Node.js `child_process` documentation (nodejs/node `v24.x`, `doc/api/child_process.md`, read
  2026-12-23): "If the `shell` option is enabled, do not pass unsanitized user input to this function. Any input
  containing shell metacharacters may be used to trigger arbitrary command execution." It also says `.bat` and `.cmd`
  files "are not executable on their own without a terminal". The Node.js advisory for CVE-2024-27980 (nodejs.org
  source, `april-2024-security-releases-2.md`, read 2026-12-23): "Node.js will now error with `EINVAL` if a `.bat` or
  `.cmd` file is passed to `child_process.spawn` and `child_process.spawnSync` without the `shell` option set."
- **What it asks for:** a value placed into a command must not be able to start a second command. A shell reads
  metacharacters. Windows resolves `.cmd` shims only in shell mode or through a library.
- **Default that follows:** `run` is split into argv with no shell. A `run` array is argv as written. Only true
  shell operators are rejected, and glob characters pass through, because many tools expand their own arguments.
- **Setting:** `shell: true` on a check, or `shell` on the config. `check.shell ?? config.shell ?? false`.

### What the package may reach on the machine

- **Source:** supply-chain scanning. Socket.dev raised "Shell access" and "Environment variable access" alerts against
  this package's own build output in an earlier release, not against a dependency. The package's own `security-socket`
  check treats an alert on a shipped dependency as never waivable. No read date is recorded for the scan.
- **What it asks for:** a reviewer must be able to see, at the consumer's boundary, what a package can do.
- **Default that follows:** the library imports no process-spawning module, reads no `process.env` and opens no socket.
  `spawn` and `env` are required config fields. `killProcessTree` is optional.
- **Setting:** the consumer supplies `spawn`, `env` and `killProcessTree`. The one shipped file that may spawn and read
  the environment is the `bin` entry point.

### Network and telemetry

- **Source:** this repository's own requirement, held by the `security-network` check. A claim of "no network calls" is
  only worth making if a check fails when it stops being true.
- **What it asks for:** hidden, undeclared network capability must not exist in shipped code.
- **Default that follows:** `src/**` has no network module, no `fetch`, `WebSocket` or `EventSource`, no
  `createRequire`, and no telemetry.
- **Setting:** none for the library. A check the consumer adds, such as `linkinator`, may use the network on the
  consumer's behalf. A reviewed waiver for the package's own source is a record in
  `.repo-contract/exceptions/security-network.json`.

### Secrets and personal data in evidence

- **Source:** OWASP Application Security Verification Standard 5.0.0, read 2026-12-15 at the raw JSON listed in
  [specs/asvs.md](../asvs.md). Our own SECURITY.md threat model names "a tool prints a token".
- **What it asks for:** keep secrets out of logs and results. Keep personal data to what is needed.
- **Default that follows:** a check's child process inherits the environment (`inheritEnv: true`), because most commands
  need `PATH`. Values of variables whose names `getIsSecretEnvName` accepts are replaced with `[redacted]` in commands,
  arguments, output and rationales. A secret shorter than eight characters is left as is. Evidence can hold personal
  data that a tool prints.
- **Setting:** `redact` (`false`, or `{ names, values, hex, emails }`), `inheritEnv` and `env` on a check.
  `redact: { emails: true }` hides email addresses.

### Process lifetime and output capture

- **Source:** Node.js `child_process` documentation: the `"exit"` event can fire before the stdio streams have delivered
  their last data, and `spawn`'s `timeout` and `signal` options reach only the process spawned directly. No read date is
  recorded. The truncation at about 64 KB was reproduced with `secretlint`'s own CLI.
- **What it asks for:** captured output must be complete, and a timeout must end the whole tree.
- **Default that follows:** evidence resolves on `"close"`. A timed-out, aborted or host-terminated check has its whole
  process tree ended. No check has a timeout. Concurrency is `os.availableParallelism()`.
- **Setting:** `timeoutMs` on a check, `concurrency` on the config, an `AbortSignal` on the run, and `killProcessTree`
  for Windows.

### A pass that is true

- **Source:** this ecosystem's own incidents. A stale incremental file reported zero surviving mutants. A gitignored
  source file was never seen by CI. Each turned a green run into a false one. The cost of a wrongly replayed result is a
  regression that ships. The cost of a missed replay is minutes.
- **What it asks for:** a smaller or faster run must not change what a green run means, and an answer that is unsure
  must widen.
- **Default that follows:** affected scope widens on anything unknown. A full run is cold. A release is always full. A
  cache replays only identical inputs. Fail-fast, sharding and build-artifact reuse are off until asked for, in CI too.
  `warn` never fails a run, and a skipped check fails with a message that says it did not run. A rationale must be
  specific.
- **Setting:** `--scope` and `REPO_CONTRACT_SCOPE` (`affected`, `full`, `auto`), `CI_FULL` (widens only),
  `REPO_CONTRACT_CACHE` (`off`, `ro`, `rw`), `failFast` and `REPO_CONTRACT_FAIL_FAST`, `expensive` on a check, `dedupe`
  on the config.

### Waivers that a reviewer can find

- **Source:** this repository's own review standard. A waiver that lives in a comment, a config key or a skipped
  command cannot be listed or expired.
- **What it asks for:** every deliberate loosening is visible in one place, with a reason and a way to end it.
- **Default that follows:** every waiver is a record in `.repo-contract/exceptions/*.json`. A blank `justification` fails.
  A record with no finding fails as stale and is not removed. A critical advisory is never waivable.
- **Setting:** the exception policy config (`ExceptionPolicyConfig`: `forbidden`, `allowed` or `exception` per
  category), the record's `expires` date, and a registry's own accepted `exceptionType` list.

### Versions and supported releases

- **Source:** Semantic Versioning, and this package's [VERSIONING.md](../../VERSIONING.md). Changesets
  ([github.com/changesets/changesets](https://github.com/changesets/changesets), read 2026-12-23) drives the bump. The
  six-month window below follows `@maverickcer/env-cap` and `data-cap`.
- **What it asks for:** a consumer must know what a version number promises and how long a security fix is backported.
- **Default that follows:** before 1.0, a minor may break the Stable tier, and security fixes go to the latest `0.x`.
  From 1.0, fixes are backported to the latest minor of the previous major for at least six months. Experimental
  surfaces may change in any release.
- **Setting:** pin a tilde range to take patches only.

### Runtimes and the command line

- **Source:** `package.json` `engines` (Node `>=22.0.0`), tested against the packed tarball. Command-line
  conventions as tools such as `nx affected`, `turbo --filter` and `jest --changedSince` follow them.
- **What it asks for:** the published artifact works where it says it does. A script can pipe a command's data and read
  its exit status.
- **Default that follows:** Node `>=22`, the fully supported runtime. On Bun and Deno only the core is supported and
  smoke-tested ([execution.md](../execution.md#runtimes)).
  Data on stdout, diagnostics on stderr, exit `0`, `1` or `2`, no prompts, no colour, no network.
- **Setting:** none for the runtime. `--json`, `-C <dir>` and the option forms are in [surface.md](../surface.md).

### Accessibility of the documentation page

- **Source:** WCAG 2.2 success criterion 1.4.3, Contrast (Minimum), which `pa11y`'s WCAG2AA ruleset tests. The W3C
  Understanding page (read 2026-12-23) asks that "a contrast ratio of at least 4.5:1 exists between text (and images of
  text)" and its background. A run found an inline `<code>` contrast of about 4.04:1.
- **What it asks for:** text must have enough contrast against its background, in light and dark mode.
- **Default that follows:** the `accessibility` check scans `docs/index.html` in a real headless browser.
- **Setting:** none for a consumer. The package ships no user interface.

### Dependencies

- **Source:** the scanner evidence above, and the rule that a shipped dependency with a supply-chain alert is not
  waived.
- **What it asks for:** every dependency is a risk to review again on each release.
- **Default that follows:** no runtime dependency and no required peer dependency. `typescript` is an optional peer used
  by `repo-contract/affected`. A glob matcher and a type-only schema interface are written or vendored in the repository.
- **Setting:** none. A consumer adds its own tools as `devDependencies`.

## Decision

The defaults follow the constraints above. The package gives a way to choose differently when there is a legitimate
reason. This table lists each default and its setting. How to change a default is in the GUIDE and the API reference.

| Default                                                           | Setting that changes it                                         |
| ----------------------------------------------------------------- | --------------------------------------------------------------- |
| No shell. `run` is argv.                                          | `shell` on a check or the config                                |
| No ambient spawn, environment or network in the library.          | Supply `spawn`, `env`, `killProcessTree`. Network: add a check. |
| Secret-named variables are redacted.                              | `redact`                                                        |
| The child inherits the environment.                               | `inheritEnv`, `env`                                             |
| Output resolves on `"close"`.                                     | None.                                                           |
| The whole process tree is ended on timeout or abort.              | `killProcessTree`. Timeout: `timeoutMs`.                        |
| No timeout. Concurrency is the CPU count.                         | `timeoutMs`, `concurrency`                                      |
| `warn` does not fail. A rationale must be specific.               | The policy decides `warn` or `fail`. Not changeable.            |
| Affected scope widens when unsure. A release is full.             | `--scope`, `REPO_CONTRACT_SCOPE`, `CI_FULL` (widens only)       |
| A cache replays identical inputs only. A full run is cold.        | `REPO_CONTRACT_CACHE`                                           |
| Fail-fast is off.                                                 | `failFast`, `REPO_CONTRACT_FAIL_FAST`, `expensive`              |
| Checks that share a command are not shared.                       | `dedupe`                                                        |
| Every waiver is a record. A stale record fails.                   | `ExceptionPolicyConfig`, `expires`                              |
| Experimental surfaces may change in any release.                  | Pin a tilde range.                                              |
| Security fixes go to the latest `0.x`. From 1.0, six months back. | None.                                                           |

## Consequences

- A repository that needs a shell, a timeout, a bigger environment or a different redaction rule changes a setting and
  owns the result.
- The cost of the defaults is friction at set-up. A consumer supplies `spawn` and `env`. A Windows consumer supplies a
  spawner that resolves `.cmd` shims. A full run takes longer than a narrowed one. A waiver takes written prose.
- `redact` cannot hide a secret shorter than eight characters, and does not read a report file a check writes to disk.
- The defaults are our best reading of these sources. They are not a promise that a rule is met, and nothing here is a
  claim of compliance, certification or suitability.
- Subjects that do not apply:
  - **Personal data collection, consent and retention:** the package collects none itself and sends nothing anywhere.
    Evidence can hold what a tool prints, and the app chooses how long to keep it.
  - **Payments and tax:** the package handles no money.
  - **Accounts and authentication:** the package has no user accounts.
  - **Cookies and tracking:** there is no user interface and no telemetry.
  - **Accessibility of an application interface:** the package ships none. Only its documentation page is scanned.
  - **Abuse and rate limits:** the library makes no request to any service.

## Alternatives considered

- **The most permissive defaults:** a shell on by default, no redaction, fail-fast and a cache on in CI, and waivers in
  comments. Rejected: a shell brings back injection, an unredacted token reaches a stored result, and a hidden skip can
  turn a failing run green. To get them, set `shell: true`, `redact: false`, `failFast` and a cache mode `rw`
  yourself:

  ```ts
  defineRepoContract({ spawn, env: process.env, shell: true, redact: false, checks })
  ```

- **The most restrictive defaults:** a hard timeout on every check, an empty environment, every waiver forbidden, an
  attested sign-off on each record. Rejected: a default timeout would end a slow, correct mutation run, an empty
  environment removes `PATH`, and the package cannot attest a person's review. To get them, set `timeoutMs` per check,
  `inheritEnv: false`, mark an exception category `forbidden`, and require a second approving review on any pull request
  that changes `.repo-contract/exceptions/`:

  ```ts
  { run: ["npm", "test"], timeoutMs: 600_000, inheritEnv: false, env: { PATH: process.env.PATH ?? "" } }
  ```
