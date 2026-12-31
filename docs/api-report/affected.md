# affected

Affected scope: given a diff, list the tests and mutation targets the change can reach. Changed
files are compared with their base to find the exports whose behavior may differ, and those
exports are followed through the import graph. A case the analysis cannot reason about widens
the answer toward a full run; it never narrows on a guess.

Pure: file contents, the diff and the TypeScript compiler API come in as data and capabilities.
This barrel reads no file and runs no process (see
specs/capabilities.md).

Experimental, and published under its `./affected` subpath; never re-exported from the
package root.

## Interfaces

### AffectedOptions

Optional tuning. Every default is the conservative choice.

#### Properties

##### ignore?

```ts
readonly ignore?: readonly string[];
```

Globs of non-module files that can never influence a test (default: changesets, changelog, license, codeowners).

###### Default Value

`DEFAULT_IGNORE`

##### links?

```ts
readonly links?: readonly LinkRule[];
```

Couplings the import graph cannot see: when a changed file matches `when`, every test matching
one of `run` is affected. For fixtures, golden files, or anything a test reads without importing.
Defaults to `[]`: only the import graph decides.

###### Default Value

`[]`

##### notMutated?

```ts
readonly notMutated?: readonly string[];
```

Globs of files that are never mutation targets (default: tests, test support and declaration files).

###### Default Value

`DEFAULT_NOT_MUTATED`

##### tests?

```ts
readonly tests?: readonly string[];
```

Globs of test entry files (default: `*.test.*` and `*.spec.*`).

###### Default Value

`DEFAULT_TESTS`

##### triggers?

```ts
readonly triggers?: readonly string[];
```

Globs of files whose change makes everything affected (default: package manifests, lockfiles, tool configs, CI).

###### Default Value

`DEFAULT_TRIGGERS`

***

### AffectedResult

What a change reaches: its files and exports, the sources and tests that depend on them, and the mutation targets. It also lists every reason the analysis widened.

#### Properties

##### affectedSources

```ts
readonly affectedSources: readonly string[];
```

Non-test modules that depend on a changed symbol (plus the changed modules themselves).

##### affectedTests

```ts
readonly affectedTests: readonly string[];
```

Test entry files to run.

##### causes

```ts
readonly causes: ReadonlyMap<string, string>;
```

Internal provenance for [explainAffected](#explainaffected).

##### changedFiles

```ts
readonly changedFiles: readonly string[];
```

Repo-relative paths of every changed file, module or not.

##### changedSymbols

```ts
readonly changedSymbols: readonly string[];
```

`file#export` for every export whose behavior may differ from the base.

##### fullBecause?

```ts
readonly fullBecause?: Widening;
```

Present when `scope` is `"full"`: the first reason the narrow path was abandoned.

###### Default Value

`undefined`: set only when `scope` is `"full"`.

##### mutateTargets

```ts
readonly mutateTargets: readonly string[];
```

Source files whose mutants are worth re-evaluating: changed sources and their direct symbol dependents.

##### scope

```ts
readonly scope: AffectedScope;
```

Whether to run only the `affected` part or the `full` project.

##### widened

```ts
readonly widened: readonly Widening[];
```

Every reason the analysis widened; empty when it stayed narrow.

***

### AffectedWorkspaces

The workspaces a change reaches.

#### Properties

##### all

```ts
readonly all: boolean;
```

`true` when a changed file lies outside every workspace, so every workspace is listed.

##### names

```ts
readonly names: readonly string[];
```

The workspaces to run, in layout order.

***

### ArtifactInput

A file to keep: a safe relative path and its content.

#### Properties

##### content

```ts
readonly content: Uint8Array;
```

The file's bytes.

##### path

```ts
readonly path: string;
```

A safe relative path, forward-slash separated.

***

### Cache

A content-addressed computation cache over a `CacheStore`.

#### Properties

##### mode

```ts
readonly mode: CacheMode;
```

Whether this cache reads and writes, as it was created.

#### Methods

##### clear()

```ts
clear(): Promise<number>;
```

Removes every entry; resolves to how many.

###### Returns

`Promise`\<`number`\>

##### explainEntry()

```ts
explainEntry(check, inputs): Promise<MissExplanation>;
```

Compares inputs with the check's latest entry, to explain a miss.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `check` | `string` |
| `inputs` | `Readonly`\<`Record`\<`string`, `string`\>\> |

###### Returns

`Promise`\<[`MissExplanation`](#missexplanation)\>

##### findEntry()

```ts
findEntry<TValue>(check, key): Promise<CacheLookup<TValue>>;
```

Finds the entry for a key; anything unreadable or inconsistent is a miss, never a replay.
`TValue` is the caller's word for what it stored: the cache checks the entry's shape, not the
value's, so check the value before relying on it when the store can be written by others.

###### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-tvalue"></a> `TValue` | `unknown` |

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `check` | `string` |
| `key` | `string` |

###### Returns

`Promise`\<[`CacheLookup`](#cachelookup)\<`TValue`\>\>

##### getStats()

```ts
getStats(): Promise<CacheStats>;
```

Counts what is stored.

###### Returns

`Promise`\<[`CacheStats`](#cachestats)\>

##### prune()

```ts
prune(limits): Promise<number>;
```

Removes entries beyond the limits, and every unreadable one; resolves to how many.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `limits` | [`PruneLimits`](#prunelimits) |

###### Returns

`Promise`\<`number`\>

##### store()

```ts
store(input): Promise<boolean>;
```

Stores a result; resolves to whether it was written (never in `off` or `read-only`).

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `input` | [`CacheStoreInput`](#cachestoreinput) |

###### Returns

`Promise`\<`boolean`\>

***

### CacheEntry

What a check's result was computed from and what it was.

#### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-tvalue-1"></a> `TValue` | `unknown` |

#### Properties

##### check

```ts
readonly check: string;
```

The id of the check the result belongs to.

##### createdAt

```ts
readonly createdAt: string;
```

When the entry was written, as an ISO 8601 timestamp.

##### durationMs

```ts
readonly durationMs: number;
```

How long the computation took, in milliseconds.

##### formatVersion

```ts
readonly formatVersion: 1;
```

The `CACHE_FORMAT` the entry was written under.

##### inputs

```ts
readonly inputs: Readonly<Record<string, string>>;
```

Every input's name and a digest of its content, so a miss can say what changed.

##### key

```ts
readonly key: string;
```

The 64-character hex key from `computeCacheKey`.

##### value

```ts
readonly value: TValue;
```

The stored result; it round-trips through JSON.

***

### CacheEnvironment

What a result was computed under besides its inputs; a change in any field is a different key.

#### Properties

##### configHash

```ts
readonly configHash: string;
```

A digest of the contract config, so a changed check definition never replays an old verdict.

##### nodeMajor

```ts
readonly nodeMajor: string;
```

The Node major version, such as `"22"`; the consumer reads it, this package never does.

##### platform

```ts
readonly platform: string;
```

The platform, such as `"linux"`; the consumer reads it, this package never does.

***

### CacheStats

What is in the cache.

#### Properties

##### bytes

```ts
readonly bytes: number;
```

The total size of the readable entries' files, in bytes.

##### checks

```ts
readonly checks: Readonly<Record<string, number>>;
```

The number of entries for each check id.

##### corrupt

```ts
readonly corrupt: number;
```

The number of stored files that could not be read as entries.

##### entries

```ts
readonly entries: number;
```

The number of readable entries.

***

### CacheStore

Where entries live. Paths are relative and slash-separated (`index/<check>/<key>.json`); the
implementation decides what they map to (a directory, a memory map). It never sees an unsafe
path: the cache validates check ids and keys before building one.

#### Methods

##### list()

```ts
list(prefix): Promise<readonly string[]>;
```

Every path that starts with the prefix.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `prefix` | `string` |

###### Returns

`Promise`\<readonly `string`[]\>

##### read()

```ts
read(path): Promise<string | undefined>;
```

The content at a path, or `undefined` if there is none.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `path` | `string` |

###### Returns

`Promise`\<`string` \| `undefined`\>

##### remove()

```ts
remove(path): Promise<void>;
```

Removes a path; absent is not an error.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `path` | `string` |

###### Returns

`Promise`\<`void`\>

##### write()

```ts
write(path, content): Promise<void>;
```

Writes a path, replacing any content, so that a reader never sees a partial write.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `path` | `string` |
| `content` | `string` |

###### Returns

`Promise`\<`void`\>

***

### CacheStoreInput

What to store for a computed result.

#### Properties

##### check

```ts
readonly check: string;
```

The id of the check the result belongs to; letters, digits, `.`, `_` and `-`, starting with a letter or digit.

##### durationMs

```ts
readonly durationMs: number;
```

How long the computation took, in milliseconds.

##### inputs

```ts
readonly inputs: Readonly<Record<string, string>>;
```

Each input's name and a digest of its content.

##### key

```ts
readonly key: string;
```

The key from `computeCacheKey`: 64 lowercase hex characters.

##### value

```ts
readonly value: unknown;
```

The result to replay; it must survive `JSON.stringify`.

***

### CanaryInput

What the canary compares: the affected-scope answer against a full run's failures.

#### Properties

##### affectedTests

```ts
readonly affectedTests: readonly string[];
```

The tests the affected analysis said to run.

##### allTests

```ts
readonly allTests: readonly string[];
```

Every test the full run executed.

##### failedInFullRun

```ts
readonly failedInFullRun: readonly string[];
```

The tests that failed in the full run.

***

### CanaryResult

The canary's finding.

#### Properties

##### checked

```ts
readonly checked: number;
```

How many tests the full run covered.

##### clean

```ts
readonly clean: boolean;
```

True when the affected scope would have caught every failure the full run found.

##### escapes

```ts
readonly escapes: readonly string[];
```

Tests that failed in the full run although the affected scope left them out, sorted.

***

### ChangedFile

One changed path, as reported by the caller (typically from `git diff --name-status -M`).

#### Properties

##### kind

```ts
readonly kind: ChangeKind;
```

How the path differs from the base.

##### path

```ts
readonly path: string;
```

Repo-relative, forward-slash path.

##### renamedFrom?

```ts
readonly renamedFrom?: string;
```

For `renamed`: the path the file had at the base.

***

### ComputeAffectedFromGitInput

What [computeAffectedFromGit](#computeaffectedfromgit) needs: the TypeScript API, git and file access, and optionally the base ref, compiler options and affected settings.

#### Properties

##### base?

```ts
readonly base?: string;
```

The ref to compare against. Defaults to the upstream branch, then `origin/main`, then `origin/master`.

###### Default Value

`undefined`: compares against the merge-base with the upstream branch, then `origin/main`, then `origin/master`.

##### capabilities

```ts
readonly capabilities: GitCapabilities;
```

The git and file-read functions the caller supplies.

##### compilerOptions?

```ts
readonly compilerOptions?: CompilerOptions;
```

Compiler options for module resolution. When absent they are read from the tsconfig.

###### Default Value

`undefined`: read from the tsconfig named by `tsconfig`.

##### options?

```ts
readonly options?: AffectedOptions;
```

Tuning for the analysis; see `AffectedOptions`.

###### Default Value

`undefined`: every `AffectedOptions` default applies.

##### ts

```ts
readonly ts: __module;
```

The TypeScript compiler API, passed in by the caller.

##### tsconfig?

```ts
readonly tsconfig?: string;
```

The tsconfig to read the options from (default `tsconfig.json`, which may be absent).

###### Default Value

`"tsconfig.json"`

***

### ComputeAffectedInput

The inputs of [computeAffected](#computeaffected). Everything is data: this layer reads no file and runs no process.

#### Properties

##### baseFiles

```ts
readonly baseFiles: ReadonlyMap<string, string>;
```

Base contents of every changed module path that existed at the base (modified, deleted and renamed-from paths).

##### changed

```ts
readonly changed: readonly ChangedFile[];
```

Every changed path, module or not.

##### compilerOptions?

```ts
readonly compilerOptions?: CompilerOptions;
```

`compilerOptions` for module resolution (`paths`, `baseUrl`, ...). Defaults to bundler resolution.

###### Default Value

`{ module: ESNext, moduleResolution: Bundler }`

##### files

```ts
readonly files: ReadonlyMap<string, string>;
```

Current contents of every JS/TS module in the project (sources and tests), keyed by repo-relative path.

##### fullBecause?

```ts
readonly fullBecause?: Widening;
```

When set, the analysis is skipped and everything is reported affected for this reason.

###### Default Value

`undefined`: the analysis runs.

##### options?

```ts
readonly options?: AffectedOptions;
```

Tuning for the analysis; see `AffectedOptions`.

###### Default Value

`undefined`: every `AffectedOptions` default applies.

##### ts

```ts
readonly ts: __module;
```

The TypeScript compiler API, passed in by the caller.

***

### ContractConfig

The settings repo-contract reads from package.json. Other keys under `"contract"` belong to other tools.

#### Properties

##### affected

```ts
readonly affected: AffectedOptions;
```

The `affected` settings read from package.json, as `parseAffectedConfig` parsed them.

##### source

```ts
readonly source: ContractConfigSource;
```

`"repo-contract"` means the legacy `"repo-contract".affected` key was read; `doctor` reports it.

***

### DoctorFinding

One thing worth changing, and how.

#### Properties

##### fix?

```ts
readonly fix?: DoctorFix;
```

Present only when the repair is safe to apply without a human deciding anything.

##### hint

```ts
readonly hint: string;
```

What to change.

##### id

```ts
readonly id: string;
```

A stable identifier for the rule that raised the finding.

##### message

```ts
readonly message: string;
```

What is wrong, in one sentence.

##### severity

```ts
readonly severity: FindingSeverity;
```

How much the finding matters.

***

### DoctorFix

A mechanical change a finding can be repaired with: text appended to a file.

#### Properties

##### append

```ts
readonly append: string;
```

The text to add to the end of the file.

##### file

```ts
readonly file: string;
```

The repo-relative path of the file to append to.

***

### DoctorReport

What [diagnose](#diagnose) found: each finding with its hint and, when safe, its fix.

#### Properties

##### clean

```ts
readonly clean: boolean;
```

True when there is nothing to report.

##### findings

```ts
readonly findings: readonly DoctorFinding[];
```

The findings, warnings first, then by id.

***

### DoctorSnapshot

Facts about a repository, gathered by the caller; `diagnose` reads no file itself.

#### Properties

##### gitignore?

```ts
readonly gitignore?: string;
```

The root `.gitignore`'s content, or `undefined` if there is none.

###### Default Value

`undefined`: there is no `.gitignore`, so the cache rule is reported as missing

##### hooksInstalled

```ts
readonly hooksInstalled: boolean;
```

Whether the git hooks that run the contract are installed.

##### manifest?

```ts
readonly manifest?: unknown;
```

The root package.json, parsed; `undefined` when it is missing or not valid JSON.

###### Default Value

`undefined`: the manifest is missing or not valid JSON, so no manifest rule applies

##### starExportFiles

```ts
readonly starExportFiles: readonly string[];
```

Source files that re-export with `export *`.

##### vitestConfigs

```ts
readonly vitestConfigs: readonly {
  path: string;
  text: string;
}[];
```

Every vitest config file found, with its content.

##### workflows

```ts
readonly workflows: readonly {
  path: string;
  text: string;
}[];
```

Every GitHub Actions workflow file, with its content.

***

### GitCapabilities

The two things the collector needs from the machine, supplied by the caller.

#### Methods

##### readFile()

```ts
readFile(path): Promise<string | undefined>;
```

Reads a repo-relative file from the working tree. Resolves to `undefined` only when the file does not exist;
rejects when it exists but cannot be read, which widens the result to `"full"` (`read-failed`).
`readTextIfPresent` from `repo-contract/helpers` has this contract.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `path` | `string` |

###### Returns

`Promise`\<`string` \| `undefined`\>

##### runGit()

```ts
runGit(args): Promise<string | undefined>;
```

Runs `git <args>` in the repository; resolves to stdout, or `undefined` if git exits non-zero.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `args` | readonly `string`[] |

###### Returns

`Promise`\<`string` \| `undefined`\>

***

### LinkRule

A coupling the import graph cannot see: a changed file matching `when` affects every test matching a glob in `run`.

#### Properties

##### run

```ts
readonly run: readonly string[];
```

Globs of the tests to mark affected when `when` matches.

##### when

```ts
readonly when: string;
```

A glob; a changed file that matches it triggers the rule.

***

### LoadCompilerOptionsInput

What [loadCompilerOptions](#loadcompileroptions) reads a tsconfig with: the TypeScript API, a file reader and the config's path.

#### Properties

##### file?

```ts
readonly file?: string;
```

The config to read. Defaults to `tsconfig.json`, which may be absent; a named one may not.

###### Default Value

`"tsconfig.json"`

##### readFile

```ts
readonly readFile: (path) => Promise<string | undefined>;
```

Reads a repo-relative file. Resolves to `undefined` only when the file does not exist; a rejection widens the
answer (`read-failed`). `readTextIfPresent` from `repo-contract/helpers` has this contract.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `path` | `string` |

###### Returns

`Promise`\<`string` \| `undefined`\>

##### ts

```ts
readonly ts: __module;
```

The TypeScript compiler API, passed in by the caller.

***

### MutatedFile

One file the Stryker config mutates, and its size.

#### Properties

##### bytes

```ts
readonly bytes: number;
```

The file's size in bytes; a whole number of at least 0.

##### path

```ts
readonly path: string;
```

The file's path relative to the repository root.

***

### MutationPlan

What [planMutationShards](#planmutationshards) returns, and the core of `repo-contract mutation plan --json`.

#### Properties

##### bytes

```ts
readonly bytes: number;
```

The total size of those files, in bytes.

##### count

```ts
readonly count: number;
```

`clamp(ceil(bytes / 65536), 1, min(files, 256))`.

##### files

```ts
readonly files: number;
```

How many files were planned.

##### matrix

```ts
readonly matrix: ShardMatrix;
```

The GitHub Actions matrix with one entry per shard.

##### plan

```ts
readonly plan: ShardPlan;
```

The files of each shard. `weightsMs` holds each shard's bytes, or its measured cost when `costs` were given, not milliseconds.

***

### PackedArtifact

A packed file: content as base64, with the checksum it must still have when unpacked.

#### Properties

##### data

```ts
readonly data: string;
```

The file's bytes, base64 encoded.

##### path

```ts
readonly path: string;
```

The file's safe relative path.

##### sha256

```ts
readonly sha256: string;
```

The SHA-256 digest of the bytes, as hex.

***

### PackedArtifacts

A set of files that survives `JSON.stringify`, so it can be a cache value.

#### Properties

##### files

```ts
readonly files: readonly PackedArtifact[];
```

The packed files, sorted by path.

##### format

```ts
readonly format: 1;
```

The packing format number; always `1`.

***

### PlannedChange

One file a set of fixes would change.

#### Properties

##### after

```ts
readonly after: string;
```

The content after the fixes are appended.

##### before

```ts
readonly before: string | undefined;
```

The current content, or `undefined` if the file does not exist.

##### file

```ts
readonly file: string;
```

The repo-relative path of the file.

***

### PruneLimits

The limits `prune` enforces; an absent limit is not enforced.

#### Properties

##### maxAgeMs?

```ts
readonly maxAgeMs?: number;
```

Entries older than this are removed.
No age limit by default.

###### Default Value

`undefined` (no age limit)

##### maxEntries?

```ts
readonly maxEntries?: number;
```

Only this many of the newest entries are kept.
No count limit by default.

###### Default Value

`undefined` (no count limit)

***

### ResolvedMutant

One mutant of a Stryker JSON report, with the source text it replaces.

#### Properties

##### column

```ts
readonly column: number;
```

The start column from the report; `0` when the report has no location.

##### file

```ts
readonly file: string;
```

The path of the mutated file, as the report names it.

##### line

```ts
readonly line: number;
```

1-indexed start line, or `0` when the report has no location.

##### mutator

```ts
readonly mutator: string;
```

The name of the Stryker mutator that made the change.

##### original

```ts
readonly original: string;
```

The exact source span the mutant replaces, read from the report's `source`.

##### replacement

```ts
readonly replacement: string;
```

The text that replaces `original`.

##### status

```ts
readonly status: string;
```

The Stryker status, such as `Killed` or `Survived`.

##### statusReason

```ts
readonly statusReason: string | undefined;
```

The report's explanation of the status, or `undefined` when it gives none.

##### testsCompleted

```ts
readonly testsCompleted: number | undefined;
```

How many tests ran against the mutant, or `undefined` when the report does not say.

***

### ResolveScopeInput

What `resolveScope` decides from.

#### Properties

##### env

```ts
readonly env: Readonly<Record<string, string | undefined>>;
```

The environment, passed in rather than read (`process.env` works as is).

##### requested?

```ts
readonly requested?: RequestedScope;
```

What the caller asked for; `"auto"` or absent leaves it to the environment.

###### Default Value

`undefined`: the environment decides, as for `"auto"`

***

### RunWorkspaceContractsInput

The inputs of [runWorkspaceContracts](#runworkspacecontracts).

#### Properties

##### changedFiles?

```ts
readonly changedFiles?: readonly string[];
```

Changed paths. Leave out to run every workspace.

###### Default Value

`undefined`: every workspace runs

##### layout

```ts
readonly layout: WorkspaceLayout;
```

The workspaces from [readWorkspaces](#readworkspaces).

##### run

```ts
readonly run: (workspace) => Promise<WorkspaceVerdict>;
```

Runs one workspace's contract, such as `runRepoContract` on that directory's config.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `workspace` | [`Workspace`](#workspace) |

###### Returns

`Promise`\<[`WorkspaceVerdict`](#workspaceverdict)\>

***

### ScopeDecision

The scope a run uses and the reason, for the run's output.

#### Properties

##### reason

```ts
readonly reason: string;
```

A short sentence saying why, for the run's output.

##### scope

```ts
readonly scope: RunScope;
```

The scope the run uses.

##### source

```ts
readonly source: ScopeSource;
```

Which input decided the scope.

***

### ShardMatrix

A GitHub Actions matrix with one entry per shard.

#### Properties

##### include

```ts
readonly include: readonly {
  shard: number;
  spec: string;
  total: number;
}[];
```

One entry per shard: its number, the total and the `<shard>/<total>` text.

***

### ShardPlan

How targets are split across shards.

#### Properties

##### count

```ts
readonly count: number;
```

The number of shards (at least 1).

##### shards

```ts
readonly shards: readonly (readonly string[])[];
```

The targets of each shard, sorted; `shards[0]` is shard 1.

##### weightsMs

```ts
readonly weightsMs: readonly number[];
```

The summed expected cost of each shard, in milliseconds.

***

### ShardPlanInput

The inputs of [planShards](#planshards).

#### Properties

##### max?

```ts
readonly max?: number;
```

The most shards `targetMinutes` may ask for.

###### Default Value

`undefined`: no cap on the count

##### shards?

```ts
readonly shards?: number;
```

A fixed shard count. Wins over `targetMinutes`.

###### Default Value

`undefined`: the count comes from `targetMinutes`, or is 1 if that is absent too

##### targetMinutes?

```ts
readonly targetMinutes?: number;
```

Size the count so that no shard is expected to take much longer than this many minutes.

###### Default Value

`undefined`: with no `shards`, one shard

##### targets

```ts
readonly targets: readonly string[];
```

The files to split, in any order.

##### timingsMs?

```ts
readonly timingsMs?: Readonly<Record<string, number>>;
```

Recorded cost per file in milliseconds; files without one weigh the mean of those with one.

###### Default Value

`undefined`: every file weighs 30000 ms

***

### ShardReport

One shard's mutation report, as parsed JSON.

#### Properties

##### report

```ts
readonly report: unknown;
```

The parsed mutation report JSON for that shard.

##### shard

```ts
readonly shard: number;
```

One-based shard number.

***

### Widening

Why a run left the narrow path.

#### Properties

##### detail?

```ts
readonly detail?: string;
```

Extra detail about the cause; absent when there is none.

##### file

```ts
readonly file: string;
```

The file (or glob) that caused it.

##### reason

```ts
readonly reason: WideningReason;
```

The category of cause.

##### to

```ts
readonly to: "full" | "all-exports" | "always-run";
```

What got wider: `"full"` for the whole project, otherwise what the file now drags in.

***

### Workspace

One workspace package of a monorepo.

#### Properties

##### dependsOn

```ts
readonly dependsOn: readonly string[];
```

The names of the other workspaces it depends on, in any dependency field.

##### dir

```ts
readonly dir: string;
```

Its directory, relative to the repository root, slash-separated.

##### name

```ts
readonly name: string;
```

The `name` in its `package.json`.

***

### WorkspaceLayout

The workspaces of a monorepo, in directory order.

#### Properties

##### manager

```ts
readonly manager: PackageManager;
```

Which package manager's rules the layout follows.

##### patterns

```ts
readonly patterns: readonly string[];
```

The workspace globs the root declares, as written, exclusions included.

##### workspaces

```ts
readonly workspaces: readonly Workspace[];
```

Every workspace, sorted by directory.

***

### WorkspaceResult

One workspace's line in the combined summary.

#### Properties

##### error?

```ts
readonly error?: string;
```

Why the contract could not run, when it threw.

##### failedChecks

```ts
readonly failedChecks: readonly string[];
```

The ids of the checks whose outcome was `fail`.

##### passed

```ts
readonly passed: boolean;
```

Whether this workspace's contract passed.

##### unfinished?

```ts
readonly unfinished?: readonly string[];
```

The checks an interruption stopped.

***

### WorkspaceRunSummary

The combined summary of a monorepo run.

#### Properties

##### passed

```ts
readonly passed: boolean;
```

`true` only when every workspace that ran passed.

##### skipped

```ts
readonly skipped: readonly string[];
```

The workspaces the change did not reach.

##### workspaces

```ts
readonly workspaces: Readonly<Record<string, WorkspaceResult>>;
```

The workspaces that ran, by name.

***

### WorkspaceVerdict

What a workspace's run gives back; a `runRepoContract` verdict fits.

#### Properties

##### checks

```ts
readonly checks: Readonly<Record<string, {
  outcome: "pass" | "fail" | "warn";
}>>;
```

Each check's outcome, by id.

##### passed

```ts
readonly passed: boolean;
```

Whether the contract passed.

##### unfinished?

```ts
readonly unfinished?: readonly string[];
```

The checks an interruption stopped, when it did.

## Type Aliases

### AffectedScope

```ts
type AffectedScope = "affected" | "full";
```

What an affected analysis concluded: run only the `affected` part, or the `full` project.

***

### CacheLookup

```ts
type CacheLookup<TValue> = 
  | {
  entry: CacheEntry<TValue>;
  hit: true;
}
  | {
  hit: false;
  reason: "miss" | "corrupt" | "disabled";
};
```

The result of looking an entry up.

#### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-tvalue-2"></a> `TValue` | `unknown` |

***

### CacheMode

```ts
type CacheMode = "read-write" | "read-only" | "off";
```

Whether the cache is consulted and written.

***

### ChangeKind

```ts
type ChangeKind = "added" | "modified" | "deleted" | "renamed";
```

How one path differs between the base and the working tree.

***

### ContractConfigSource

```ts
type ContractConfigSource = "contract" | "repo-contract" | "none";
```

Where a repository's settings came from in package.json.

***

### FindingSeverity

```ts
type FindingSeverity = "warn" | "info";
```

How much a doctor finding matters: `warn` for a setup that makes runs wrong or slow, `info` for one worth knowing about.

***

### MergeResult

```ts
type MergeResult = 
  | {
  ok: true;
  report: unknown;
}
  | {
  error: string;
  ok: false;
};
```

The outcome of [mergeMutationReports](#mergemutationreports).

***

### MissExplanation

```ts
type MissExplanation = 
  | {
  kind: "no-previous";
}
  | {
  kind: "same-inputs";
}
  | {
  added: readonly string[];
  changed: readonly string[];
  comparedWith: string;
  kind: "changed";
  removed: readonly string[];
};
```

Why a computation is not served from the cache, relative to the check's latest entry.

***

### MutantIdentity

```ts
type MutantIdentity = Pick<ResolvedMutant, "file" | "mutator" | "original" | "replacement">;
```

The fields a mutation exception id is derived from. Never the line: a record survives code moving.

***

### PackageManager

```ts
type PackageManager = "npm" | "pnpm" | "yarn";
```

The package managers whose workspace layouts are read.

***

### ParsedScopeArgs

```ts
type ParsedScopeArgs = 
  | {
  base?: string;
  ok: true;
  rest: readonly string[];
  scope?: RequestedScope;
}
  | {
  error: string;
  ok: false;
};
```

The scope-related arguments of a command line, and whatever else was given.

***

### RequestedScope

```ts
type RequestedScope = RunScope | "auto";
```

What a caller may ask for; `"auto"` leaves the choice to the environment.

***

### RunScope

```ts
type RunScope = "affected" | "full";
```

How much of the repository a run validates.

***

### ScopeSource

```ts
type ScopeSource = "flag" | "env" | "ci-full" | "release" | "ci-event" | "default";
```

Where a scope decision came from.

***

### ShardSpec

```ts
type ShardSpec = 
  | {
  index: number;
  ok: true;
  total: number;
}
  | {
  error: string;
  ok: false;
};
```

A shard selector such as `2/5`, or why the text is not one.

***

### TypeScriptApi

```ts
type TypeScriptApi = typeof TypeScript;
```

The TypeScript compiler API, supplied by the caller: this package never imports `typescript` at runtime.

***

### UnpackResult

```ts
type UnpackResult = 
  | {
  files: readonly {
     content: Uint8Array;
     path: string;
  }[];
  ok: true;
}
  | {
  error: string;
  ok: false;
};
```

The files [unpackArtifacts](#unpackartifacts) decoded, or why the artifacts could not be read.

***

### WideningReason

```ts
type WideningReason = 
  | "global-trigger"
  | "unplaced-file"
  | "parse-error"
  | "dynamic-import"
  | "module-side-effect"
  | "git-failed"
  | "read-failed"
  | "tsconfig";
```

Why an affected run widened. A trigger file changed, or a changed file is not a module and no rule covers it. A file failed to parse, or a dynamic import or side effect hid a dependency. Git failed, the tsconfig could not be read, or a module exists but the `readFile` capability failed on it (`read-failed`).

***

### WorkspaceRead

```ts
type WorkspaceRead = 
  | {
  layout: WorkspaceLayout;
  ok: true;
}
  | {
  error: string;
  ok: false;
};
```

The result of [readWorkspaces](#readworkspaces).

## Variables

### CACHE\_FORMAT

```ts
const CACHE_FORMAT: 1 = 1;
```

Bumped whenever an entry's shape or the way a key is built changes; an old entry is then never replayed.

#### Example

```ts
import { CACHE_FORMAT } from "repo-contract/affected"

// Entries written under another format number are never replayed.
const current: number = CACHE_FORMAT
```

***

### DEFAULT\_IGNORE

```ts
const DEFAULT_IGNORE: readonly string[];
```

Files that cannot influence a test and so are not worth a full run.

#### Example

```ts
import { DEFAULT_IGNORE } from "repo-contract/affected"

const ignore = [...DEFAULT_IGNORE, "docs/**"]
```

***

### DEFAULT\_NOT\_MUTATED

```ts
const DEFAULT_NOT_MUTATED: readonly string[];
```

Files that are not mutation targets.

#### Example

```ts
import { DEFAULT_NOT_MUTATED } from "repo-contract/affected"

const notMutated = [...DEFAULT_NOT_MUTATED, "src/generated/**"]
```

***

### DEFAULT\_TESTS

```ts
const DEFAULT_TESTS: readonly string[];
```

Test entry points: the files a runner is asked to execute.

#### Example

```ts
import { DEFAULT_TESTS } from "repo-contract/affected"

const tests = [...DEFAULT_TESTS, "e2e/*.ts"]
```

***

### DEFAULT\_TRIGGERS

```ts
const DEFAULT_TRIGGERS: readonly string[];
```

Files whose change can alter how every test behaves, so nothing narrower than a full run is sound.

#### Example

```ts
import { DEFAULT_TRIGGERS } from "repo-contract/affected"

// Add a repository file that should force a full run.
const triggers = [...DEFAULT_TRIGGERS, "scripts/build.mjs"]
```

***

### MAX\_MUTATION\_SHARDS

```ts
const MAX_MUTATION_SHARDS: 256 = 256;
```

The most shards a plan asks for.

#### Example

```ts
import { MAX_MUTATION_SHARDS } from "repo-contract/affected"

const shards = Math.min(12, MAX_MUTATION_SHARDS)
```

***

### MUTATION\_SHARD\_BYTES

```ts
const MUTATION_SHARD_BYTES: 65536 = 65_536;
```

Bytes of mutated source one shard is sized for.

#### Example

```ts
import { MUTATION_SHARD_BYTES } from "repo-contract/affected"

const shards = Math.ceil(200_000 / MUTATION_SHARD_BYTES)
```

## Functions

### computeAffected()

```ts
function computeAffected(input): AffectedResult;
```

Computes which tests (and which mutation targets) a change can affect.

The analysis is symbol-level: each changed module is diffed against its base to find the exported
names whose behavior may differ. Those names are followed through the import graph (including
re-exports and `export *`) to every module that uses them. Anything it cannot reason about does
not narrow the result. Three cases make the whole result `"full"`: an unplaceable changed file,
a global trigger such as a lockfile, and an unparseable file. A module that loads
code dynamically is treated as affected by everything. Narrowing is only ever an optimization of
a sound answer, never a guess.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | [`ComputeAffectedInput`](#computeaffectedinput) | Module contents, the diff, and the TypeScript compiler API. |

#### Returns

[`AffectedResult`](#affectedresult)

The affected sets, with provenance for every test (see `explainAffected`).

#### Example

```ts
import ts from "typescript"
import { computeAffected } from "repo-contract/affected"

const result = computeAffected({
  ts,
  files: new Map([["src/math.ts", "export const double = (n: number) => n * 2\n"]]),
  baseFiles: new Map([["src/math.ts", "export const double = (n: number) => n + n\n"]]),
  changed: [{ path: "src/math.ts", kind: "modified" }],
})
console.log(result.scope, result.affectedTests)
```

***

### computeAffectedFromGit()

```ts
function computeAffectedFromGit(input): Promise<AffectedResult>;
```

Computes the affected set for the working tree against a base, using git and file reads the
caller supplies. Anything git cannot answer makes the result `"full"`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | [`ComputeAffectedFromGitInput`](#computeaffectedfromgitinput) | The TypeScript API, the capabilities and optional tuning. |

#### Returns

`Promise`\<[`AffectedResult`](#affectedresult)\>

The affected sets, as from `computeAffected`.

#### Example

```ts
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import ts from "typescript"
import { computeAffectedFromGit, explainAffected } from "repo-contract/affected"
import { readTextIfPresent } from "repo-contract/helpers"

const run = promisify(execFile)
const capabilities = {
  runGit: (args: readonly string[]) =>
    run("git", [...args], { maxBuffer: 64 * 1024 * 1024 }).then(({ stdout }) => stdout, () => undefined),
  readFile: readTextIfPresent,
}
const result = await computeAffectedFromGit({ ts, capabilities, base: "origin/main" })
for (const line of explainAffected(result)) console.log(line)
```

#### Throws

(as a rejection) when `capabilities` has a `git` key; the git runner is `runGit`.

***

### computeCacheKey()

```ts
function computeCacheKey(input): string;
```

Builds the key a result is stored under. It digests the check, every input's name and content
digest, the tool versions, the run environment when given, and the cache format. Anything that
can change the result belongs in `inputs`, `tools` or `environment`; the key says nothing about
what is left out.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | \{ `check`: `string`; `environment?`: [`CacheEnvironment`](#cacheenvironment); `inputs`: `Readonly`\<`Record`\<`string`, `string`\>\>; `tools`: `Readonly`\<`Record`\<`string`, `string`\>\>; \} | The check id, its inputs (name to content digest), the tools' versions and the run environment. |
| `input.check` | `string` | The check id. |
| `input.environment?` | [`CacheEnvironment`](#cacheenvironment) | The config hash, the Node major version and the platform the result was computed under. Omit it only for a result none of them can change. |
| `input.inputs` | `Readonly`\<`Record`\<`string`, `string`\>\> | Each input's name and a digest of its content. |
| `input.tools` | `Readonly`\<`Record`\<`string`, `string`\>\> | Each tool's name and version. |

#### Returns

`string`

A 64-character hex digest.

#### Example

```ts
import { computeCacheKey } from "repo-contract/affected"

const key = computeCacheKey({
  check: "lint",
  inputs: { "src/index.ts": "<content digest>" },
  tools: { eslint: "9.39.1" },
  environment: { configHash: "<config digest>", nodeMajor: "22", platform: "linux" },
})
```

***

### createCache()

```ts
function createCache(options): Cache;
```

Creates a cache over a store.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | \{ `getNow?`: () => `number`; `mode`: [`CacheMode`](#cachemode-1); `store`: [`CacheStore`](#cachestore-1); \} | The store, the mode and (for tests) a clock. |
| `options.getNow?` | () => `number` | The clock, in epoch milliseconds, for an entry's creation time and for pruning by age. Defaults to `Date.now`. |
| `options.mode` | [`CacheMode`](#cachemode-1) | Whether to read and write. |
| `options.store` | [`CacheStore`](#cachestore-1) | Where entries live. |

#### Returns

[`Cache`](#cache)

The cache.

#### Example

```ts
import { computeCacheKey, createCache } from "repo-contract/affected"
import { createFileCacheStore } from "repo-contract/helpers"

const cache = createCache({ store: createFileCacheStore(".repo-contract/cache"), mode: "read-write" })
const inputs = { "src/index.ts": "<content digest>" }
const key = computeCacheKey({ check: "lint", inputs, tools: { eslint: "9.39.1" } })
const found = await cache.findEntry("lint", key)
console.log(found)
```

#### Remarks

It throws only for the 0.16 option name `now`, with a `TypeError` naming `getNow`. The `findEntry`, `store` and
`explainEntry` methods reject with a `TypeError` if the check id or key is not valid.

#### Throws

when `options` has a `now` key; the clock is `getNow`, in epoch milliseconds.

***

### createShardMatrix()

```ts
function createShardMatrix(count): ShardMatrix;
```

Builds the GitHub Actions `strategy.matrix` that runs `count` shards, one job each.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `count` | `number` | The number of shards. |

#### Returns

[`ShardMatrix`](#shardmatrix)

A matrix for `strategy.matrix: ${{ fromJSON(...) }}`.

#### Example

```ts
import { createShardMatrix } from "repo-contract/affected"

console.log(JSON.stringify(createShardMatrix(3)))
// {"include":[{"shard":1,"total":3,"spec":"1/3"},...]}
```

***

### diagnose()

```ts
function diagnose(snapshot): DoctorReport;
```

Looks for settings that make the affected-scope feature slower or wrong. Findings are ordered
by severity (warnings first), then id, so the most useful change is first.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `snapshot` | [`DoctorSnapshot`](#doctorsnapshot) | Facts about the repository. |

#### Returns

[`DoctorReport`](#doctorreport)

The findings.

#### Example

```ts
import { readFileSync } from "node:fs"
import { diagnose } from "repo-contract/affected"

const report = diagnose({
  gitignore: readFileSync(".gitignore", "utf8"),
  vitestConfigs: [{ path: "vitest.config.ts", text: readFileSync("vitest.config.ts", "utf8") }],
  workflows: [],
  hooksInstalled: true,
  starExportFiles: [],
})
for (const finding of report.findings) console.log(`${finding.severity} ${finding.id}: ${finding.hint}`)
```

#### Remarks

Never throws; it only reads the snapshot it is given.

***

### explainAffected()

```ts
function explainAffected(result): string[];
```

Explains why each test is in the affected set, as one line per test:
`test/b.test.ts <- src/b.ts depends on a changed symbol <- src/a.ts exports a changed \`foo\` <- ...`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `result` | [`AffectedResult`](#affectedresult) | A result from `computeAffected`. |

#### Returns

`string`[]

One line per affected test (or a single line saying why everything is affected), sorted.

#### Example

```ts
import ts from "typescript"
import { computeAffected, explainAffected } from "repo-contract/affected"

const result = computeAffected({ ts, files: new Map(), baseFiles: new Map(), changed: [] })
console.log(explainAffected(result).join("\n"))
```

***

### findEscapes()

```ts
function findEscapes(input): CanaryResult;
```

Proves the affected scope sound against evidence from a full run on the same change. A test
that failed there but was not in the affected set is an escape: a regression the narrow run
would have shipped. Run it on merges to the main branch, where both answers exist.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | [`CanaryInput`](#canaryinput) | The affected tests, all tests and the full run's failures. |

#### Returns

[`CanaryResult`](#canaryresult)

Whether the narrow scope was sound, and which tests escaped it.

#### Example

```ts
import { findEscapes } from "repo-contract/affected"

const { clean, escapes } = findEscapes({
  affectedTests: ["test/math.test.ts"],
  allTests: ["test/math.test.ts", "test/io.test.ts"],
  failedInFullRun: ["test/io.test.ts"],
})
if (!clean) console.log(`The affected run missed: ${escapes.join(", ")}`)
```

#### Remarks

Never throws; it only compares the three lists.

***

### findMutantById()

```ts
function findMutantById(mutants, id): ResolvedMutant | undefined;
```

Finds the mutant a mutation exception id names, for `repo-contract except`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `mutants` | readonly [`ResolvedMutant`](#resolvedmutant)[] | a report's mutants. |
| `id` | `string` | a `mutation:` id. |

#### Returns

[`ResolvedMutant`](#resolvedmutant) \| `undefined`

the first mutant with that id, or `undefined`.

#### Example

```ts
import { readFileSync } from "node:fs"
import { findMutantById, resolveMutants } from "repo-contract/affected"

const resolved = resolveMutants(JSON.parse(readFileSync("reports/mutation/mutation.json", "utf8")))
const mutant = resolved.ok ? findMutantById(resolved.mutants, process.argv[2] ?? "") : undefined
if (mutant !== undefined) console.log(`${mutant.file}:${mutant.line}`)
```

#### Remarks

Never throws. An id that matches no mutant gives `undefined`.

***

### getAffectedWorkspaces()

```ts
function getAffectedWorkspaces(layout, changedFiles): AffectedWorkspaces;
```

Lists the workspaces a change reaches: each one holding a changed file, then every workspace
that depends on one of those, directly or through others. A changed file outside every
workspace (a lock file, the root config) can alter any of them, so it lists them all.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `layout` | [`WorkspaceLayout`](#workspacelayout) | The workspaces from [readWorkspaces](#readworkspaces). |
| `changedFiles` | readonly `string`[] | Changed paths relative to the repository root, slash-separated. |

#### Returns

[`AffectedWorkspaces`](#affectedworkspaces)

The workspaces to run.

#### Example

```ts
import { getAffectedWorkspaces, readWorkspaces } from "repo-contract/affected"

const read = readWorkspaces({
  "package.json": JSON.stringify({ workspaces: ["packages/*"] }),
  "packages/a/package.json": JSON.stringify({ name: "a" }),
})
if (read.ok) console.log(getAffectedWorkspaces(read.layout, ["packages/a/index.ts"]).names)
```

#### Remarks

Never throws; it only reads the layout and the changed paths.

***

### getMeasuredFileCosts()

```ts
function getMeasuredFileCosts(report): 
  | {
  costs: Readonly<Record<string, number>>;
  ok: true;
}
  | {
  error: string;
  ok: false;
};
```

What each file cost in the last mutation run: the tests its mutants ran, counting one test for a
mutant whose count the report omits. Stryker runs every mutant against the tests that cover it,
so this follows the time a file takes far better than its size does.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `report` | `unknown` | the parsed Stryker JSON report of an earlier run. |

#### Returns

  \| \{
  `costs`: `Readonly`\<`Record`\<`string`, `number`\>\>;
  `ok`: `true`;
\}
  \| \{
  `error`: `string`;
  `ok`: `false`;
\}

the cost per file path, or why the report cannot be read.

#### Example

```ts
import { readFileSync } from "node:fs"
import { getMeasuredFileCosts, planMutationShards } from "repo-contract/affected"

const last = getMeasuredFileCosts(JSON.parse(readFileSync("reports/mutation/mutation.json", "utf8")))
const costs = last.ok ? last.costs : undefined
const plan = planMutationShards([{ path: "src/a.ts", bytes: 1200 }], { costs })
```

#### Remarks

Never throws. A report it cannot read comes back as `{ ok: false, error }`.

***

### getMutationExceptionId()

```ts
function getMutationExceptionId(mutant): string;
```

`mutation:<file>:<mutator>:<first 12 hex of the hash of original and replacement>`. The format
matches internal-package-contract's, so existing `mutation.json` records keep their ids.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `mutant` | [`MutantIdentity`](#mutantidentity) | the identity fields. |

#### Returns

`string`

the id.

#### Example

```ts
import { getMutationExceptionId } from "repo-contract/affected"

const id = getMutationExceptionId({
  file: "src/math.ts",
  mutator: "ArithmeticOperator",
  original: "a + b",
  replacement: "a - b",
}) // "mutation:src/math.ts:ArithmeticOperator:<12 hex digits>"
```

***

### getMutationShardCount()

```ts
function getMutationShardCount(input): number;
```

The shard count with no knobs: one shard per 64 KiB of mutated source, at least one, never more
shards than files, and never more than [MAX\_MUTATION\_SHARDS](#max_mutation_shards). Bytes stand in for Stryker's
cost because every repository has them; recorded timings exist only after a run.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | \{ `bytes`: `number`; `files`: `number`; \} | the mutated source. |
| `input.bytes` | `number` | its total size. |
| `input.files` | `number` | how many files it spans. |

#### Returns

`number`

the count; `0` only when there are no files.

#### Throws

If either input is not a whole number of at least 0, or bytes come with no files.

#### Example

```ts
import { getMutationShardCount } from "repo-contract/affected"

const shards = getMutationShardCount({ bytes: 480_000, files: 60 })
```

***

### loadCompilerOptions()

```ts
function loadCompilerOptions(input): Promise<
  | {
  options?: CompilerOptions;
}
  | {
  because: Widening;
}>;
```

Reads the compiler options module resolution depends on (`paths`, `baseUrl`, ...), following
`extends` through the repository and `node_modules`. An import written through a path alias
looks like a package to the graph. Options that could not be read must widen the answer, not
be skipped.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | [`LoadCompilerOptionsInput`](#loadcompileroptionsinput) | The TypeScript API, a file reader and optionally the config to use. |

#### Returns

`Promise`\<
  \| \{
  `options?`: `CompilerOptions`;
\}
  \| \{
  `because`: [`Widening`](#widening);
\}\>

The options (absent when there is no default `tsconfig.json`), or the reason to go full.

#### Example

```ts
import ts from "typescript"
import { loadCompilerOptions } from "repo-contract/affected"
import { readTextIfPresent } from "repo-contract/helpers"

const loaded = await loadCompilerOptions({
  ts,
  readFile: readTextIfPresent,
})
if ("because" in loaded) console.log(`Running everything: ${loaded.because.reason}`)
```

***

### mergeMutationReports()

```ts
function mergeMutationReports(reports, total): MergeResult;
```

Combines per-shard Stryker reports into the report an unsharded run would have produced. It never
passes partially. These all fail the merge: a missing, repeated or out-of-range shard, an
unreadable report, a file mutated by two shards, or disagreeing schema versions.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `reports` | readonly [`ShardReport`](#shardreport)[] | Each shard's number and parsed report. |
| `total` | `number` | How many shards the run was split into. |

#### Returns

[`MergeResult`](#mergeresult)

The merged report, or why the shards cannot be merged.

#### Example

```ts
import { readFileSync } from "node:fs"
import { mergeMutationReports } from "repo-contract/affected"

const read = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"))
const merged = mergeMutationReports(
  [
    { shard: 1, report: read("s1.json") },
    { shard: 2, report: read("s2.json") },
  ],
  2,
)
if (!merged.ok) throw new Error(merged.error)
```

***

### packArtifacts()

```ts
function packArtifacts(files): PackedArtifacts;
```

Packs build output so a cache can hold it and restore it later.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `files` | readonly [`ArtifactInput`](#artifactinput)[] | The files to keep, by safe relative path. |

#### Returns

[`PackedArtifacts`](#packedartifacts)

The files, sorted by path, each with its checksum.

#### Throws

If a path could name anything outside the directory it is restored into, or repeats.

#### Example

```ts
import { readFileSync, writeFileSync } from "node:fs"
import { packArtifacts } from "repo-contract/affected"

const packed = packArtifacts([{ path: "reports/lint.json", content: readFileSync("reports/lint.json") }])
writeFileSync("artifacts.json", JSON.stringify(packed))
```

***

### parseAffectedConfig()

```ts
function parseAffectedConfig(value): 
  | {
  options: AffectedOptions;
}
  | {
  error: string;
};
```

Validates the `affected` block of a repository's configuration (`package.json`'s
`"contract"."affected"`, or the legacy `"repo-contract"."affected"`). `readContractConfig` picks
the block; this checks it. Strict on purpose: a misspelt key would otherwise silently leave a
coupling undeclared, which is the one thing this block exists to prevent.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `value` | `unknown` | The parsed block, or `undefined` if the repository has none. |

#### Returns

  \| \{
  `options`: [`AffectedOptions`](#affectedoptions);
\}
  \| \{
  `error`: `string`;
\}

The options, or a one-line description of what is wrong.

#### Example

```ts
import { parseAffectedConfig } from "repo-contract/affected"

const parsed = parseAffectedConfig({ links: [{ when: "fixtures/**", run: ["test/fixtures.test.ts"] }] })
if ("error" in parsed) throw new Error(parsed.error)
```

***

### parseFailFastArgs()

```ts
function parseFailFastArgs(argv): {
  failFast?: boolean;
  rest: readonly string[];
};
```

Pulls `--fail-fast` / `--no-fail-fast` out of a runner's arguments. The last one wins; anything
after a `--` terminator is left untouched.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `argv` | readonly `string`[] | The runner's arguments. |

#### Returns

```ts
{
  failFast?: boolean;
  rest: readonly string[];
}
```

The flag if one was given, and the arguments without it.

##### failFast?

```ts
readonly failFast?: boolean;
```

##### rest

```ts
readonly rest: readonly string[];
```

#### Example

```ts
import { parseFailFastArgs } from "repo-contract/affected"

const { failFast, rest } = parseFailFastArgs(process.argv.slice(2))
```

***

### parseNameStatus()

```ts
function parseNameStatus(output): ChangedFile[] | undefined;
```

Parses `git diff --name-status -M -z` output.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `output` | `string` | The NUL-separated output. |

#### Returns

[`ChangedFile`](#changedfile)[] \| `undefined`

The changes, or `undefined` if any entry is not understood (never a partial guess).

#### Example

```ts
import { parseNameStatus } from "repo-contract/affected"

// The output of `git diff --name-status -z <base>`.
const changed = parseNameStatus("M\0src/a.ts\0R100\0src/old.ts\0src/new.ts\0")
```

#### Remarks

Never throws. Output it does not understand gives `undefined`, not a partial list.

***

### parseScopeArgs()

```ts
function parseScopeArgs(argv): ParsedScopeArgs;
```

Reads `--scope` and `--base` out of a command line, in both `--flag value` and `--flag=value` forms.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `argv` | readonly `string`[] | The arguments, without the executable and script. |

#### Returns

[`ParsedScopeArgs`](#parsedscopeargs)

The requested scope and base, and every other argument in order; or the reason they are unusable.

#### Example

```ts
import { parseScopeArgs } from "repo-contract/affected"

const args = parseScopeArgs(["--scope", "affected", "--base=origin/main"])
if (!args.ok) throw new Error(args.error)
```

#### Remarks

Never throws. A missing value, a repeated flag or an unknown scope comes back as `{ ok: false, error }`.

***

### parseShardSpec()

```ts
function parseShardSpec(text): ShardSpec;
```

Reads a shard written `<index>/<total>`, such as `2/3`, and refuses an index past the total.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `text` | `string` | A selector like `2/5`: shard 2 of 5. |

#### Returns

[`ShardSpec`](#shardspec)

The one-based index and the total, or what is wrong with the text.

#### Example

```ts
import { parseShardSpec } from "repo-contract/affected"

const spec = parseShardSpec("2/3")
if (!spec.ok) throw new Error(spec.error)
```

#### Remarks

Never throws. Text that is not `<index>/<total>` comes back as `{ ok: false, error }`.

***

### planFixes()

```ts
function planFixes(findings, files): PlannedChange[];
```

Works out what applying the findings' fixes would change, without touching anything: the caller
shows the difference, then writes it. Idempotent: text already present is not appended again.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `findings` | readonly [`DoctorFinding`](#doctorfinding)[] | Findings from [diagnose](#diagnose). |
| `files` | `Readonly`\<`Record`\<`string`, `string` \| `undefined`\>\> | The current content of every file a fix may touch (absent means it does not exist). |

#### Returns

[`PlannedChange`](#plannedchange)[]

One change per file that would differ.

#### Example

```ts
import { readFileSync } from "node:fs"
import { diagnose, planFixes } from "repo-contract/affected"

const gitignore = readFileSync(".gitignore", "utf8")
const report = diagnose({ gitignore, vitestConfigs: [], workflows: [], hooksInstalled: true, starExportFiles: [] })
for (const change of planFixes(report.findings, { ".gitignore": gitignore })) console.log(change.file)
```

#### Remarks

Never throws; it reads the findings and the file contents it is given and writes nothing.

***

### planMutationShards()

```ts
function planMutationShards(files, options?): MutationPlan;
```

Plans a sharded mutation run of every file the Stryker config mutates. Files are split
heaviest first onto the lightest shard, so the shards finish at about the same time. By default
the weight is the file's bytes. With `options.costs` from the last report it is the measured
cost, and a file the report does not know, such as one added since, weighs its bytes at the
measured files' cost per byte. When the measured files hold no bytes, it weighs the mean of
their costs. The shard count still comes from bytes. The same files give the same plan in any
order.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `files` | readonly [`MutatedFile`](#mutatedfile)[] | the mutated files and their sizes; each path once. |
| `options?` | \{ `costs?`: `Readonly`\<`Record`\<`string`, `number`\>\>; \} | how to weigh the files. |
| `options.costs?` | `Readonly`\<`Record`\<`string`, `number`\>\> | each file's cost in the last run, from [getMeasuredFileCosts](#getmeasuredfilecosts). |

#### Returns

[`MutationPlan`](#mutationplan)

the count, the split and the matrix. No files gives a count of 0 and an empty matrix.

#### Throws

If a path is empty or listed twice, or a size is not a whole number of at least 0.

#### Example

```ts
import { planMutationShards } from "repo-contract/affected"

const { count, matrix } = planMutationShards([
  { path: "src/a.ts", bytes: 12_000 },
  { path: "src/b.ts", bytes: 3_400 },
])
```

***

### planShards()

```ts
function planShards(input): ShardPlan;
```

Splits mutation targets across shards: heaviest first onto the lightest shard, so the shards
finish at about the same time. The same targets and timings always give the same plan.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | [`ShardPlanInput`](#shardplaninput) | The targets, their recorded timings, and a shard count or a time budget. |

#### Returns

[`ShardPlan`](#shardplan)

The plan.

#### Throws

If a count or budget is not a positive number.

#### Example

```ts
import { planShards } from "repo-contract/affected"

const plan = planShards({
  targets: ["src/a.ts", "src/b.ts", "src/c.ts"],
  timingsMs: { "src/a.ts": 120_000, "src/b.ts": 30_000 },
  targetMinutes: 2,
})
```

***

### readContractConfig()

```ts
function readContractConfig(manifest): 
  | {
  config: ContractConfig;
}
  | {
  error: string;
};
```

Reads `"contract".affected` from a parsed package.json, through `parseAffectedConfig`. Falls back
to the legacy `"repo-contract".affected` when the new key is absent. When both are present, the
new key wins and the legacy block is not read, so a broken legacy block cannot fail a migrated
repository; `doctor` warns about it. A `"contract"` key that is not an object belongs to another
tool and is skipped like an absent one.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `manifest` | `unknown` | the parsed package.json, or `undefined` when there is none. |

#### Returns

  \| \{
  `config`: [`ContractConfig`](#contractconfig);
\}
  \| \{
  `error`: `string`;
\}

the settings, or a one-line description of what is wrong, naming the key it read.

#### Example

```ts
import { readFileSync } from "node:fs"
import { readContractConfig } from "repo-contract/affected"

const read = readContractConfig(JSON.parse(readFileSync("package.json", "utf8")))
if ("error" in read) throw new Error(read.error)
const { affected } = read.config
```

***

### readWorkspaces()

```ts
function readWorkspaces(files): WorkspaceRead;
```

Reads a monorepo's workspaces from its files. It is pure: the caller lists and reads the files,
so the library touches neither the disk nor the environment. Give it the text of the root
`package.json`, of `pnpm-workspace.yaml` when there is one, and of every other `package.json`,
under their paths relative to the root. Any lock file may be listed with any text, to show which
package manager the repository uses.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `files` | `Readonly`\<`Record`\<`string`, `string`\>\> | Relative path to file text. |

#### Returns

[`WorkspaceRead`](#workspaceread)

The layout, or what is wrong with the files and how to fix it.

#### Example

```ts
import { readWorkspaces } from "repo-contract/affected"

const read = readWorkspaces({
  "package.json": JSON.stringify({ name: "root", workspaces: ["packages/*"] }),
  "packages/a/package.json": JSON.stringify({ name: "a" }),
})
if (!read.ok) throw new Error(read.error)
console.log(read.layout.workspaces.map((workspace) => workspace.name))
```

***

### renderWorkspaceSummary()

```ts
function renderWorkspaceSummary(summary): string;
```

Renders the combined summary as one line per workspace, then a total.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `summary` | [`WorkspaceRunSummary`](#workspacerunsummary) | The result of [runWorkspaceContracts](#runworkspacecontracts). |

#### Returns

`string`

The text, without a trailing newline.

#### Example

```ts
import { renderWorkspaceSummary } from "repo-contract/affected"

console.log(renderWorkspaceSummary({ passed: true, workspaces: {}, skipped: [] }))
```

#### Remarks

Never throws; it only formats the summary it is given.

***

### resolveCacheMode()

```ts
function resolveCacheMode(input): {
  mode: CacheMode;
  reason: string;
};
```

Decides the cache mode of a run. A full run is always cold (the cache is neither read nor
written), so a release can never be satisfied by an earlier result. Otherwise the command line
wins over `REPO_CONTRACT_CACHE` (`off`, `ro` or `rw`), which wins over the default: off when `CI`
is set, read-write otherwise. A cache restored in CI (one shared across branches, say) can hold a
planted entry at the right key, and replaying it would pass a check that never ran; opt in only
with a cache scoped to trusted branches.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | \{ `env`: `Readonly`\<`Record`\<`string`, `string` \| `undefined`\>\>; `flag?`: [`CacheMode`](#cachemode-1); `scope`: [`RunScope`](#runscope); \} | The run's scope, the environment as data, and any mode given on the command line. |
| `input.env` | `Readonly`\<`Record`\<`string`, `string` \| `undefined`\>\> | The environment, as data. |
| `input.flag?` | [`CacheMode`](#cachemode-1) | A mode given on the command line. |
| `input.scope` | [`RunScope`](#runscope) | The run's scope. |

#### Returns

```ts
{
  mode: CacheMode;
  reason: string;
}
```

The mode and why.

##### mode

```ts
readonly mode: CacheMode;
```

##### reason

```ts
readonly reason: string;
```

#### Throws

If `REPO_CONTRACT_CACHE` is not one of off, ro, rw.

#### Example

```ts
import { resolveCacheMode } from "repo-contract/affected"

const { mode, reason } = resolveCacheMode({ scope: "affected", env: process.env })
console.log(`cache ${mode}: ${reason}`)
```

***

### resolveFailFast()

```ts
function resolveFailFast(input): boolean;
```

Decides whether a run stops spending time on expensive checks once a cheap one has failed. It is
off unless asked for, in CI and locally, so a run reports every problem by default. It is never
on for a release, which always runs everything.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | \{ `env`: `Readonly`\<`Record`\<`string`, `string` \| `undefined`\>\>; `flag?`: `boolean`; \} | The explicit flag and the environment. |
| `input.env` | `Readonly`\<`Record`\<`string`, `string` \| `undefined`\>\> | The environment variables to read; this function reads no ambient state. |
| `input.flag?` | `boolean` | `--fail-fast` (true) or `--no-fail-fast` (false), if given. |

#### Returns

`boolean`

Whether to pass `failFast: true` to the run.

#### Example

```ts
import { parseFailFastArgs, resolveFailFast } from "repo-contract/affected"

const { failFast: flag } = parseFailFastArgs(process.argv.slice(2))
const failFast = resolveFailFast({ flag, env: process.env })
```

#### Remarks

Never throws; it only reads the flag and the environment it is given.

***

### resolveMutants()

```ts
function resolveMutants(report): 
  | {
  mutants: readonly ResolvedMutant[];
  ok: true;
}
  | {
  error: string;
  ok: false;
};
```

Reads every mutant of a Stryker JSON report (schema version 1 or 2).

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `report` | `unknown` | the parsed report. |

#### Returns

  \| \{
  `mutants`: readonly [`ResolvedMutant`](#resolvedmutant)[];
  `ok`: `true`;
\}
  \| \{
  `error`: `string`;
  `ok`: `false`;
\}

the mutants in file then report order, or why the report cannot be read.

#### Example

```ts
import { readFileSync } from "node:fs"
import { getMutationExceptionId, resolveMutants } from "repo-contract/affected"

const resolved = resolveMutants(JSON.parse(readFileSync("reports/mutation/mutation.json", "utf8")))
if (!resolved.ok) throw new Error(resolved.error)
const survivors = resolved.mutants.filter((mutant) => mutant.status === "Survived")
for (const mutant of survivors) console.log(getMutationExceptionId(mutant))
```

#### Remarks

Never throws. A report that is not an object with a `files` object, or has a malformed file entry, comes back as `{ ok: false, error }`.

***

### resolveScope()

```ts
function resolveScope(input): ScopeDecision;
```

Decides whether a run validates the affected part of the tree or all of it. A release is always
full, and `CI_FULL` forces full over anything else. Otherwise an explicit request wins, then
`REPO_CONTRACT_SCOPE`, then the CI event. In CI, a pull request compares with its base; every
other event, and a CI system with no pull request, validates everything. A local run compares
with its base branch.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | [`ResolveScopeInput`](#resolvescopeinput) | The request and the environment, as data. |

#### Returns

[`ScopeDecision`](#scopedecision)

The scope and why.

#### Throws

If `REPO_CONTRACT_SCOPE` is not one of the three choices.

#### Example

```ts
import { resolveScope } from "repo-contract/affected"

const { scope, reason } = resolveScope({ requested: "auto", env: process.env })
console.log(`Running the ${scope} scope: ${reason}`)
```

***

### runWorkspaceContracts()

```ts
function runWorkspaceContracts(input): Promise<WorkspaceRunSummary>;
```

Runs one contract per workspace, one after another in layout order, and combines the verdicts
into one summary. A workspace whose contract throws is recorded as failed and the rest still
run. With `changedFiles`, only the affected workspaces run.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | [`RunWorkspaceContractsInput`](#runworkspacecontractsinput) | The layout, the changed files and the function that runs one workspace. |

#### Returns

`Promise`\<[`WorkspaceRunSummary`](#workspacerunsummary)\>

The combined summary.

#### Example

```ts
import { readWorkspaces, renderWorkspaceSummary, runWorkspaceContracts } from "repo-contract/affected"

const read = readWorkspaces({
  "package.json": JSON.stringify({ workspaces: ["packages/*"] }),
  "packages/a/package.json": JSON.stringify({ name: "a" }),
})
if (!read.ok) throw new Error(read.error)
const summary = await runWorkspaceContracts({
  layout: read.layout,
  run: () => Promise.resolve({ passed: true, checks: {} }),
})
console.log(renderWorkspaceSummary(summary))
```

***

### unpackArtifacts()

```ts
function unpackArtifacts(value): UnpackResult;
```

Unpacks a cached set of files, trusting nothing. The shape, every path and every checksum are
checked. Any problem refuses the whole set: a cache miss, never a partial restore.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `value` | `unknown` | What the cache returned. |

#### Returns

[`UnpackResult`](#unpackresult)

The files with their content, or why the set cannot be used.

#### Example

```ts
import { readFileSync } from "node:fs"
import { unpackArtifacts } from "repo-contract/affected"

const unpacked = unpackArtifacts(JSON.parse(readFileSync("artifacts.json", "utf8")))
if (!unpacked.ok) throw new Error(unpacked.error)
for (const file of unpacked.files) console.log(file.path, file.content.byteLength)
```

#### Remarks

Never throws. A set that fails any check comes back as `{ ok: false, error }`.
