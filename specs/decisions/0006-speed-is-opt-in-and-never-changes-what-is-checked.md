# ADR 6: speed features are opt-in, and none of them changes what a green run means

## Status

Accepted

## Context

A contract runs every test, the whole coverage report and every mutant on every change. Most of that is repeated work: a
one-line edit to a parser re-runs the command-line tests. Nx, Bazel and Jest's `--findRelatedTests` answer this by
computing which tests a change can reach. More savings exist:

- reuse a result whose inputs have not changed;
- stop early when a cheap check has failed;
- split mutation testing across CI jobs;
- restore build output;
- choose between a narrow and a full run on its own.

These are the savings this record covers.

### A wrong answer costs more in one direction

A test wrongly skipped is a regression that the contract exists to catch. A test wrongly run costs minutes. Past
incidents in this ecosystem were all of the first kind: a stale incremental file that reported zero surviving mutants, and
a gitignored source file that CI never saw. Each turned a green run into a false one.

### Who relies on the green

Anyone who hands work to an agent needs the green to mean what it says. Each saving can hide a problem: a run that stops
early reports fewer failures, a shard that goes missing reports fewer mutants, a restored build can differ from a fresh
one.

### The package must stay free of ambient capability

The published library may not start a process or read the environment ([ADR 4](0004-no-package-owned-ambient-capabilities.md)).
A diff analysis wants git and the file system. The package also has no runtime dependency, and TypeScript is not one.

## Decision

The rules are in [caching.md](../caching.md).

### The analysis is pure, symbol-level, and widens when unsure

`computeAffected` takes every input as data and the compiler API as a parameter. It reads no file and starts no process. It
diffs each changed module at symbol level. Anything it cannot place, parse or see (a global trigger, a parse failure, a
dynamic import with a non-literal specifier, a namespace import) widens the result, to `full` or to every export. A
coupling the graph cannot see is declared as a `link` by the repository. Each answer carries its reasons.

### A full run is cold, and a release is always full

When the scope is `full`, the cache is neither read nor written. A release, a tag, and `CI_FULL` all give `full`. Nothing
forces `affected` over them. An unknown CI context runs everything. Only a pull request or a local run narrows by default.

### A cache replays only identical inputs

The key is a digest of the format, the check, every input's name and content digest, and the tool versions. An entry that
does not match is a miss. The caller says what the inputs are, so a check that omits one can replay a stale result, and the
documentation says so.

### Every other saving is off until asked for, and shows itself

Fail-fast is off, in CI too, and does not apply to a release. A skipped check has `status: "aborted"` with
`skipReason: "fail-fast"`, and its policy fails it with a message that says it did not run. Sharding loses nothing or
fails. Restored build output is verified by checksum, and a full run builds fresh. `doctor` repairs only what needs no
judgment.

### Measurement is local

A run record is a line in a local file. Nothing is sent anywhere. Maturity is computed from recorded facts.

## Consequences

- A user who wants speed turns it on. A user who wants the whole list of problems gets it with no setting.
- A pull request can reuse results. A release or a post-merge full run cannot, however the environment is set.
- Narrowing can be wrong only where the graph is blind: reflection, string-built paths that happen to be literals, a test
  that runs a built artifact. Links and the full release run cover those. `.d.ts`-only and type-only changes over-run
  slightly.
- The analysis can be tested with in-memory projects, and it takes about a second on a 400-module repository.
- A consumer must supply a TypeScript. The command loads the project's own. Where that is TypeScript 7, which has no compiler
  API, the command stops and says so.
- A caller that wants a cache hit to be trustworthy hashes everything the check reads, the configuration and tool versions
  included. The shared checks do. A hand-written check must.
- A skipped check shows in every report as a failure to run. Fail-fast can lower the number of problems shown. It cannot
  turn a failing run green.
- Pruning is explicit. Nothing deletes an entry on its own, and the consumer keeps `.repo-contract/cache` out of version
  control.
- The library does not time anything. Savings are computed by the caller from each entry's `durationMs`.
- Wiring these into a runner (flags, environment, hooks, the CI matrix, the run log) belongs to the consumer.

## Alternatives considered

- **File-level analysis only.** It is sound and simple. A one-line change to a widely imported file re-runs most tests,
  which is the cost this removes. The symbol-level answer falls back to file level when it is unsure.
- **The runner's own `--related`.** It is file-level, tied to one runner, and unavailable to Stryker or to a repository that
  does not use Vitest. To use a runner's own selection anyway, call it in your own check:

  ```ts
  {
    run: ["vitest", "run", "--changed", "origin/main"]
  }
  ```

- **Spawn git and read files inside the package.** The library may not do that, and a pure core is easier to test. The command
  and your own script supply those capabilities.
- **Guess at dynamic imports.** A wrong guess skips a test with no sign. Declare the coupling with a `link`.
- **A remote or shared cache as a feature of the package.** It needs a server, credentials and a trust model. The cache is pure
  over a four-method store. Pass `createS3CacheStore({ client, prefix })` with your own object-store client, or restore
  `.repo-contract/cache` between CI runs with the provider's directory cache. A partial restore is safe because entries are
  addressed by content.
- **Let `--scope affected` override a release.** The only reason to ask is a mistake. There is no setting. A release validates
  the whole tree. For a narrower run, use a pull-request run, or run `repo-contract affected` yourself.
- **Replay an entry written in another format.** It may mean something else. There is no way to do it.
- **Fail-fast on by default in CI.** It hides failures behind the first and turns every run into a bisection. To get it, pass
  `failFast` (or set `REPO_CONTRACT_FAIL_FAST`) and mark the slow checks `expensive`.
- **A `skipped` status.** Widening `CheckStatus` is a compile-time break for a consumer that mixes policies from two versions.
  Read `skipReason` on an `aborted` check.
- **Hash-based sharding.** It ignores how long a file takes, so one shard can run several times longer than the rest. Pass
  `--timings` to weigh by time. Without timings every file weighs the same.
- **Partial merges with a warning.** A missing shard would make the score look better than it is. Re-run the missing shard and
  merge again.
