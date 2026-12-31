# Affected scope, caching and speed features

What the code must do when a run is made smaller or faster. Every rule here exists so that a green run means
what it says. The reasons are in [ADR 6](decisions/0006-speed-is-opt-in-and-never-changes-what-is-checked.md). The
barrels are `repo-contract/affected` and `repo-contract/metrics`, both Experimental.

- [Affected scope](#affected-scope)
- [Scope resolution](#scope-resolution)
- [The result cache](#the-result-cache)
- [Fail-fast](#fail-fast)
- [Sharding](#sharding)
- [Build artifacts](#build-artifacts)
- [Doctor](#doctor)
- [Measurement and maturity](#measurement-and-maturity)

## Affected scope

- `computeAffected` is a pure analysis. It takes the contents of every module, the contents of each changed module at
  the base, the diff as data and the TypeScript compiler API as a parameter. It reads no file, starts no process and
  imports no module. The caller supplies those capabilities, as `spawn` and `env` are supplied.
- `typescript` is an optional peer dependency, used for types only.
- The analysis works at symbol level, by diffing. Each changed module is parsed before and after. A top-level name
  whose tokens differ is a changed name. Whitespace, line breaks and comments never count.
- Changed names are followed within the module through references between declarations, so a changed private helper
  changes exactly the exports that reach it. Changed exports are followed through imports, named re-exports,
  `export *`, namespace re-exports and `export * as` to the tests that use them.
- An unknown widens the result. Nothing is guessed narrower.
  - A changed file the graph cannot place, or a global trigger (manifests, lockfiles, tool configs, CI, the contract's
    own records), makes the result `full`.
  - A module that does not parse makes the result `full`.
  - A changed top-level statement, a bare import or `export *` is treated as affecting every export of that module.
  - A namespace import, a literal dynamic `import()` or `require()` is treated as a dependency on every export.
  - A module that loads code by a non-literal specifier is affected by any change. If it is a test, it always runs.
  - A coupling the graph cannot see, such as a golden file a test reads, is declared by the repository as a `link`. It
    is not inferred.
- Every answer carries its reason. Each affected test records the chain of facts that put it there, and the result
  lists every widening. "Why is this test running" and "why did this go full" are answered from the result.
- Mutation scope is narrower than test scope on purpose. Mutation targets are the changed source files and the files
  that depend directly on a changed symbol. They are not the transitive closure. Releases run the full set.
- `computeAffectedFromGit` takes git and file reads as parameters. A failure to answer (no base, a failing command,
  output it does not understand, a changed file it cannot read) gives `full`, not a partial answer. The one thing it
  trusts git on, without being able to check, is that `merge-base` names the commit the caller meant.
- The command loads the project's own TypeScript. Where that is TypeScript 7, which has no compiler API, it stops and
  says so.
- A `.d.ts`-only change and a type-only change are treated like any other change. That over-runs slightly.
- Narrowing can be wrong only where the graph is blind: reflection, string-built paths that happen to be literals, a
  test that runs a built artifact. `links` and the full release run cover those.
- The analysis runs in about a second on a 400-module repository, and is tested with in-memory projects.

## Scope resolution

`resolveScope` (`src/affected/scope.ts`) takes the request and the environment as data. The order is:

1. `CI_FULL` set to a true value gives `full`. It is the one switch that can only widen. No setting forces `affected`
   over it.
2. A release (the `release` event, or a ref that starts with `refs/tags/`) gives `full`, even when `--scope affected`
   is given.
3. An explicit request other than `auto` wins.
4. `REPO_CONTRACT_SCOPE` (`affected`, `full` or `auto`) applies next. Any other value throws.
5. The CI event decides. A pull request event compares with its base. Any other event, and a CI system that does not
   say which event it is, gives `full`. A local run compares with its base branch.

Unknown contexts run everything. Only a pull request or a local run narrows by default.

## The result cache

- `resolveCacheMode` returns `off` whenever the scope is `full`, before any flag or environment setting. The cache is
  neither read nor written on a full run. A release is therefore never satisfied by an earlier result.
- The key is a digest of the cache format, the check, every input's name and content digest, and the tool versions.
  Names and values are hashed as ordered pairs, so a value cannot be taken for a name. `computeCacheKey` takes an optional
  `environment` (config hash, Node major, platform). With it, a result does not replay across a change in any of them.
- A stored entry must carry the format, check and key it is filed under, with well-formed fields. Anything else is a
  miss, and the next store overwrites it. An entry written in another format is not replayed. Nothing is replayed on a
  guess.
- The caller declares what a check reads. The cache cannot know it. A check that leaves an input out can replay a stale
  result, and the library cannot detect that. The shared checks hash their inputs, tool versions and configuration. A
  hand-written check must do the same. Releases bypass the cache for this reason.
- The cache is pure over a four-method store interface, so it is tested without a disk. A store passes
  `registerCacheStoreConformance` (from `repo-contract/helpers`) to show it meets the contract. `createMemoryCacheStore()`
  meets it in memory.
- `createFileCacheStore` (`src/helpers/file-cache-store.ts`) writes a temporary file in the target directory and
  renames it into place, so a reader never sees part of an entry. Paths are validated segment by segment and refuse
  `..`, absolute, drive and backslash forms. Symbolic links are not followed when listing. There is no daemon and no
  database.
- `createS3CacheStore` (`src/helpers/s3-cache-store.ts`) is an object-store implementation behind a four-call client
  that the consumer supplies, so the library takes no SDK dependency. `claimLease` (`src/helpers/lease.ts`) needs a
  store with `writeIfAbsent`. A service must honour `If-None-Match: *` on a PUT, or two machines can both win a lease.
- `repo-contract cache stats|clear|prune|why` touch only the cache directory and never prompt. `why <check> --inputs
<file>` says which of a check's inputs differ from its latest entry. `.repo-contract/cache` must stay out of version
  control. The consumer does that.
- Nothing deletes entries on its own. Pruning by age or count is explicit.
- The library does not time anything. The caller computes savings from an entry's `durationMs`.
- A CI provider's directory cache can restore `.repo-contract/cache` between runs. Content-addressed entries make a
  partial restore safe.
- Wiring a runner's checks to the cache (flags, environment, hooks, the CI matrix, the run log) belongs to the
  consumer. This repository's own contract runs every check cold and uses the cache only in tests.

## Fail-fast

- Fail-fast is off unless asked for, in CI as much as locally. `RunRepoContractOptions.failFast` (`--fail-fast` or
  `REPO_CONTRACT_FAIL_FAST`) makes a check marked `expensive` resolve without starting once a check that is not
  `expensive` has failed. A check that has already started is not killed. An `expensive` check failing skips nothing.
- `resolveFailFast` does not turn it on for a release.
- A skipped check has `status: "aborted"` and `skipReason: "fail-fast"`. It gets a policy call, and the shared
  terminal-status helper fails it with a message that says it did not run. A skip is evidence, not a pass.
- `skipReason` is an optional field, not a new `CheckStatus` member. Widening that union breaks at compile time any
  consumer that mixes policies from two versions of this package. An optional field does not.

## Sharding

- `planShards` places every target in exactly one shard. It puts the heaviest target on the lightest shard, breaks ties
  by name, and so is deterministic. It never plans more shards than targets.
- `mergeMutationReports` (and `repo-contract merge-mutation`) refuses a missing, repeated or out-of-range shard, a
  report that is not a mutation report, disagreeing schema versions and a file mutated by two shards. There is no
  partial merge. A lost shard cannot raise the score.
- Sharding is by weight (timings), not by hash of the file name. A hash ignores how long a file takes.
- `affected` takes `--shard <i>/<n>`, `--plan-shards`, `--shards`, `--target-minutes`, `--max-shards` and `--timings`.
  Without timings, every file weighs the same.

## Build artifacts

- `packArtifacts` stores each file with a SHA-256 and refuses unsafe paths. `unpackArtifacts` refuses the whole set if
  a shape, path or checksum is wrong. A caller treats a refusal as a miss.
- A full run bypasses the cache, so a release builds fresh.

## Doctor

- `repo-contract doctor` finds settings that make affected runs slower or wrong. It is read-only unless `--fix`.
- The one automatic repair is appending the cache directory to `.gitignore`. Everything else is advice. `--fix` shows
  each change before writing it and is idempotent. `doctor --fix` writes only the files its findings name.

## Measurement and maturity

- `.repo-contract/metrics/runs.jsonl` holds one JSON object per run. Nothing is sent anywhere.
- The actor, `human` or `agent`, is what the caller's configuration says. It is not inferred from commits or authorship.
- A line that cannot be read is skipped and counted. It is not fatal.
- `getMaturityLevel` is a pure function of recorded facts and names what the next level needs. Maturity is computed, not
  claimed.
- An evidence manifest carries each check's verdict and an evidence hash under a digest of the whole. "This release
  passed the full contract" can then be checked by anyone who holds the manifest (`buildEvidenceManifest`,
  `verifyEvidenceManifest`).
