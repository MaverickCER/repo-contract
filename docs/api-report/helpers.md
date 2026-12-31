# helpers

Governed exceptions: let a check waive one finding when a named record justifies it, without
weakening the check. A record names its `{ group, category }`, and this barrel resolves that to
a policy (exact, then glob, then default) and checks the record's fields against it.

The barrel also ships the v2 record every registry shares, its vocabulary of eight exception
types and three methods, and the read-reconcile-write sequence. The check stays in charge of
what a finding is, of each finding's identity and of which types it accepts. This is the
mechanism `scripts/suppression-governance/` built for `disable-comments.json` (specs/exceptions.md),
extracted for any check; specs/exceptions.md has the
boundary.

Published **Stable** (see `VERSIONING.md` and
specs/surface.md). From `1.0` a new export is
a minor release and a changed signature or behavior is a major one. While the package is `0.x`,
the release tooling deflates a new export to a patch.

Published under its `./helpers` subpath, independent of the root and `./presets` barrels.

## Interfaces

### ConformanceHarness

The test functions the suite registers its cases with. Pass those of your test framework.

#### Properties

##### describe

```ts
readonly describe: (name, body) => void;
```

Groups the cases under a name.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `name` | `string` |
| `body` | () => `void` |

###### Returns

`void`

##### expect

```ts
readonly expect: ConformanceExpect;
```

Asserts on a value.

##### it

```ts
readonly it: (name, body) => void;
```

Registers one case.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `name` | `string` |
| `body` | () => `Promise`\<`void`\> |

###### Returns

`void`

***

### DiscoveredSuppression

One suppression found in source, before it is reconciled with the registry: it has no id yet.

#### Properties

##### content

```ts
readonly content: string;
```

The canonical comment text.

##### domain

```ts
readonly domain: string;
```

The tool the directive belongs to, such as `eslint` or `typescript`.

##### file

```ts
readonly file: string;
```

The file, relative to the repository root.

##### line

```ts
readonly line: number;
```

The 1-based line of the directive comment.

##### reason

```ts
readonly reason: string;
```

The reason written after the directive, or `""`.

##### rule

```ts
readonly rule: readonly string[];
```

The rules the directive covers.

***

### ExceptionCategoryGroup

One classification group's policy. `default` is the group's fallback for any `category` with
no exact or glob match in `rules`. Omit `default` to fall through to the caller's
`globalDefault`. `resolveExceptionPolicy` documents the full precedence: exact, glob, group
default, global default. Each key of `rules` is an exact `category` string or a glob pattern.
An exact match always wins, so a glob never shadows a more specific exact entry.

#### Properties

##### default?

```ts
readonly default?: ExceptionPolicy;
```

This group's fallback policy when `category` matches neither an exact nor a glob key in `rules`. Falls through to the caller's `globalDefault` when omitted.

##### rules?

```ts
readonly rules?: Readonly<Record<string, ExceptionPolicy>>;
```

Keyed by exact `category` string or glob pattern. A literal `"*"` key is rejected by `validateExceptionPolicyConfig`: see that function's doc comment for why.

***

### ExceptionClassification

One classification a record is evaluated against: only `{ group, category }`, with no
consumer vocabulary such as `domain`, `rule`, `severity` or `exceptionType`. A consumer maps its
concepts onto this shape at the call site. For example, `suppression-governance` passes
`{ group: record.domain, category: rule }` per suppressed rule. `security-socket` passes
`{ group: "socket", category: normalizedSeverity }`. The core uses `group` and `category` only
as lookup keys into an `ExceptionPolicyConfig`.

#### Properties

##### category

```ts
readonly category: string;
```

The `rules` key (exact or glob-matched) this classification resolves against within `group`.

##### group

```ts
readonly group: string;
```

The top-level key this classification resolves against in an `ExceptionPolicyConfig`.

***

### ExceptionDeterminant

One record's resolved policy verdict, and (for `"insufficient"`) which required fields are
still empty. There is no batch or matched-vs-unmatched shape. Matching a finding to a record
stays with each check, which reconciles its findings against its registry via
`reconcileExceptions`.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-trecord"></a> `TRecord` |

#### Properties

##### missing

```ts
readonly missing: readonly string[];
```

Every required field (by name) still empty on `record`, in the resolved policy's `requirements` order. Always `[]` for `"forbidden"`/`"permitted"`.

##### record

```ts
readonly record: TRecord;
```

The record this determinant was computed for, returned verbatim.

##### verdict

```ts
readonly verdict: ExceptionVerdict;
```

`"forbidden"`: never permitted. `"insufficient"`: exception-eligible, but `missing` is non-empty. `"permitted"`: every required field is filled in (or the resolved policy was `"allowed"`).

***

### ExceptionInventory

What `repo-contract exceptions --json` prints. It decides nothing.

#### Properties

##### errors

```ts
readonly errors: readonly ExceptionRegistryError[];
```

The registry files that could not be read.

##### expired

```ts
readonly expired: number;
```

Expired records across every registry.

##### incomplete

```ts
readonly incomplete: number;
```

Incomplete records across every registry.

##### legacy

```ts
readonly legacy: number;
```

Legacy records across every registry.

##### registries

```ts
readonly registries: readonly ExceptionRegistrySummary[];
```

One summary per registry that was read.

##### schemaVersion

```ts
readonly schemaVersion: 1;
```

The shape of this report; always `1`.

##### total

```ts
readonly total: number;
```

Records across every registry.

***

### ExceptionReconciliation

The outcome of reconciling one run's findings against one exception registry.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-tfinding"></a> `TFinding` |
| <a id="type-parameter-trecord-1"></a> `TRecord` |

#### Properties

##### activeRecords

```ts
readonly activeRecords: readonly TRecord[];
```

Every record to persist as live: matched records verbatim, plus one fresh `createStub` per unmatched finding. Never contains a stale record.

##### matchedPairs

```ts
readonly matchedPairs: readonly {
  finding: TFinding;
  record: TRecord;
}[];
```

Each finding paired with the existing record it matched, in `findings` order.

##### newStubIds

```ts
readonly newStubIds: readonly string[];
```

The ids of the stubs created this run: a subset of `activeRecords`' ids.

##### staleRecords

```ts
readonly staleRecords: readonly TRecord[];
```

Existing records whose id matched no finding this run. They are surfaced for the policy to fail on and **never removed** here: retiring one is an explicit human edit.

***

### ExceptionRecordCore

The three fields every exception record in `.repo-contract/exceptions/*.json` carries, whatever
the owning check. A registry adds its typed fields on top; this is the shared core the
generic machinery (`reconcileExceptions`, `serializeExceptionRegistry`,
`validateExceptionRegistry` in `exception-record.ts`) relies on.

#### Properties

##### id

```ts
readonly id: string;
```

The check-namespaced semantic identity of the finding this record waives (e.g. `"suppression:eslint:no-console:src/foo.ts:<module>"`). Equals the finding id; a record whose id matches no current finding is stale. Never derived from prose.

##### justification

```ts
readonly justification: string;
```

The one human-authored field: why this guardrail is deliberately bypassed, and what was checked to confirm the finding is real. `""` in a freshly scaffolded stub (the policy, not the validator, rejects a blank/placeholder value).

##### version

```ts
readonly version: number;
```

Record-schema version.

***

### ExceptionRecordEvaluation

One record to evaluate, with everything `evaluateExceptionRecord` needs to judge it.
`evaluateExceptionRecord` and `evaluateExceptionRecords` share it, so the five-field shape is
declared once.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-trecord-2"></a> `TRecord` |

#### Properties

##### classifications

```ts
readonly classifications: readonly [ExceptionClassification, ExceptionClassification];
```

Every classification this record is subject to; the strictest resolved policy across all of them wins.

##### config

```ts
readonly config: ExceptionPolicyConfig;
```

The exception policy configuration to resolve `classifications` against.

##### getFieldValue

```ts
readonly getFieldValue: (record, requirement) => string;
```

Resolves one named required field's current string value on `record`.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `record` | `TRecord` |
| `requirement` | `string` |

###### Returns

`string`

##### globalDefault

```ts
readonly globalDefault: ExceptionPolicy;
```

The policy to fall back to for any classification whose `group` has no entry in `config` at all.

##### record

```ts
readonly record: TRecord;
```

The record to evaluate.

***

### ExceptionRegistryContents

One registry file's records, named by its file name without `.json`.

#### Properties

##### name

```ts
readonly name: string;
```

The registry's file name without `.json`.

##### records

```ts
readonly records: readonly unknown[];
```

The registry's `exceptions` array, as parsed and not validated.

***

### ExceptionRegistryError

A registry file that could not be read or has no `exceptions` array.

#### Properties

##### error

```ts
readonly error: string;
```

Why the file was not read: an error code or a shape, never the file's content.

##### name

```ts
readonly name: string;
```

The registry's file name without `.json`.

***

### ExceptionRegistrySchema

A per-registry validator plugged into [validateExceptionRegistry](#validateexceptionregistry). It owns one registry's
record shape beyond the core every `.repo-contract/exceptions/*.json` record shares.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-trecord-3"></a> `TRecord` *extends* \{ `id`: `string`; \} |

#### Properties

##### metadataKeys

```ts
readonly metadataKeys: readonly string[];
```

Every own key a record may carry beyond `id`, `version` and `justification`. Any other key fails validation.

##### namespace

```ts
readonly namespace: string;
```

The mandatory `id` prefix, such as `"mutation:"`. A record outside it fails validation; it is never called stale.

##### validateRecord

```ts
readonly validateRecord: (options) => TRecord | undefined;
```

Validates the registry's own fields and rebuilds the typed record from scratch.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | \{ `core`: [`ExceptionRecordCore`](#exceptionrecordcore); `errors`: `string`[]; `index`: `number`; `raw`: `Readonly`\<`Record`\<`string`, `unknown`\>\>; \} | The arguments, as one object. |
| `options.core` | [`ExceptionRecordCore`](#exceptionrecordcore) | the validated `id`, `version` and `justification`. |
| `options.errors` | `string`[] | collects one message per problem. |
| `options.index` | `number` | the record's index, for messages. |
| `options.raw` | `Readonly`\<`Record`\<`string`, `unknown`\>\> | the untrusted parsed object. |

###### Returns

`TRecord` \| `undefined`

the rebuilt record, or `undefined` when a field is invalid.

***

### ExceptionRegistrySummary

One registry's counts.

#### Properties

##### byType

```ts
readonly byType: Readonly<Record<string, number>>;
```

Records per `exceptionType`; a record without one counts as `"(untyped)"`.

##### expired

```ts
readonly expired: number;
```

Records whose `expires` is before today.

##### incomplete

```ts
readonly incomplete: number;
```

Records with a blank `justification`, or a blank v2 field on a `version: 2` record.

##### legacy

```ts
readonly legacy: number;
```

Records still `version: 1`.

##### name

```ts
readonly name: string;
```

The registry's file name without `.json`.

##### total

```ts
readonly total: number;
```

How many records the registry holds.

***

### ExceptionScanCapabilities

The file system and registry access the scan needs. The caller supplies it, so the scan itself touches no file.

#### Properties

##### holdRegistry?

```ts
readonly holdRegistry?: (registryPath) => Promise<ExceptionRegistryHold>;
```

Holds a registry from before the scan reads it until after it writes it, so a record another command changes at
the same time is never overwritten ([holdExceptionRegistry](#holdexceptionregistry)). Optional: without it the scan reads and
writes with no hold.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `registryPath` | `string` | the repository-relative registry path. |

###### Returns

`Promise`\<[`ExceptionRegistryHold`](#exceptionregistryhold)\>

the hold, or why the registry could not be held.

##### loadRegistry

```ts
readonly loadRegistry: <T>(registryPath, schema) => Promise<
  | {
  ok: true;
  records: readonly T[];
}
  | {
  errors: readonly string[];
  ok: false;
}>;
```

Reads and validates an exception registry. A missing file is an empty registry.

###### Type Parameters

| Type Parameter |
| ------ |
| `T` |

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `registryPath` | `string` | the repository-relative registry path. |
| `schema` | [`StandardSchemaV1`](index/README.md#standardschemav1)\<`unknown`, readonly `T`[]\> | the schema the records must satisfy. |

###### Returns

`Promise`\<
  \| \{
  `ok`: `true`;
  `records`: readonly `T`[];
\}
  \| \{
  `errors`: readonly `string`[];
  `ok`: `false`;
\}\>

the records, or the errors that made the registry unusable.

##### readDirectory

```ts
readonly readDirectory: ReadSourceDirectory;
```

Lists one repository-relative directory.

##### readFile

```ts
readonly readFile: (file) => Promise<string>;
```

Reads one repository-relative file as text.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `file` | `string` | a repository-relative path. |

###### Returns

`Promise`\<`string`\>

the file's text.
Reads one repository-relative file as text; the promise rejects if it cannot.

##### writeRegistry

```ts
readonly writeRegistry: (registryPath, records) => Promise<
  | {
  ok: true;
}
  | {
  error: string;
  ok: false;
}>;
```

Writes a registry, creating its folder. It leaves the file alone when the text is unchanged.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `registryPath` | `string` | the repository-relative registry path. |
| `records` | readonly (`Record`\<`string`, `unknown`\> & \{ `id`: `string`; \})[] | the records to write. |

###### Returns

`Promise`\<
  \| \{
  `ok`: `true`;
\}
  \| \{
  `error`: `string`;
  `ok`: `false`;
\}\>

whether the write worked, and why not.

***

### ExceptionV2Fields

The fields of a `version: 2` record. Each is `""` on a fresh stub until a person writes it.

#### Properties

##### attempted

```ts
readonly attempted: string;
```

What was tried before breaking the rule.

##### constraint

```ts
readonly constraint: string;
```

The limit that stops the rule being met.

##### expires

```ts
readonly expires: string;
```

`YYYY-MM-DD`, or `""` for none. The key must be present.

##### residualRisk

```ts
readonly residualRisk: string;
```

The risk that remains.

##### revisitWhen

```ts
readonly revisitWhen: string;
```

The event or date that should prompt a second look.

##### ruleBroken

```ts
readonly ruleBroken: string;
```

The rule the exception breaks.

##### whyPreferable

```ts
readonly whyPreferable: string;
```

Why breaking the rule is better than the alternatives.

***

### ExclusiveCacheStore

A cache store that can also create a file only when none exists. That one atomic step is what
decides who owns a lease: of any number of callers racing for one path, exactly one gets `true`.

#### Extends

- [`FileCacheStore`](#filecachestore)

#### Properties

##### list

```ts
readonly list: (prefix) => Promise<readonly string[]>;
```

Lists every file whose store-relative path starts with the prefix, sorted.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `prefix` | `string` |

###### Returns

`Promise`\<readonly `string`[]\>

###### Inherited from

[`FileCacheStore`](#filecachestore).[`list`](#list-1)

##### read

```ts
readonly read: (relativePath) => Promise<string | undefined>;
```

Reads a file by its store-relative path; resolves to `undefined` if there is none.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `relativePath` | `string` |

###### Returns

`Promise`\<`string` \| `undefined`\>

###### Inherited from

[`FileCacheStore`](#filecachestore).[`read`](#read-1)

##### remove

```ts
readonly remove: (relativePath) => Promise<void>;
```

Deletes a file; one that is already gone is not an error.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `relativePath` | `string` |

###### Returns

`Promise`\<`void`\>

###### Inherited from

[`FileCacheStore`](#filecachestore).[`remove`](#remove-1)

##### write

```ts
readonly write: (relativePath, text) => Promise<void>;
```

Writes atomically: a reader sees the old content or the new, never part of either.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `relativePath` | `string` |
| `text` | `string` |

###### Returns

`Promise`\<`void`\>

###### Inherited from

[`FileCacheStore`](#filecachestore).[`write`](#write-1)

##### writeIfAbsent

```ts
readonly writeIfAbsent: (relativePath, text) => Promise<boolean>;
```

Writes the text only if nothing is at the path, whole and atomically.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `relativePath` | `string` |
| `text` | `string` |

###### Returns

`Promise`\<`boolean`\>

`true` when this call created the file, `false` when one was already there.

***

### FileCacheStore

A directory used as a cache store: paths are relative and slash-separated, each maps to a file.
Structurally the same as `CacheStore` from `repo-contract/affected`, so it can be passed to
`createCache` there; declared here because the two published barrels stay independent.

#### Extended by

- [`ExclusiveCacheStore`](#exclusivecachestore)

#### Properties

##### list

```ts
readonly list: (prefix) => Promise<readonly string[]>;
```

Lists every file whose store-relative path starts with the prefix, sorted.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `prefix` | `string` |

###### Returns

`Promise`\<readonly `string`[]\>

##### read

```ts
readonly read: (relativePath) => Promise<string | undefined>;
```

Reads a file by its store-relative path; resolves to `undefined` if there is none.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `relativePath` | `string` |

###### Returns

`Promise`\<`string` \| `undefined`\>

##### remove

```ts
readonly remove: (relativePath) => Promise<void>;
```

Deletes a file; one that is already gone is not an error.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `relativePath` | `string` |

###### Returns

`Promise`\<`void`\>

##### write

```ts
readonly write: (relativePath, text) => Promise<void>;
```

Writes atomically: a reader sees the old content or the new, never part of either.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `relativePath` | `string` |
| `text` | `string` |

###### Returns

`Promise`\<`void`\>

***

### Lease

A lease this caller holds.

#### Properties

##### generation

```ts
readonly generation: number;
```

Which claim this is for that name: 1 for the first, one more each time an expired lease is taken over.

##### name

```ts
readonly name: string;
```

What it guards.

##### release

```ts
readonly release: () => Promise<void>;
```

Gives the lease up so the next claimant need not wait for the expiry. Does nothing if it was taken over.

###### Returns

`Promise`\<`void`\>

##### renew

```ts
readonly renew: () => Promise<boolean>;
```

Pushes the expiry a full TTL past now.

###### Returns

`Promise`\<`boolean`\>

`false` when another claimant has taken the lease over, so this holder must stop.

***

### LeaseRequest

What [claimLease](#claimlease) needs to know.

#### Properties

##### getNow

```ts
readonly getNow: () => number;
```

The clock, in milliseconds since the epoch, such as `Date.now`. The caller supplies it so tests can move time.

###### Returns

`number`

##### name

```ts
readonly name: string;
```

What the lease guards, such as `mutation-shard-3` or `cache-fill-abc`. One segment, no slash.

##### owner

```ts
readonly owner: string;
```

Who holds it. Give each process or machine its own value, such as a host name and pid.

##### ttlMs

```ts
readonly ttlMs: number;
```

How long the lease lasts without a renewal, in milliseconds.

***

### NetworkCapabilityFinding

One prohibited or unverifiable capability found in one source file. It is reported whether or
not an exception record backs it. `id` is the key a record must carry to waive it.

#### Properties

##### capability

```ts
readonly capability: NetworkCapabilityKind;
```

Which capability this is.

##### column

```ts
readonly column: number;
```

The 1-based column of the offending syntax.

##### detail

```ts
readonly detail: string;
```

What was found and why it is prohibited.

##### file

```ts
readonly file: string;
```

The offending file, relative to the repository root.

##### id

```ts
readonly id: string;
```

`security-network:<capability>:<file>:<line>:<column>`.

##### line

```ts
readonly line: number;
```

The 1-based line of the offending syntax.

***

### NetworkExceptionRecord

One row of the network exception registry.

#### Extends

- [`SecurityExceptionFields`](#securityexceptionfields)

#### Properties

##### alternatives

```ts
readonly alternatives: string;
```

The alternatives that were considered.

###### Inherited from

[`SecurityExceptionFields`](#securityexceptionfields).[`alternatives`](#alternatives-1)

##### capability

```ts
readonly capability: NetworkCapabilityKind;
```

Which capability the record waives.

##### column

```ts
readonly column: number;
```

The 1-based column it waives.

##### exceptionType

```ts
readonly exceptionType: 
  | ""
  | "dev-only-not-shipped"
  | "validated-false-positive"
  | "accepted-risk"
  | "compensating-control"
  | "tooling-limitation"
  | "scheduled-remediation"
  | "platform-or-vendor-constraint"
  | "required-for-package-to-exist";
```

Why the exception is legitimate; `""` on a fresh stub.

###### Inherited from

[`SecurityExceptionFields`](#securityexceptionfields).[`exceptionType`](#exceptiontype-1)

##### file

```ts
readonly file: string;
```

The file it waives.

##### id

```ts
readonly id: string;
```

Must equal `deriveNetworkExceptionId` of the record's own fields.

##### justification

```ts
readonly justification: string;
```

Why this capability is deliberately permitted, and that the finding is real.

##### line

```ts
readonly line: number;
```

The 1-based line it waives.

##### method

```ts
readonly method: 
  | ""
  | "mechanical-reverification"
  | "independent-human-review"
  | "policy-rule";
```

How the claim was substantiated; `""` on a fresh stub.

###### Inherited from

[`SecurityExceptionFields`](#securityexceptionfields).[`method`](#method-1)

##### remediation

```ts
readonly remediation: string;
```

What would remove the need for the exception.

###### Inherited from

[`SecurityExceptionFields`](#securityexceptionfields).[`remediation`](#remediation-1)

##### version

```ts
readonly version: 1;
```

The registry format.

***

### NetworkScanEvidence

The network scan's full evidence. `activeExceptions` holds the live record for each finding, by
finding id, so the two sets of ids are equal. `staleExceptions` are records whose finding is
gone. `registryError` is set, and reconciling skipped, when the registry could not be read,
reconciled or written.

#### Properties

##### activeExceptions

```ts
readonly activeExceptions: Readonly<Record<string, NetworkExceptionRecord>>;
```

The live record for each finding, by finding id.

##### filesScanned

```ts
readonly filesScanned: number;
```

How many files the scan read.

##### findings

```ts
readonly findings: readonly NetworkCapabilityFinding[];
```

Every finding, none filtered.

##### registryError?

```ts
readonly registryError?: readonly string[];
```

Why the registry could not be used, when it could not.

##### registryPath

```ts
readonly registryPath: string;
```

The registry file, relative to the repository root.

##### scaffoldedIds

```ts
readonly scaffoldedIds: readonly string[];
```

The ids of the blank records this run added.

##### staleExceptions

```ts
readonly staleExceptions: readonly NetworkExceptionRecord[];
```

Records whose finding is gone.

***

### PersistedExceptionRegistry

A registry after a batch of findings was reconciled against it and written back.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-trecord-4"></a> `TRecord` |

#### Properties

##### activeRecords

```ts
readonly activeRecords: readonly TRecord[];
```

The records that match a finding of this run.

##### newStubIds

```ts
readonly newStubIds: readonly string[];
```

The ids of the blank stubs added for new findings.

##### staleRecords

```ts
readonly staleRecords: readonly TRecord[];
```

The records no finding matches; kept so the policy can fail on them.

***

### RepoContractLogs

**`Beta`**

Where the log of a check lives, and what is written to it. No function throws.

#### Properties

##### begin

```ts
readonly begin: () => void;
```

**`Beta`**

Removes the `.log` files of an earlier run and starts empty.

###### Returns

`void`

##### count

```ts
readonly count: () => number;
```

**`Beta`**

How many logs exist this run.

###### Returns

`number`

the count.

##### directory

```ts
readonly directory: string;
```

**`Beta`**

The folder the logs are in, relative to the repository root.

##### flush

```ts
readonly flush: () => Promise<void>;
```

**`Beta`**

Waits for every write asked for so far.

###### Returns

`Promise`\<`void`\>

a promise that settles once they have finished; it never rejects.

##### getHasLogs

```ts
readonly getHasLogs: (checkId) => boolean;
```

**`Beta`**

Whether a log for a check has been written this run.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `checkId` | `string` | the check. |

###### Returns

`boolean`

`true` when its log exists.

##### insertVerdict

```ts
readonly insertVerdict: (options) => void;
```

**`Beta`**

Puts a verdict at the top of a check's log, replacing one already there. With the `"failing"` mode, a passing
check's log is removed instead.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | \{ `checkId`: `string`; `label`: `string`; `passed`: `boolean`; `rationale`: `string`; \} | The arguments, as one object. |
| `options.checkId` | `string` | the check. |
| `options.label` | `string` | what to call the result, for example `FAIL (advisory)`. |
| `options.passed` | `boolean` | whether the check passed. |
| `options.rationale` | `string` | the verdict's whole reason. |

###### Returns

`void`

##### saveEvidence

```ts
readonly saveEvidence: (checkId, evidence) => void;
```

**`Beta`**

Writes (or overwrites) a check's log with its evidence.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `checkId` | `string` |
| `evidence` | [`CheckEvidence`](index/README.md#checkevidence) |

###### Returns

`void`

***

### RepoContractLogsFileSystem

**`Beta`**

The file operations the logs use; each defaults to its `node:fs/promises` counterpart. For
tests, or a non-`node:fs` environment.

#### Properties

##### createExclusiveFile?

```ts
readonly createExclusiveFile?: (file, text) => Promise<void>;
```

**`Beta`**

Creates a new file with the text, rejecting with code `EEXIST` when anything is already at the path. The store
holds the folder with it, from `begin()` to `flush()`, so two runs never mix their logs. Without it, a custom
`fs` writes with no hold.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `file` | `string` |
| `text` | `string` |

###### Returns

`Promise`\<`void`\>

##### listEntries

```ts
readonly listEntries: (folder) => Promise<readonly string[]>;
```

**`Beta`**

Lists the names of the entries in a folder.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `folder` | `string` |

###### Returns

`Promise`\<readonly `string`[]\>

##### makeDirectory

```ts
readonly makeDirectory: (folder) => Promise<void>;
```

**`Beta`**

Creates the folder, and any missing parents, if it does not exist.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `folder` | `string` |

###### Returns

`Promise`\<`void`\>

##### readFile

```ts
readonly readFile: (file) => Promise<string>;
```

**`Beta`**

Reads a file as text.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `file` | `string` |

###### Returns

`Promise`\<`string`\>

##### removeFile

```ts
readonly removeFile: (file) => Promise<void>;
```

**`Beta`**

Removes a file; a file that is already gone is not an error.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `file` | `string` |

###### Returns

`Promise`\<`void`\>

##### writeFile

```ts
readonly writeFile: (file, text) => Promise<void>;
```

**`Beta`**

Writes (or overwrites) a file with the text.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `file` | `string` |
| `text` | `string` |

###### Returns

`Promise`\<`void`\>

***

### RepoContractLogsOptions

**`Beta`**

Where and how logs are written.

#### Properties

##### cwd?

```ts
readonly cwd?: string;
```

**`Beta`**

The repository root the folder is resolved against. Defaults to the current working directory.

###### Default Value

```ts
the current working directory
```

##### directory?

```ts
readonly directory?: string;
```

**`Beta`**

The folder, relative to `cwd`. Defaults to `reports/contract/logs`.

###### Default Value

`"reports/contract/logs"`

##### fs?

```ts
readonly fs?: Partial<RepoContractLogsFileSystem>;
```

**`Beta`**

Overrides how files are read and written. A store with its own file operations is not shared with other hooks: wire its `saveEvidence` and `insertVerdict` yourself.
Defaults to Node's `node:fs/promises` for every operation, in a store shared by every hook that writes to the same folder.
A key that is not one of the five file operations is refused with a `TypeError`, so a misspelled or 0.16 name
(`mkdir`, `readdir`, `rm`) never falls back to the real disk.

###### Default Value

`node:fs/promises`, in a store shared by every hook on the same folder

##### mode?

```ts
readonly mode?: RepoContractLogMode;
```

**`Beta`**

Which logs to keep. Defaults to `"failing"`: a log for a check that passed is removed once its verdict is known.

###### Default Value

`"failing"`

##### onProblem?

```ts
readonly onProblem?: (message) => void;
```

**`Beta`**

Told once, with the reason, the first time a log cannot be written. Defaults to ignoring it.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `message` | `string` |

###### Returns

`void`

###### Default Value

`undefined` (problems are ignored)

***

### S3CacheStoreOptions

What [createS3CacheStore](#creates3cachestore) needs.

#### Properties

##### client

```ts
readonly client: S3ObjectClient;
```

The app's client for the bucket.

##### prefix?

```ts
readonly prefix?: string;
```

A folder inside the bucket, ending in `/`, that holds every entry. Several stores can share a
bucket under different prefixes.

###### Default Value

`""`, the bucket's root.

***

### S3ObjectClient

The four calls the S3 cache store makes. Wrap your SDK's client (`@aws-sdk/client-s3`, an R2
binding, MinIO) in this shape; the library takes no dependency on any of them. Every call may
reject, and a rejection reaches the cache's caller.

#### Properties

##### delete

```ts
readonly delete: (key) => Promise<void>;
```

Deletes an object; one that is already gone is not an error.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `key` | `string` |

###### Returns

`Promise`\<`void`\>

##### get

```ts
readonly get: (key) => Promise<string | undefined>;
```

Reads an object.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `key` | `string` |

###### Returns

`Promise`\<`string` \| `undefined`\>

Its text, or `undefined` when there is no such object.

##### list

```ts
readonly list: (prefix) => Promise<readonly string[]>;
```

Lists the keys that start with the prefix, across every page of the listing.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `prefix` | `string` |

###### Returns

`Promise`\<readonly `string`[]\>

The full keys, in any order.

##### put

```ts
readonly put: (key, body, options) => Promise<boolean>;
```

Writes an object whole. With `ifNoneMatch: "*"`, send the `If-None-Match: *` header, so the
service stores it only when no object has that key.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `key` | `string` |
| `body` | `string` |
| `options` | \{ `ifNoneMatch?`: `"*"`; \} |
| `options.ifNoneMatch?` | `"*"` |

###### Returns

`Promise`\<`boolean`\>

`true` when the object was stored, `false` when the condition failed because the key exists (HTTP 412 or 409).

***

### SecurityExceptionFields

The four fields a security-family record adds. Each is `""` on a fresh stub.

#### Extended by

- [`NetworkExceptionRecord`](#networkexceptionrecord)

#### Properties

##### alternatives

```ts
readonly alternatives: string;
```

The alternatives that were considered.

##### exceptionType

```ts
readonly exceptionType: 
  | ""
  | "dev-only-not-shipped"
  | "validated-false-positive"
  | "accepted-risk"
  | "compensating-control"
  | "tooling-limitation"
  | "scheduled-remediation"
  | "platform-or-vendor-constraint"
  | "required-for-package-to-exist";
```

Why the exception is legitimate; `""` on a fresh stub.

##### method

```ts
readonly method: 
  | ""
  | "mechanical-reverification"
  | "independent-human-review"
  | "policy-rule";
```

How the claim was substantiated; `""` on a fresh stub.

##### remediation

```ts
readonly remediation: string;
```

What would remove the need for the exception.

***

### SecurityNetworkScanInput

What [scanSecurityNetwork](#scansecuritynetwork) needs.

#### Properties

##### capabilities

```ts
readonly capabilities: ExceptionScanCapabilities;
```

File and registry access.

##### registryPath

```ts
readonly registryPath: string;
```

The repository-relative path of the exception registry.

##### sources

```ts
readonly sources: readonly string[];
```

The repository-relative folders to scan.

##### ts

```ts
readonly ts: __module;
```

The TypeScript compiler API, from the project being scanned.

***

### SourceDirectoryEntry

One entry of a directory listing, as the source walker needs it. A symbolic link is `"other"`, so the walker never follows it.

#### Properties

##### kind

```ts
readonly kind: "file" | "other" | "directory";
```

What the entry is. Only `"directory"` is walked into and only `"file"` is listed.

##### name

```ts
readonly name: string;
```

The entry's name, without its directory.

***

### SuppressionExceptionRecord

One row of disable-comments.json: the on-disk exception record shape. `id`/`version`/
`justification` are the core every `.repo-contract/exceptions/*.json` registry shares;
`category`/`domain`/`file`/`line`/`rule`/`verificationMethod` are this registry's typed
metadata. `id` must equal `deriveSuppressionId({ domain, rule, file, line })`: a hand-edited
record cannot lie about which finding it waives.

`justification` is the one human-authored prose field. It says why this guardrail is
deliberately bypassed for an approved architectural reason and what alternatives were
considered. It also says what was checked to confirm the finding is real.
`category`/`verificationMethod` are hand-authored closed enumerations (see
`SUPPRESSION_CATEGORIES`/`VERIFICATION_METHODS`). A freshly-scaffolded stub starts with all
three at their empty value. Whether an empty value satisfies policy is
checks/suppression-governance.ts's concern, not the validator's.

#### Properties

##### category

```ts
readonly category: 
  | ""
  | "equivalent-mutant"
  | "unreachable-invariant"
  | "platform-limitation"
  | "tooling-limit"
  | "rule-not-applicable"
  | "intentional-deviation";
```

Why the suppression exists; `""` on a fresh stub.

##### domain

```ts
readonly domain: string;
```

The tool the directive silences.

##### file

```ts
readonly file: string;
```

The repository-relative path of the file.

##### id

```ts
readonly id: string;
```

Must equal the id derived from `domain`, `rule`, `file` and `line`.

##### justification

```ts
readonly justification: string;
```

Why the suppression is acceptable, written by a person; `""` on a fresh stub.

##### line

```ts
readonly line: number;
```

The 1-based line of the directive.

##### rule

```ts
readonly rule: readonly string[];
```

The rules the directive names.

##### verificationMethod

```ts
readonly verificationMethod: 
  | ""
  | "mutation-run"
  | "existing-test-suite"
  | "differential-testing"
  | "static-reasoning"
  | "untestable";
```

How the finding was confirmed to be real; `""` on a fresh stub.

##### version

```ts
readonly version: 1;
```

The record format; always `1`.

***

### SuppressionFinding

One suppression directive discovered in governed source: a raw *finding*, emitted whether or
not it is governed by an exception record. `id` is this finding's check-namespaced semantic
identity and the exact key an exception record must carry to waive it.

`id` = `suppression:<domain>:<rule.join(",")>:<file>:<line>` (see `deriveSuppressionId`). The
line is deliberately *in* the identity. Moving a suppressed directive to a new line makes its
old record go stale and scaffolds a fresh blank stub at the new line. Both fail the build until
a human carries the justification across. No move detection is attempted. An automated
registry silently transferring justification between locations is the bypass specs/exceptions.md forbids.

`content` is the canonicalized directive comment. `reason` is the text a recognizer
(recognizers.ts) mechanically extracts from it: everything after the domain keywords and rule
list. Both are evidence for a reviewer and for the `stryker`-domain `"reason"` policy
requirement. Neither is stored on the record, which holds only what a human authors plus the
structured identity fields.

#### Properties

##### content

```ts
readonly content: string;
```

The directive comment, canonicalized.

##### domain

```ts
readonly domain: string;
```

The tool the directive silences, such as `typescript` or `eslint`.

##### file

```ts
readonly file: string;
```

The repository-relative path of the file.

##### id

```ts
readonly id: string;
```

The finding's identity: `suppression:<domain>:<rules>:<file>:<line>`.

##### line

```ts
readonly line: number;
```

The 1-based line of the directive.

##### reason

```ts
readonly reason: string;
```

The text after the domain keywords and rule list; `""` when the comment gives none.

##### rule

```ts
readonly rule: readonly string[];
```

The rules the directive names.

***

### SuppressionScanInput

What [scanSuppressions](#scansuppressions) needs.

#### Properties

##### capabilities

```ts
readonly capabilities: ExceptionScanCapabilities;
```

File and registry access.

##### registryPath

```ts
readonly registryPath: string;
```

The repository-relative path of the exception registry.

##### sources

```ts
readonly sources: readonly string[];
```

The repository-relative folders to scan. `"."` is the whole repository.

##### ts

```ts
readonly ts: __module;
```

The TypeScript compiler API, from the project being scanned.

***

### VersionedExceptionRecord

A record of either version. A registry can migrate one record at a time.

#### Properties

##### id

```ts
readonly id: string;
```

The record's id, including its namespace prefix.

##### version

```ts
readonly version: 1 | 2;
```

The record's format: `1` is legacy, `2` carries the v2 fields.

## Type Aliases

### ConformanceExpect

```ts
type ConformanceExpect = (value) => {
  rejects: {
     toThrow: () => Promise<void>;
  };
  toBe: (expected) => void;
  toEqual: (expected) => void;
};
```

The part of a test framework's `expect` the suite uses. Vitest's `expect` fits.

#### Parameters

| Parameter | Type |
| ------ | ------ |
| `value` | `unknown` |

#### Returns

```ts
{
  rejects: {
     toThrow: () => Promise<void>;
  };
  toBe: (expected) => void;
  toEqual: (expected) => void;
}
```

##### rejects

```ts
readonly rejects: {
  toThrow: () => Promise<void>;
};
```

###### rejects.toThrow

```ts
readonly toThrow: () => Promise<void>;
```

###### Returns

`Promise`\<`void`\>

##### toBe

```ts
readonly toBe: (expected) => void;
```

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `expected` | `unknown` |

###### Returns

`void`

##### toEqual

```ts
readonly toEqual: (expected) => void;
```

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `expected` | `unknown` |

###### Returns

`void`

***

### ExceptionMethod

```ts
type ExceptionMethod = typeof EXCEPTION_METHODS[number];
```

One of the [EXCEPTION\_METHODS](#exception_methods): how an exception's claim was substantiated.

***

### ExceptionPolicy

```ts
type ExceptionPolicy = 
  | {
  mode: "forbidden";
}
  | {
  mode: "allowed";
}
  | {
  mode: "exception";
  requirements: readonly string[];
};
```

A resolved decision for one `{ group, category }` classification. `"forbidden"`: never
permitted, whatever the fields hold. `"allowed"`: permitted unconditionally; no field is
required. `"exception"`: permitted once every field named in `requirements` is a non-empty
(post-`.trim()`) string on the record (see `evaluateExceptionRecord`).

It names fields instead of setting a numeric threshold. Generic filler entries satisfy a plain
count without the work the count was meant to prove. A named field can be reviewed against a
specific question. `scripts/suppression-governance/policy-config.ts`'s `SuppressionPolicy` uses
the same design for the disable-comment domain this type generalizes.

***

### ExceptionPolicyConfig

```ts
type ExceptionPolicyConfig = Readonly<Record<string, ExceptionCategoryGroup>>;
```

A full exception-policy configuration, keyed by classification `group` (e.g. a tool name, or a
suppression domain). Names such as "domain", "rule", "severity" and "exceptionType" belong to
each consumer. The core sees them only as `{ group, category }` (see `ExceptionClassification`).

***

### ExceptionRegistryHold

```ts
type ExceptionRegistryHold = 
  | {
  ok: true;
  release: () => Promise<void>;
}
  | {
  error: string;
  ok: false;
};
```

A registry held by this process: call `release` once its write is done.

***

### ExceptionRegistryRecord

```ts
type ExceptionRegistryRecord = 
  | {
  id: string;
}
  | Readonly<Record<string, unknown>> & {
  id: string;
};
```

One record a registry write accepts: any object with a string `id`. The union admits a record typed with an
`interface` (which has no index signature) and an object literal with extra keys (which a bare `{ id }` type
would refuse as excess properties).

***

### ExceptionRegistryUpdate

```ts
type ExceptionRegistryUpdate = 
  | readonly ExceptionRegistryRecord[]
  | undefined;
```

The records `update` asks to write, or `undefined` to leave the registry as it is.

***

### ExceptionType

```ts
type ExceptionType = typeof EXCEPTION_TYPES[number];
```

One of the [EXCEPTION\_TYPES](#exception_types): the kind of reason a security-family record gives for its exception.

***

### ExceptionVerdict

```ts
type ExceptionVerdict = "forbidden" | "insufficient" | "permitted";
```

A resolved judgment about one record, once its `ExceptionPolicy` has been checked against its
field values. See `ExceptionDeterminant`.

***

### NetworkCapabilityKind

```ts
type NetworkCapabilityKind = 
  | "restricted-module-import"
  | "restricted-named-import"
  | "restricted-global-usage"
  | "dynamic-import-non-literal-specifier";
```

What kind of prohibited or unverifiable capability a finding is.

***

### PersistExceptionRegistryResult

```ts
type PersistExceptionRegistryResult<TRecord> = 
  | {
  ok: true;
  registry: PersistedExceptionRegistry<TRecord>;
}
  | {
  ok: false;
  rationale: string;
};
```

The reconciled registry, or the rationale a check fails with when it cannot be read or written.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-trecord-5"></a> `TRecord` |

***

### ReadSourceDirectory

```ts
type ReadSourceDirectory = (directory) => Promise<readonly SourceDirectoryEntry[]>;
```

Lists one directory. The walker passes repository-relative POSIX paths, `"."` for the root, and
the caller resolves them against the real root.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `directory` | `string` | the repository-relative directory to list. |

#### Returns

`Promise`\<readonly [`SourceDirectoryEntry`](#sourcedirectoryentry)[]\>

its entries, in any order. A directory that does not exist lists as empty.

***

### RepoContractLogMode

```ts
type RepoContractLogMode = "all" | "failing" | "off";
```

**`Beta`**

Which logs are kept: every check's, only the checks that did not pass, or none.

***

### SuppressionGovernanceEvidence

```ts
type SuppressionGovernanceEvidence = 
  | {
  activeExceptions: Readonly<Record<string, SuppressionExceptionRecord>>;
  findings: readonly SuppressionFinding[];
  ok: true;
  registryPath: string;
  scaffoldedIds: readonly string[];
  staleExceptions: readonly SuppressionExceptionRecord[];
}
  | {
  error: string;
  ok: false;
  registryValidationErrors?: readonly string[];
};
```

Printed as JSON to stdout by scripts/suppression-governance/check.ts for repo-contract's
`output: { format: "json" }` to parse, and read (never re-derived) by
checks/suppression-governance.ts's policy and checks/mutation.ts's Stryker suppression gate.

`ok: false` means the script itself could not complete its work. That is a
tool-infrastructure/integrity failure. It is distinct from "reconciliation succeeded and found
suppressions the policy will go on to reject". The causes are a source file that couldn't be
read, or a pre-existing registry that failed validation (left on disk untouched). They also
include a `deriveId` collision (two indistinguishable directives), or a reconciled registry
that could not be written.

On `ok: true`, `findings` is every raw directive discovered (nothing filtered).
`activeExceptions` is the reconciled live record for each finding, keyed by finding id.
`set(findings.map(id))` equals `set(keys(activeExceptions))` exactly (the policy asserts this
bijection). `staleExceptions` is every prior record whose id matched no finding this run. Those
are surfaced for the policy to fail on, never removed here. `scaffoldedIds` is the subset of
`activeExceptions` keys that were freshly stubbed this run (blank `justification`).

***

### TypeScriptApi

```ts
type TypeScriptApi = typeof TypeScript;
```

The TypeScript compiler API, passed in by the caller so this package never imports it at run time.

***

### UpdateExceptionRegistryResult

```ts
type UpdateExceptionRegistryResult = 
  | {
  ok: true;
  written: boolean;
}
  | {
  errors: readonly string[];
  ok: false;
  stage: "hold" | "load" | "write";
};
```

What [updateExceptionRegistry](#updateexceptionregistry) did. `stage` says which step stopped it.

## Variables

### EXCEPTION\_METHODS

```ts
const EXCEPTION_METHODS: readonly ["mechanical-reverification", "independent-human-review", "policy-rule"];
```

How an exception's claim was substantiated. `validated-false-positive` needs `mechanical-reverification`.

#### Example

```ts
import { EXCEPTION_METHODS } from "repo-contract/helpers"

const needsRerun = EXCEPTION_METHODS.includes("mechanical-reverification")
```

***

### EXCEPTION\_REGISTRY\_DIRECTORY

```ts
const EXCEPTION_REGISTRY_DIRECTORY: ".repo-contract/exceptions" = ".repo-contract/exceptions";
```

Where a repository keeps its exception registries.

#### Example

```ts
import { EXCEPTION_REGISTRY_DIRECTORY, readExceptionRegistries } from "repo-contract/helpers"

const { registries } = await readExceptionRegistries(EXCEPTION_REGISTRY_DIRECTORY)
```

***

### EXCEPTION\_TYPES

```ts
const EXCEPTION_TYPES: readonly ["validated-false-positive", "accepted-risk", "compensating-control", "tooling-limitation", "scheduled-remediation", "platform-or-vendor-constraint", "required-for-package-to-exist", "dev-only-not-shipped"];
```

Why an exception is legitimate. A check may accept only some of them.
`required-for-package-to-exist` and `dev-only-not-shipped` came from internal-package-contract;
consumer registries already use them.

#### Example

```ts
import { EXCEPTION_TYPES, type ExceptionType } from "repo-contract/helpers"

const isType = (value: string): value is ExceptionType =>
  (EXCEPTION_TYPES as readonly string[]).includes(value)
```

***

### EXCEPTION\_V2\_FIELD\_KEYS

```ts
const EXCEPTION_V2_FIELD_KEYS: readonly ["ruleBroken", "attempted", "constraint", "whyPreferable", "residualRisk", "revisitWhen"];
```

The six text fields a `version: 2` record adds. With `expires`, they make an exception auditable.

#### Example

```ts
import { EXCEPTION_V2_FIELD_KEYS } from "repo-contract/helpers"

const blank = Object.fromEntries(EXCEPTION_V2_FIELD_KEYS.map((key) => [key, ""]))
```

***

### LEGACY\_FIELD\_VALUE

```ts
const LEGACY_FIELD_VALUE: "(legacy version 1 record)" = "(legacy version 1 record)";
```

What a `version: 1` record answers for a v2 field it never had. Non-empty, so the record still passes.

#### Example

```ts
import { LEGACY_FIELD_VALUE, getRecordFieldValue } from "repo-contract/helpers"

const legacy = getRecordFieldValue({ id: "waiver:a", version: 1 }, "ruleBroken") === LEGACY_FIELD_VALUE
```

***

### REGISTRY\_HOLD\_WAIT\_MS

```ts
const REGISTRY_HOLD_WAIT_MS: 30000 = 30_000;
```

How long [holdExceptionRegistry](#holdexceptionregistry) waits for another holder by default, in milliseconds.

***

### REPO\_CONTRACT\_LOG\_DIRECTORY

```ts
const REPO_CONTRACT_LOG_DIRECTORY: string;
```

**`Beta`**

The default folder, relative to the repository root.

#### Example

```ts
import { REPO_CONTRACT_LOG_DIRECTORY } from "repo-contract/helpers"

console.log(`Logs are in ${REPO_CONTRACT_LOG_DIRECTORY}`)
```

***

### REPO\_CONTRACT\_LOG\_EVIDENCE\_MARKER

```ts
const REPO_CONTRACT_LOG_EVIDENCE_MARKER: "=== evidence ===" = "=== evidence ===";
```

**`Beta`**

Starts the part of a log that is the check's evidence, so the verdict above it can be rewritten alone.

#### Example

```ts
import { REPO_CONTRACT_LOG_EVIDENCE_MARKER } from "repo-contract/helpers"

// Everything from the marker on is the check's evidence; what is above it is the verdict.
const evidenceAt = (log: string): number => log.indexOf(REPO_CONTRACT_LOG_EVIDENCE_MARKER)
```

***

### SECURITY\_EXCEPTION\_FIELD\_KEYS

```ts
const SECURITY_EXCEPTION_FIELD_KEYS: readonly ["alternatives", "remediation", "method", "exceptionType"];
```

The [SecurityExceptionFields](#securityexceptionfields) keys, in canonical order, for a schema's `metadataKeys`.

#### Example

```ts
import { SECURITY_EXCEPTION_FIELD_KEYS } from "repo-contract/helpers"

const metadataKeys = [...SECURITY_EXCEPTION_FIELD_KEYS]
```

## Functions

### claimLease()

```ts
function claimLease(store, request): Promise<Lease | undefined>;
```

Tries to take a lease on shared work, such as a mutation shard or a cache fill, so that live
machines never do it twice and a crashed machine's work is picked up once its lease expires.

Ownership comes from the store's exclusive write. Each claim is a new file, numbered one past the
latest. When two claimants race, even for a lease that just expired, only one create succeeds.
A holder that outlives its TTL without renewing loses the lease to the next claimant.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `store` | [`ExclusiveCacheStore`](#exclusivecachestore) | A store with exclusive writes, shared by every claimant (a shared directory or an object store). |
| `request` | [`LeaseRequest`](#leaserequest) | The lease's name, the claimant, the TTL and the clock. |

#### Returns

`Promise`\<[`Lease`](#lease) \| `undefined`\>

The lease, or `undefined` when another claimant holds it and it has not expired.

#### Throws

If `ttlMs` is not a positive number.

#### Throws

If the name holds a slash or an unsafe character.

#### Example

```ts
import { claimLease, createFileExclusiveStore } from "repo-contract/helpers"

const store = createFileExclusiveStore("shared/leases")
const lease = await claimLease(store, {
  name: "mutation-shard-3",
  owner: "runner-7",
  ttlMs: 10 * 60_000,
  getNow: Date.now,
})
if (lease !== undefined) {
  // ...do the shard, calling lease.renew() before the TTL runs out...
  await lease.release()
}
```

***

### createEmptyV2Fields()

```ts
function createEmptyV2Fields(): ExceptionV2Fields;
```

Returns the six v2 text fields and `expires`, all blank, for a new stub.

#### Returns

[`ExceptionV2Fields`](#exceptionv2fields)

every v2 field blank: what a new stub starts with.

#### Example

```ts
import { createEmptyV2Fields } from "repo-contract/helpers"

const stub = { id: "waiver:a", version: 2, justification: "", ...createEmptyV2Fields() }
```

#### Remarks

Never throws.

***

### createEvidenceLogHandler()

```ts
function createEvidenceLogHandler(options?): (checkId, evidence) => void;
```

**`Beta`**

The `onEvidence` hook that saves each check's raw output to its log. Creating it removes the logs of an
earlier run.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`RepoContractLogsOptions`](#repocontractlogsoptions) | where and how to write. |

#### Returns

the hook to pass as `onEvidence`.

(`checkId`, `evidence`) => `void`

#### Example

```ts
import { spawn } from "node:child_process"
import { defineRepoContract, runRepoContract } from "repo-contract"
import { createEvidenceLogHandler, createVerdictLogHandler } from "repo-contract/helpers"
import { createTypecheckCheck } from "repo-contract/presets"

const contract = defineRepoContract({ spawn, env: process.env, checks: { typecheck: createTypecheckCheck() } })
await runRepoContract(contract, {
  onEvidence: createEvidenceLogHandler(),
  onVerdict: createVerdictLogHandler(),
})
```

#### Remarks

Throws only when `fs` has a key that is not a file operation, such as the 0.16 name `mkdir`; what it returns
never throws. A write that fails is passed once to `onProblem`.

#### Throws

when `options.fs` has a key other than `makeDirectory`, `listEntries`, `readFile`,
`removeFile` or `writeFile`; for `mkdir`, `readdir` and `rm` the message names the new name.

***

### createExceptionRegistryStandardSchema()

```ts
function createExceptionRegistryStandardSchema<TRecord>(schema): StandardSchemaV1<unknown, readonly TRecord[]>;
```

Wraps [validateExceptionRegistry](#validateexceptionregistry) as the Standard Schema `loadExceptionRegistry` takes.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-trecord-6"></a> `TRecord` *extends* \{ `id`: `string`; \} |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `schema` | [`ExceptionRegistrySchema`](#exceptionregistryschema)\<`TRecord`\> | the registry's schema. |

#### Returns

[`StandardSchemaV1`](index/README.md#standardschemav1)\<`unknown`, readonly `TRecord`[]\>

a Standard Schema whose output is the validated records.

#### Example

```ts
import { createExceptionRegistryStandardSchema } from "repo-contract/helpers"

interface Waiver {
  readonly id: string
  readonly version: number
  readonly justification: string
  readonly owner: string
}

const schema = createExceptionRegistryStandardSchema<Waiver>({
  namespace: "waiver:",
  metadataKeys: ["owner"],
  validateRecord: ({ core, raw, index, errors }) => {
    if (typeof raw.owner !== "string") {
      errors.push(`exceptions[${index}].owner must be a string.`)
      return undefined
    }
    return { ...core, owner: raw.owner }
  },
})

const result = await schema["~standard"].validate({ exceptions: [] })
if (result.issues !== undefined) console.log(result.issues)
```

#### Remarks

Never throws for a bad registry: each problem comes back as an entry in `issues`. It throws only if your own `validateRecord` does.

***

### createFileCacheStore()

```ts
function createFileCacheStore(directory): FileCacheStore;
```

Stores cache entries as files under a directory. Writes go to a temporary file in the same
directory and are renamed into place, so concurrent writers and readers never see a partial
entry. A directory that does not exist yet is created by the first write.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `directory` | `string` | The directory the store lives in. |

#### Returns

[`FileCacheStore`](#filecachestore)

The store.

#### Example

```ts
import { createCache } from "repo-contract/affected"
import { createFileCacheStore } from "repo-contract/helpers"

const cache = createCache({ store: createFileCacheStore(".repo-contract/cache"), mode: "read-write" })
console.log(await cache.getStats())
```

#### Remarks

Creating the store never throws. Each operation rejects with a `TypeError` for a path that is not a safe relative path, and with an `Error` if the path leads outside the directory through a link.

***

### createFileExclusiveStore()

```ts
function createFileExclusiveStore(directory): ExclusiveCacheStore;
```

Stores entries as files under a directory, with exclusive writes. The text is written whole to a
hidden temporary file, then hard-linked to the path: a link to a path that exists fails, so one
racing caller wins, and no reader sees a partial file. The directory must be on a file system
that supports hard links.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `directory` | `string` | The directory the store lives in. |

#### Returns

[`ExclusiveCacheStore`](#exclusivecachestore)

The store.

#### Example

```ts
import { claimLease, createFileExclusiveStore } from "repo-contract/helpers"

const store = createFileExclusiveStore(".repo-contract/leases")
const lease = await claimLease(store, { name: "shard-1", owner: "a", ttlMs: 60_000, getNow: Date.now })
```

***

### createMemoryCacheStore()

```ts
function createMemoryCacheStore(): FileCacheStore;
```

Keeps cache entries in memory under the same contract as `createFileCacheStore`: the same path
rules, sorted listing, and writes that replace a whole value at once. Nothing outlives the
process, so use it in tests or for a run that must leave no files behind.

#### Returns

[`FileCacheStore`](#filecachestore)

The store.

#### Example

```ts
import { createCache } from "repo-contract/affected"
import { createMemoryCacheStore } from "repo-contract/helpers"

const cache = createCache({ store: createMemoryCacheStore(), mode: "read-write" })
console.log(await cache.getStats())
```

#### Remarks

Creating the store never throws. Each operation rejects with a `TypeError` for a path that is not a safe relative path.

***

### createMemoryExclusiveStore()

```ts
function createMemoryExclusiveStore(): ExclusiveCacheStore;
```

Keeps entries in memory, with exclusive writes. Callers racing through `writeIfAbsent` are
served one after another, so exactly one creates a path. Plain `write` is not serialized with
them, so give a lease path to `writeIfAbsent` only.

#### Returns

[`ExclusiveCacheStore`](#exclusivecachestore)

The store.

#### Example

```ts
import { claimLease, createMemoryExclusiveStore } from "repo-contract/helpers"

const store = createMemoryExclusiveStore()
const lease = await claimLease(store, { name: "shard-1", owner: "a", ttlMs: 60_000, getNow: Date.now })
```

#### Remarks

Creating the store never throws. Each operation rejects with a `TypeError` for a path that is not a safe relative path.

***

### createRepoContractLogs()

```ts
function createRepoContractLogs(options?): RepoContractLogs;
```

**`Beta`**

The logs for one folder. The same options give the same logs, so a hook created here and another created
elsewhere agree on which files exist.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`RepoContractLogsOptions`](#repocontractlogsoptions) | where and how to write. |

#### Returns

[`RepoContractLogs`](#repocontractlogs)

the log store.

#### Example

```ts
import { createRepoContractLogs } from "repo-contract/helpers"

const logs = createRepoContractLogs({ mode: "all", onProblem: (message) => console.warn(message) })
logs.begin()
```

#### Remarks

Throws only when `fs` has a key that is not a file operation, such as the 0.16 name `mkdir`; what it returns
never throws. A write that fails is passed once to `onProblem`.

#### Throws

when `options.fs` has a key other than `makeDirectory`, `listEntries`, `readFile`,
`removeFile` or `writeFile`; for `mkdir`, `readdir` and `rm` the message names the new name.

***

### createReportFolderStep()

```ts
function createReportFolderStep(reportFile): (context) => Promise<void>;
```

**`Beta`**

Makes a check's `prepare` step that creates the folder its tool writes a report into. Many tools do not create it,
so without this the check fails on a fresh clone, where an ignored `reports/` does not exist yet.

The step never rejects. When the folder cannot be created, the tool cannot write its report either, and its own
message says why. A `cwd` that does not exist stays missing, so the check still fails and names it.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `reportFile` | `string` | The report's path, relative to the check's `cwd`. |

#### Returns

the step to give a check as `prepare`.

(`context`) => `Promise`\<`void`\>

#### Example

```ts
import { createReportFolderStep } from "repo-contract/helpers"
import type { CheckDefinitionConfig } from "repo-contract"

export const myTool: CheckDefinitionConfig = {
  run: ["my-tool", "--output", "reports/my-tool.json"],
  prepare: createReportFolderStep("reports/my-tool.json"),
  policy: ({ result }) => ({
    outcome: result.exitCode === 0 ? "pass" : "fail",
    rationale: `my-tool exited ${String(result.exitCode)}.`,
  }),
}
```

***

### createS3CacheStore()

```ts
function createS3CacheStore(options): ExclusiveCacheStore;
```

A cache store on S3-compatible object storage (S3, R2, MinIO). Opt-in: import it from
`repo-contract/helpers` only when you want a cache shared across machines. The app passes the
client, so the library holds no credentials and reads no environment.

A plain write replaces the object whole, which object storage does atomically. `writeIfAbsent`
sends `If-None-Match: *`, so when two machines race to create one key, the service keeps the
first and tells the second, which is what a lease needs. A store that is only a cache needs
nothing more, because entries are named by what they were computed from.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`S3CacheStoreOptions`](#s3cachestoreoptions) | The client and an optional key prefix. |

#### Returns

[`ExclusiveCacheStore`](#exclusivecachestore)

The store.

#### Throws

If the prefix is not empty and does not end in `/`.

#### Example

```ts
import { createCache } from "repo-contract/affected"
import { createS3CacheStore } from "repo-contract/helpers"
import type { S3ObjectClient } from "repo-contract/helpers"

declare const client: S3ObjectClient // adapts your SDK's client
const store = createS3CacheStore({ client, prefix: "repo-contract/" })
const cache = createCache({ store, mode: "read-write" })
```

***

### createVerdictLogHandler()

```ts
function createVerdictLogHandler(options?): (checkId, result) => void;
```

**`Beta`**

The `onVerdict` hook that puts each check's verdict at the top of its log. With the default `"failing"` mode, the
log of a check that passed is removed.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`RepoContractLogsOptions`](#repocontractlogsoptions) | where and how to write; the same options as [createEvidenceLogHandler](#createevidenceloghandler). |

#### Returns

the hook to pass as `onVerdict`.

(`checkId`, `result`) => `void`

#### Example

```ts
import { spawn } from "node:child_process"
import { defineRepoContract, runRepoContract } from "repo-contract"
import { createEvidenceLogHandler, createVerdictLogHandler } from "repo-contract/helpers"
import { createTypecheckCheck } from "repo-contract/presets"

const contract = defineRepoContract({ spawn, env: process.env, checks: { typecheck: createTypecheckCheck() } })
const options = { directory: "reports/logs" }
await runRepoContract(contract, {
  onEvidence: createEvidenceLogHandler(options),
  onVerdict: createVerdictLogHandler(options),
})
```

#### Remarks

Throws only when `fs` has a key that is not a file operation, such as the 0.16 name `mkdir`; what it returns
never throws. A write that fails is passed once to `onProblem`.

#### Throws

when `options.fs` has a key other than `makeDirectory`, `listEntries`, `readFile`,
`removeFile` or `writeFile`; for `mkdir`, `readdir` and `rm` the message names the new name.

***

### discoverSuppressionsInFile()

```ts
function discoverSuppressionsInFile(
   ts, 
   relativePath, 
   text
): DiscoveredSuppression[];
```

**`Beta`**

Finds every suppression directive in one file. It tokenizes the file with the TypeScript
scanner, never with ESLint, so it can audit a suppression that made ESLint skip a rule.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `ts` | `__module` | the TypeScript compiler API, from the project being scanned. |
| `relativePath` | `string` | the file's repository-relative POSIX path. |
| `text` | `string` | the file's source text. |

#### Returns

[`DiscoveredSuppression`](#discoveredsuppression)[]

every directive found, in source order.

#### Example

```ts
import * as ts from "typescript"
import { discoverSuppressionsInFile } from "repo-contract/helpers"

const found = discoverSuppressionsInFile(ts, "a.ts", "// @ts-expect-error: reason\nconst x: number = ''")
// [{ domain: "typescript", rule: ["@ts-expect-error"], line: 1, ... }]
```

#### Remarks

Never throws for source it cannot parse: the scanner reads any text.

***

### evaluateExceptionRecord()

```ts
function evaluateExceptionRecord<TRecord>(input): ExceptionDeterminant<TRecord>;
```

Evaluates one record against each of its classifications and takes the strictest
(`stricterOf`) resolved policy. A record matching a forbidden classification and an
otherwise-fine one is forbidden overall. `classifications` is a non-empty tuple by type. Zero
classifications would be a caller bug, not a case to guess about at runtime. A required field
counts as satisfied once `getFieldValue(record, requirement).trim()` is non-empty. An empty field
is valid *data* but insufficient for policy, as the `"exception"` mode name implies.
`getFieldValue` may resolve a dotted path (e.g. `"verification.verifiedBy"`) or anything else a
record shape needs. This function never interprets `requirement`; it calls `getFieldValue` and
trims the result.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-trecord-7"></a> `TRecord` |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | [`ExceptionRecordEvaluation`](#exceptionrecordevaluation)\<`TRecord`\> | The record, its classifications, the policy configuration, the global default and the field-value accessor. See `ExceptionRecordEvaluation` for each field. |

#### Returns

[`ExceptionDeterminant`](#exceptiondeterminant)\<`TRecord`\>

The record's verdict, and which required fields (if any) are still missing.

#### Example

```ts
import { evaluateExceptionRecord, getRecordFieldValue } from "repo-contract/helpers"

const config = {
  eslint: {
    default: { mode: "exception", requirements: ["justification"] },
    rules: { "no-console": { mode: "allowed" } },
  },
} as const

const { verdict, missing } = evaluateExceptionRecord({
  record: { id: "suppression:eslint:no-eval:src/a.ts", justification: "" },
  classifications: [{ group: "eslint", category: "no-eval" }],
  config,
  globalDefault: { mode: "forbidden" },
  getFieldValue: getRecordFieldValue,
})
// verdict "insufficient", missing ["justification"]
```

***

### evaluateExceptionRecords()

```ts
function evaluateExceptionRecords<TRecord>(inputs): readonly ExceptionDeterminant<TRecord>[];
```

A thin batch over already-matched `(record, classifications)` pairs:
`inputs.map(evaluateExceptionRecord)`. It saves a caller that evaluates many records against one
`config`, `globalDefault` and `getFieldValue` from writing the `.map`. Matching a record to a
finding stays with each check, which reconciles its findings against its registry. This
function takes already-paired inputs and does no matching.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-trecord-8"></a> `TRecord` |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `inputs` | readonly [`ExceptionRecordEvaluation`](#exceptionrecordevaluation)\<`TRecord`\>[] | Each already-matched record to evaluate, in the shape `evaluateExceptionRecord` takes. |

#### Returns

readonly [`ExceptionDeterminant`](#exceptiondeterminant)\<`TRecord`\>[]

Each input's determinant, in the same order as `inputs`.

#### Example

```ts
import { evaluateExceptionRecords, getRecordFieldValue } from "repo-contract/helpers"

const records = [{ id: "socket:left-pad", justification: "Vendored, reviewed." }]
const results = evaluateExceptionRecords(
  records.map((record) => ({
    record,
    classifications: [{ group: "socket", category: "high" }] as const,
    config: {},
    globalDefault: { mode: "exception", requirements: ["justification"] } as const,
    getFieldValue: getRecordFieldValue,
  })),
)
const blocked = results.filter((result) => result.verdict !== "permitted")
```

***

### evaluateFindingVerdict()

```ts
function evaluateFindingVerdict(options): {
  missing: readonly string[];
  verdict: "forbidden" | "insufficient" | "permitted" | "unmatched";
};
```

Judges one finding against its reconciled record. A missing record is `"unmatched"`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | \{ `classifications`: readonly \[[`ExceptionClassification`](#exceptionclassification), [`ExceptionClassification`](#exceptionclassification)\]; `config`: [`ExceptionPolicyConfig`](#exceptionpolicyconfig); `globalDefault`: [`ExceptionPolicy`](#exceptionpolicy); `record`: `unknown`; \} | The arguments, as one object. |
| `options.classifications` | readonly \[[`ExceptionClassification`](#exceptionclassification), [`ExceptionClassification`](#exceptionclassification)\] | the finding's classifications. |
| `options.config` | [`ExceptionPolicyConfig`](#exceptionpolicyconfig) | the check's policy config. |
| `options.globalDefault` | [`ExceptionPolicy`](#exceptionpolicy) | the check's fallback policy. |
| `options.record` | `unknown` | the finding's record, or `undefined`. |

#### Returns

```ts
{
  missing: readonly string[];
  verdict: "forbidden" | "insufficient" | "permitted" | "unmatched";
}
```

the verdict and the fields still missing.

##### missing

```ts
readonly missing: readonly string[];
```

##### verdict

```ts
readonly verdict: "forbidden" | "insufficient" | "permitted" | "unmatched";
```

#### Example

```ts
import { evaluateFindingVerdict } from "repo-contract/helpers"

const { verdict, missing } = evaluateFindingVerdict({
  record: { id: "socket:left-pad", version: 2, justification: "" },
  classifications: [{ group: "socket", category: "high" }],
  config: {},
  globalDefault: { mode: "exception", requirements: ["justification", "ruleBroken"] },
})
// verdict "insufficient", missing ["justification", "ruleBroken"]
```

#### Remarks

Never throws. A finding with no record gets the verdict `"unmatched"`.

***

### flattenExceptionRecords()

```ts
function flattenExceptionRecords(records): readonly (Record<string, unknown> & {
  id: string;
})[];
```

Widens typed records to the flat shape `writeExceptionRegistry` takes.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `records` | readonly \{ `id`: `string`; \}[] | typed records. |

#### Returns

readonly (`Record`\<`string`, `unknown`\> & \{
  `id`: `string`;
\})[]

the same array, typed as flat records.

#### Example

```ts
import { flattenExceptionRecords, writeExceptionRegistry } from "repo-contract/helpers"

interface Waiver {
  readonly id: string
  readonly justification: string
}
const records: readonly Waiver[] = [{ id: "waiver:a", justification: "Reviewed." }]
await writeExceptionRegistry({ path: "waivers.json", records: flattenExceptionRecords(records) })
```

#### Remarks

Never throws; it returns its argument unchanged.

***

### getHasPath()

```ts
function getHasPath(file): boolean;
```

Whether a path exists, following links. Unlike `existsSync`, which answers `false` for every failure, it answers
`false` only for `ENOENT` and `ENOTDIR` and throws for any other failure, so a path it cannot inspect is never
taken as missing.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `file` | `string` | The path to inspect, relative to the working directory or absolute. |

#### Returns

`boolean`

`true` when the path exists, `false` when it does not.

#### Throws

when the path cannot be inspected, such as `EACCES` on a folder on the way.

#### Example

```ts
import { getHasPath } from "repo-contract/helpers"

console.log(getHasPath("src/index.ts") ? "has src/index.ts" : "no src/index.ts")
```

***

### getIsExpired()

```ts
function getIsExpired(expires, now?): boolean;
```

Tells whether a record's `expires` date has passed. A blank or malformed value never expires.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `expires` | `unknown` | a record's `expires` (`""` never expires), untrusted. |
| `now?` | `Date` | the clock to compare against. |

#### Returns

`boolean`

`true` only for a valid date strictly before `now`'s date.

#### Example

```ts
import { getIsExpired } from "repo-contract/helpers"

getIsExpired("2026-01-31", new Date("2026-02-01T00:00:00Z")) // true
getIsExpired("") // false: no expiry
```

#### Throws

If `expires` is a valid date and `now` is an invalid `Date`. Any other `expires` returns `false` without reading `now`.

***

### getIsLegacyRecord()

```ts
function getIsLegacyRecord(record): boolean;
```

Tells a legacy `version: 1` record from a `version: 2` one.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `record` | \{ `version`: `1` \| `2`; \} | a record of either version. |
| `record.version` | `1` \| `2` | `1` or `2`. |

#### Returns

`boolean`

whether it is a legacy `version: 1` record.

#### Example

```ts
import { getIsLegacyRecord } from "repo-contract/helpers"

const records = [{ id: "waiver:a", version: 1 as const }, { id: "waiver:b", version: 2 as const }]
const toUpgrade = records.filter(getIsLegacyRecord)
```

#### Remarks

Never throws; returns false for any record whose `version` is not `1`.

***

### getIsValidNonEmptyStringField()

```ts
function getIsValidNonEmptyStringField(
   value, 
   at, 
   errors
): value is string;
```

Checks that a field is a non-empty string and records a message when it is not, for a registry's `validateRecord`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `value` | `unknown` | a field value. |
| `at` | `string` | its path, for the message. |
| `errors` | `string`[] | collects `"<at> must be a non-empty string."`. |

#### Returns

`value is string`

whether `value` is a non-empty string.

#### Example

```ts
import { getIsValidNonEmptyStringField } from "repo-contract/helpers"

const errors: string[] = []
const raw: Readonly<Record<string, unknown>> = { owner: "" }
if (getIsValidNonEmptyStringField(raw.owner, "exceptions[0].owner", errors)) console.log(raw.owner)
// errors: ["exceptions[0].owner must be a non-empty string."]
```

#### Remarks

Never throws. A value that is not a non-empty string adds one message to `errors` and returns `false`.

***

### getRecordFieldValue()

```ts
function getRecordFieldValue(record, requirement): string;
```

The `getFieldValue` accessor `evaluateExceptionRecord` takes. A legacy record answers
[LEGACY\_FIELD\_VALUE](#legacy_field_value) for a v2 field.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `record` | `unknown` | a flat record. |
| `requirement` | `string` | the field name. |

#### Returns

`string`

the field's text, or `""`.

#### Example

```ts
import { getRecordFieldValue } from "repo-contract/helpers"

getRecordFieldValue({ id: "waiver:a", justification: "Reviewed." }, "justification") // "Reviewed."
getRecordFieldValue({ id: "waiver:a", version: 1 }, "ruleBroken") // the legacy placeholder
```

#### Remarks

Never throws; returns `""` for a record that is not an object.

***

### hashRequirementFields()

```ts
function hashRequirementFields<TRecord>(
   record, 
   fields, 
   getFieldValue
): string;
```

A deterministic digest of some fields' current values on `record`, via `node:crypto`. It is
pure and synchronous, with no ambient state. Socket.dev has no alert on `node:crypto`. It is
neither `child_process` nor `process.env`, the two capabilities `src/helpers/**` must never
touch (see the `AmbientCapabilities` check). The digest makes a verification *content-bound*
rather than merely attested. A consumer records this hash when a human or a mechanical re-check
approves a record's current prose. Recomputing and comparing it later detects staleness with no
separate tracking: edit any field named in `fields` and the hash stops matching. Each field's
name is bound into the digest with its value, as a `JSON.stringify`'d `[name, value]` pair.
JSON escaping keeps the digest unambiguous whatever characters a name or value holds. Two field
sets whose values concatenate to the same plain text cannot collide.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-trecord-9"></a> `TRecord` |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `record` | `TRecord` | The record to hash fields from. |
| `fields` | readonly `string`[] | Which fields (by name, in this order) to include in the digest: the names `evaluateExceptionRecord` passes to `getFieldValue`. |
| `getFieldValue` | (`record`, `requirement`) => `string` | Resolves one named field's current string value on `record`, like `evaluateExceptionRecord`'s `getFieldValue` option. |

#### Returns

`string`

A hex-encoded SHA-256 digest of `fields`' current values.

#### Example

```ts
import { hashRequirementFields, getRecordFieldValue } from "repo-contract/helpers"

const record = { id: "waiver:1", justification: "Reviewed by security on the 2026-12 audit." }
// Store the digest beside the record; a changed justification no longer matches it.
const digest = hashRequirementFields(record, ["justification"], getRecordFieldValue)
```

***

### holdExceptionRegistry()

```ts
function holdExceptionRegistry(input): Promise<ExceptionRegistryHold>;
```

Holds an exception registry, so that one command at a time reads, changes and writes it. The hold is a
`<path>.lock` file created exclusively and never through a link, holding this process's id, this machine's name and
a random mark. A hold this machine wrote whose process is no longer running is broken and taken; any other hold is
waited for.
Every writer in this package holds the registry from before it reads until after it writes, so two at once
never drop each other's change.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | \{ `path`: `string`; `waitMs?`: `number`; \} | the registry, and how long to wait. |
| `input.path` | `string` | the registry file. Its folder is created when missing. |
| `input.waitMs?` | `number` | how long to wait for another holder; 30 seconds by default. |

#### Returns

`Promise`\<[`ExceptionRegistryHold`](#exceptionregistryhold)\>

a hold whose `release` removes the lock while it still holds this hold's mark, or why the registry
  could not be held.

#### Example

```ts
import { holdExceptionRegistry } from "repo-contract/helpers"

const hold = await holdExceptionRegistry({ path: ".repo-contract/exceptions/waivers.json" })
if (!hold.ok) throw new Error(hold.error)
try {
  // read, change and write the registry
} finally {
  await hold.release()
}
```

#### Remarks

Never throws. Two waiters that both find a dead holder can both take the lock (judgement: rare, needs a crashed
holder, and the registry is then rewritten whole by each, never torn, since every write is a rename).

***

### listSourceFiles()

```ts
function listSourceFiles(readDirectory, roots?): Promise<string[]>;
```

**`Beta`**

Every source file below the given roots that the scans govern. A symbolic link is never
followed, so a walked path cannot leave the repository.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `readDirectory` | [`ReadSourceDirectory`](#readsourcedirectory) | lists a directory; the caller supplies the file system. |
| `roots?` | readonly `string`[] | the repository-relative directories to walk. |

#### Returns

`Promise`\<`string`[]\>

repository-relative POSIX paths, sorted, each listed once.

#### Example

```ts
import { listSourceFiles } from "repo-contract/helpers"

const tree = { ".": [{ name: "a.ts", kind: "file" as const }] }
const files = await listSourceFiles((dir) => Promise.resolve(tree[dir as "."] ?? []), ["."])
// ["a.ts"]
```

#### Remarks

It adds no error of its own. It rejects with whatever `readDirectory` rejects with.

***

### loadAndReconcileExceptionRegistry()

```ts
function loadAndReconcileExceptionRegistry<TFinding, TRecord>(options): Promise<PersistExceptionRegistryResult<TRecord>>;
```

Loads a registry, reconciles findings against it and writes it back, holding the registry throughout
([holdExceptionRegistry](#holdexceptionregistry)), so a record another command changes at the same time is never lost.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-tfinding-1"></a> `TFinding` *extends* \{ `id`: `string`; \} |
| <a id="type-parameter-trecord-10"></a> `TRecord` *extends* \{ `id`: `string`; \} |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | \{ `createStub`: (`finding`, `id`) => `TRecord`; `findings`: readonly `TFinding`[]; `registryPath`: `string`; `registryRelativePath`: `string`; `schema`: [`StandardSchemaV1`](index/README.md#standardschemav1)\<`unknown`, readonly `TRecord`[]\>; \} | The arguments, as one object. |
| `options.createStub` | (`finding`, `id`) => `TRecord` | builds a blank record for a finding. |
| `options.findings` | readonly `TFinding`[] | this run's findings. |
| `options.registryPath` | `string` | the registry's absolute path. |
| `options.registryRelativePath` | `string` | its repository-relative path, for rationales. |
| `options.schema` | [`StandardSchemaV1`](index/README.md#standardschemav1)\<`unknown`, readonly `TRecord`[]\> | validates the file's records. |

#### Returns

`Promise`\<[`PersistExceptionRegistryResult`](#persistexceptionregistryresult)\<`TRecord`\>\>

the reconciled registry, or the rationale to fail with.

#### Example

```ts
import { createExceptionRegistryStandardSchema, loadAndReconcileExceptionRegistry } from "repo-contract/helpers"

interface Waiver {
  readonly id: string
  readonly version: number
  readonly justification: string
  readonly owner: string
}

const schema = createExceptionRegistryStandardSchema<Waiver>({
  namespace: "waiver:",
  metadataKeys: ["owner"],
  validateRecord: ({ core, raw, index, errors }) => {
    if (typeof raw.owner !== "string") {
      errors.push(`exceptions[${index}].owner must be a string.`)
      return undefined
    }
    return { ...core, owner: raw.owner }
  },
})

const findings = [{ id: "waiver:src/a.ts" }]
const result = await loadAndReconcileExceptionRegistry({
  registryPath: "/repo/.repo-contract/exceptions/waivers.json",
  registryRelativePath: ".repo-contract/exceptions/waivers.json",
  schema,
  findings,
  createStub: (_finding, id) => ({ id, version: 2, justification: "", owner: "" }),
})
if (!result.ok) throw new Error(result.rationale)
```

***

### loadExceptionRegistry()

```ts
function loadExceptionRegistry<T>(input): Promise<
  | {
  ok: true;
  records: readonly T[];
}
  | {
  errors: readonly string[];
  ok: false;
}>;
```

Reads and validates one exception registry file from disk: `path -> { "$schema"?: string,
"exceptions": T[] }`, in two independently-validated layers. This function owns only the
envelope. The file exists or is absent (a normal empty-registry state), parses as JSON, and is
an object carrying an `"exceptions"` field. It never inspects what is inside `exceptions`.
`schema` (a `StandardSchemaV1`, hand-written or from a library; see
`src/standard-schema/types.ts`) owns every field-level concern for the caller's record shape.
That is the same "consumer supplies a trusted capability, this package calls it without
owning its internals" relationship `RepoContractConfig.spawn`/`env` already establish (see
`specs/capabilities.md`).

`readFile` defaults to `node:fs/promises`' `readFile`. `src/presets/security-secrets.ts`
already uses it, so this introduces no new filesystem-access surface. A missing file is a normal
"no exceptions recorded yet" state, not an error (`{ ok: true, records: [] }`). That matches
`scripts/suppression-governance/check.ts`'s `loadExistingRegistry` precedent for the same
first-run case. Every other failure returns `{ ok: false, errors }` rather than throwing:
unreadable for another reason, malformed JSON, a missing/malformed envelope, or a schema
validation failure. A bad registry is reported as data for a check's policy to fail on, never an
uncaught exception that crashes the run. The one exception is a throwing or rejecting
`schema.validate()`. That is a bug in the *caller-supplied schema*, not malformed registry data.
It propagates as a rejected `Promise`, as a throwing `output.schema` does in
`src/parsing/parse-output.ts`.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-t"></a> `T` |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | \{ `getIsSymlink?`: (`path`) => `Promise`\<`boolean`\>; `path`: `string`; `readFile?`: (`path`) => `Promise`\<`string`\>; `schema`: [`StandardSchemaV1`](index/README.md#standardschemav1)\<`unknown`, readonly `T`[]\>; \} | Where to read the registry from, the schema that validates its `exceptions` array, and (for tests, or a non-`node:fs` environment) an override for how to read `path`. |
| `input.getIsSymlink?` | (`path`) => `Promise`\<`boolean`\> | Whether `input.path` is a symbolic link. Defaults to `lstat`, with a missing path not a link. A link is refused, never followed: it could lead out of the registry directory. |
| `input.path` | `string` | The registry file's path, passed to `input.readFile` verbatim. |
| `input.readFile?` | (`path`) => `Promise`\<`string`\> | Reads `input.path`'s content. Defaults to opening it without following a link, checking the handle is a regular file, and reading through it, so a link swapped in after the `getIsSymlink` check is still refused. |
| `input.schema` | [`StandardSchemaV1`](index/README.md#standardschemav1)\<`unknown`, readonly `T`[]\> | Validates (and may transform) the envelope's `exceptions` array once the envelope checks pass. |

#### Returns

`Promise`\<
  \| \{
  `ok`: `true`;
  `records`: readonly `T`[];
\}
  \| \{
  `errors`: readonly `string`[];
  `ok`: `false`;
\}\>

Every valid record (`ok: true`), or every problem found reading/parsing/validating the file (`ok: false`).

#### Example

```ts
import { createExceptionRegistryStandardSchema, loadExceptionRegistry } from "repo-contract/helpers"

interface Waiver {
  readonly id: string
  readonly version: number
  readonly justification: string
  readonly owner: string
}

const schema = createExceptionRegistryStandardSchema<Waiver>({
  namespace: "waiver:",
  metadataKeys: ["owner"],
  validateRecord: ({ core, raw, index, errors }) => {
    if (typeof raw.owner !== "string") {
      errors.push(`exceptions[${index}].owner must be a string.`)
      return undefined
    }
    return { ...core, owner: raw.owner }
  },
})

const loaded = await loadExceptionRegistry({ path: ".repo-contract/exceptions/waivers.json", schema })
if (!loaded.ok) throw new Error(loaded.errors.join("\n"))
console.log(`${loaded.records.length} waivers`)
```

***

### readExceptionRegistries()

```ts
function readExceptionRegistries(directory): Promise<{
  errors: readonly ExceptionRegistryError[];
  registries: readonly ExceptionRegistryContents[];
}>;
```

Reads every `*.json` registry in a directory. A file that cannot be read becomes an error row,
never a throw: the check that owns the registry fails on it. A symbolic link is listed as
skipped and never followed, since it could lead out of the directory.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `directory` | `string` | the registry directory, usually [EXCEPTION\_REGISTRY\_DIRECTORY](#exception_registry_directory). |

#### Returns

`Promise`\<\{
  `errors`: readonly [`ExceptionRegistryError`](#exceptionregistryerror)[];
  `registries`: readonly [`ExceptionRegistryContents`](#exceptionregistrycontents)[];
\}\>

the registries in file-name order, and the files that could not be read.

#### Example

```ts
import { readExceptionRegistries, renderExceptionInventory, summarizeExceptionRegistries } from "repo-contract/helpers"

const { registries, errors } = await readExceptionRegistries(".repo-contract/exceptions")
console.log(renderExceptionInventory(summarizeExceptionRegistries(registries, new Date(), errors)))
```

***

### readTextIfPresent()

```ts
function readTextIfPresent(file): Promise<string | undefined>;
```

Reads a UTF-8 text file, or reports that it does not exist. Only `ENOENT` and `ENOTDIR` count as "does not
exist"; a file that is there but cannot be read throws, so it never turns into defaults or a skipped step. Pass it
wherever repo-contract takes a `readFile` capability that returns `undefined` for a missing file.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `file` | `string` | The path to read, relative to the working directory or absolute. |

#### Returns

`Promise`\<`string` \| `undefined`\>

The file's text, or `undefined` when it does not exist.

#### Throws

(as a rejection) when the file exists but cannot be read, such as `EACCES` or `EISDIR`.

#### Example

```ts
import { readTextIfPresent } from "repo-contract/helpers"

const text = await readTextIfPresent(".nvmrc")
console.log(text === undefined ? "no .nvmrc" : `Node ${text.trim()}`)
```

***

### reconcileAndPersistExceptionRegistry()

```ts
function reconcileAndPersistExceptionRegistry<TFinding, TRecord>(options): Promise<PersistExceptionRegistryResult<TRecord>>;
```

Reconciles findings against existing records and writes the registry back: a blank stub for
each new finding, a stale record kept for the policy to fail on.
It writes the `existing` records it is given and holds nothing, so a change another command made after they were
read is overwritten. [loadAndReconcileExceptionRegistry](#loadandreconcileexceptionregistry) reads and writes under one hold; use it unless the
records come from somewhere other than the file.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-tfinding-2"></a> `TFinding` *extends* \{ `id`: `string`; \} |
| <a id="type-parameter-trecord-11"></a> `TRecord` *extends* \{ `id`: `string`; \} |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | \{ `createStub`: (`finding`, `id`) => `TRecord`; `existing`: readonly `TRecord`[]; `findings`: readonly `TFinding`[]; `registryPath`: `string`; `registryRelativePath`: `string`; \} | The arguments, as one object. |
| `options.createStub` | (`finding`, `id`) => `TRecord` | builds a blank record for a finding. |
| `options.existing` | readonly `TRecord`[] | the records already loaded. |
| `options.findings` | readonly `TFinding`[] | this run's findings. |
| `options.registryPath` | `string` | the registry's absolute path. |
| `options.registryRelativePath` | `string` | its repository-relative path, for rationales. |

#### Returns

`Promise`\<[`PersistExceptionRegistryResult`](#persistexceptionregistryresult)\<`TRecord`\>\>

the reconciled registry, or the rationale to fail with.

#### Example

```ts
import { createExceptionRegistryStandardSchema, loadExceptionRegistry, reconcileAndPersistExceptionRegistry } from "repo-contract/helpers"

interface Waiver {
  readonly id: string
  readonly version: number
  readonly justification: string
  readonly owner: string
}

const schema = createExceptionRegistryStandardSchema<Waiver>({
  namespace: "waiver:",
  metadataKeys: ["owner"],
  validateRecord: ({ core, raw, index, errors }) => {
    if (typeof raw.owner !== "string") {
      errors.push(`exceptions[${index}].owner must be a string.`)
      return undefined
    }
    return { ...core, owner: raw.owner }
  },
})

const path = "/repo/.repo-contract/exceptions/waivers.json"
const loaded = await loadExceptionRegistry({ path, schema })
const result = await reconcileAndPersistExceptionRegistry({
  registryPath: path,
  registryRelativePath: ".repo-contract/exceptions/waivers.json",
  existing: loaded.ok ? loaded.records : [],
  findings: [{ id: "waiver:src/a.ts" }],
  createStub: (_finding, id) => ({ id, version: 2, justification: "", owner: "" }),
})
if (result.ok) console.log(result.registry.newStubIds)
```

***

### reconcileExceptions()

```ts
function reconcileExceptions<TFinding, TRecord>(input): 
  | {
  ok: true;
  reconciliation: ExceptionReconciliation<TFinding, TRecord>;
}
  | {
  error: string;
  ok: false;
};
```

Reconciles this run's raw findings against the check's already-loaded, already-validated
exception registry. Pure and add-only: it never mutates a matched record and never removes a
stale one.

`deriveId` must be **injective** over `findings`: every independently-governable finding needs
a distinct id, or the mechanism cannot tell which finding a record's `justification` belongs to.
A collision is returned as `{ ok: false }`, naming both finding indices so the check can point a
developer at them. It is a condition a check must surface: the source holds two identical
directives.

`createStub(finding, id)` is handed the canonical id, and its result's `id` is asserted equal to
it. A `createStub` that derives its identity differently gets a `{ ok: false }` bug report, never
a silently-mismatched record.

Precondition: `existing` has already passed the check's registry validator (unique ids, correct
namespace). This function does not re-validate it.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-tfinding-3"></a> `TFinding` |
| <a id="type-parameter-trecord-12"></a> `TRecord` *extends* \{ `id`: `string`; \} |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | \{ `createStub`: (`finding`, `id`) => `TRecord`; `deriveId`: (`finding`) => `string`; `existing`: readonly `TRecord`[]; `findings`: readonly `TFinding`[]; \} | The already-loaded registry, this run's findings, and the check-owned identity + stub callbacks. |
| `input.createStub` | (`finding`, `id`) => `TRecord` | Builds a fresh record for an unmatched finding; receives the canonical id and must return a record carrying it. |
| `input.deriveId` | (`finding`) => `string` | The finding's check-namespaced semantic id. Must be injective over `findings`. |
| `input.existing` | readonly `TRecord`[] | The validated records currently on disk. |
| `input.findings` | readonly `TFinding`[] | Every raw finding this run produced: nothing filtered. |

#### Returns

  \| \{
  `ok`: `true`;
  `reconciliation`: [`ExceptionReconciliation`](#exceptionreconciliation)\<`TFinding`, `TRecord`\>;
\}
  \| \{
  `error`: `string`;
  `ok`: `false`;
\}

The reconciliation, or the first integrity problem found.

#### Example

```ts
import { reconcileExceptions } from "repo-contract/helpers"

const existing = [{ id: "waiver:a", version: 2, justification: "Reviewed." }]
const reconciled = reconcileExceptions({
  existing,
  findings: [{ file: "a" }, { file: "b" }],
  deriveId: (finding) => `waiver:${finding.file}`,
  createStub: (_finding, id) => ({ id, version: 2, justification: "" }),
})
if (reconciled.ok) console.log(reconciled.reconciliation.newStubIds) // ["waiver:b"]
```

***

### registerCacheStoreConformance()

```ts
function registerCacheStoreConformance(makeStore, harness): void;
```

Registers the contract every cache store must meet: atomic puts, read-your-write, one whole value
left by concurrent writers, sorted prefix listing, removal of an absent key, and refusal of
unsafe keys. Run it against any store you write, with the `describe`, `it` and `expect` of your
test framework.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `makeStore` | () => \| [`FileCacheStore`](#filecachestore) \| `Promise`\<[`FileCacheStore`](#filecachestore)\> | Makes a fresh, empty store for each case. Clean up after the case in your framework's own hooks. |
| `harness` | [`ConformanceHarness`](#conformanceharness) | The test framework's `describe`, `it` and `expect`. |

#### Returns

`void`

#### Example

```ts
import { describe, expect, it } from "vitest"
import { registerCacheStoreConformance, createMemoryCacheStore } from "repo-contract/helpers"

registerCacheStoreConformance(() => createMemoryCacheStore(), { describe, it, expect })
```

#### Remarks

It throws nothing itself. A store that breaks the contract fails the case through your framework's `expect`.

***

### renderExceptionInventory()

```ts
function renderExceptionInventory(inventory): string;
```

Renders an exception inventory as text, starting with a total line. Each registry gets a line with its counts by type and its legacy, expired and incomplete records. Each registry that could not be read comes last.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `inventory` | [`ExceptionInventory`](#exceptioninventory) | what [summarizeExceptionRegistries](#summarizeexceptionregistries) returned. |

#### Returns

`string`

one line per registry under a total line, ending in a newline.

#### Example

```ts
import { renderExceptionInventory, summarizeExceptionRegistries } from "repo-contract/helpers"

const inventory = summarizeExceptionRegistries([{ name: "waivers.json", records: [] }], new Date())
console.log(renderExceptionInventory(inventory))
```

#### Remarks

Never throws; it only formats the inventory it is given.

***

### resolveExceptionPolicy()

```ts
function resolveExceptionPolicy(
   classification, 
   config, 
   globalDefault
): ExceptionPolicy;
```

Resolves the policy one `{ group, category }` classification is subject to. This comment is the
single source of truth for the precedence order. The function generalizes
`scripts/suppression-governance/resolve-policy.ts`'s `resolveRequirement`, which it is meant to
replace:

0. **No entry for `group`** (`config[group] === undefined`) resolves to `globalDefault` before
   `category` is inspected. A blanket `category === "*"` against an unconfigured group also
   returns `globalDefault`, never an empty-array reduce.
1. **Blanket category**: `category === "*"` means every category this group could apply to was
   matched at once. It is not one category literally named `"*"`. It resolves to the strictest
   (`stricterOf`) policy across every entry in `group.rules` plus the group's default (or
   `globalDefault`). It skips the glob matcher. `globMatch("*", pattern)` tests the literal
   string `"*"` against `pattern`, so it does not match a pattern like `"security/*"`. As an
   ordinary pattern match, a blanket match would skip a group's `forbidden` rules and land on
   its more lenient default.
2. **Exact match**: `group.rules[category]`, if present. No glob is consulted once an exact entry
   exists for `category`.
3. **Glob match**: the strictest (`stricterOf`) policy among the `group.rules` keys that match
   `category` as a glob (e.g. `"security/*"` matching `"security/detect-object-injection"`).
4. **Group default**: `group.default`, when `group` has an entry in `config` (whether or not
   that entry defines `default`).
5. **Global default**: `globalDefault`, when `group` has no entry in `config`, or when no exact
   match, glob match or `group.default` applies.

Assumes `config` has already passed `validateExceptionPolicyConfig`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `classification` | [`ExceptionClassification`](#exceptionclassification) | The `{ group, category }` pair to resolve a policy for. |
| `config` | [`ExceptionPolicyConfig`](#exceptionpolicyconfig) | The exception policy configuration to resolve against. |
| `globalDefault` | [`ExceptionPolicy`](#exceptionpolicy) | The policy to fall back to when `classification.group` has no entry in `config` at all. |

#### Returns

[`ExceptionPolicy`](#exceptionpolicy)

The resolved policy for `classification`.

#### Example

```ts
import { resolveExceptionPolicy } from "repo-contract/helpers"

const config = {
  eslint: {
    default: { mode: "exception", requirements: ["justification"] },
    rules: { "no-console": { mode: "allowed" } },
  },
} as const

const policy = resolveExceptionPolicy({ group: "eslint", category: "no-eval" }, config, { mode: "forbidden" })
// { mode: "exception", requirements: ["justification"] }
```

***

### scanNetworkSource()

```ts
function scanNetworkSource(
   ts, 
   relativePath, 
   text
): readonly NetworkCapabilityFinding[];
```

**`Beta`**

Finds every prohibited or unverifiable network capability in one source file. It reads the
syntax tree and runs nothing.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `ts` | `__module` | the TypeScript compiler API, from the project being scanned. |
| `relativePath` | `string` | the file's repository-relative path, used to label findings and to pick the parser. |
| `text` | `string` | the file's source text. |

#### Returns

readonly [`NetworkCapabilityFinding`](#networkcapabilityfinding)[]

every finding in the file, in source order.

#### Example

```ts
import * as ts from "typescript"
import { scanNetworkSource } from "repo-contract/helpers"

const findings = scanNetworkSource(ts, "a.ts", 'import http from "node:http"')
// [{ capability: "restricted-module-import", file: "a.ts", line: 1, column: 1, ... }]
```

#### Remarks

It throws nothing of its own, and TypeScript parses a file with syntax errors without throwing.

***

### scanSecurityNetwork()

```ts
function scanSecurityNetwork(input): Promise<NetworkScanEvidence>;
```

**`Beta`**

Scans the source folders for network capability, then reconciles the exception registry with
what it found. It adds a blank record for each new finding, keeps a record whose finding is
gone and reports it as stale, and writes the registry back. A clean, fully governed tree
produces no change to the registry.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | [`SecurityNetworkScanInput`](#securitynetworkscaninput) | the compiler API, the folders, the registry path and the file access. |

#### Returns

`Promise`\<[`NetworkScanEvidence`](#networkscanevidence)\>

the evidence for the policy. A problem with the registry does not throw: it is in `registryError`.

#### Remarks

Pure apart from what `capabilities` does: it reads and writes only through them, and loads no
TypeScript of its own, so the caller passes the project's compiler. The `createSecurityNetworkCheck()` preset
runs it through the `repo-contract security-network` command.

#### Throws

Only if reading a directory or a file rejects.

#### Example

```ts
import * as ts from "typescript"
import { scanSecurityNetwork } from "repo-contract/helpers"
import type { ExceptionScanCapabilities } from "repo-contract/helpers"

const files: Readonly<Record<string, string>> = { "src/a.ts": 'import http from "node:http"\n' }
// In-memory access for the example; a real run reads the repository, as `repo-contract security-network` does.
const capabilities: ExceptionScanCapabilities = {
  readDirectory: (directory) =>
    Promise.resolve(directory === "src" ? [{ name: "a.ts", kind: "file" as const }] : []),
  readFile: (file) => Promise.resolve(files[file] ?? ""),
  loadRegistry: () => Promise.resolve({ ok: true as const, records: [] }),
  writeRegistry: () => Promise.resolve({ ok: true as const }),
}
const evidence = await scanSecurityNetwork({
  ts,
  sources: ["src"],
  registryPath: ".repo-contract/exceptions/security-network.json",
  capabilities,
})
console.log(evidence.findings.length) // 1: src/a.ts imports node:http
```

***

### scanSuppressions()

```ts
function scanSuppressions(input): Promise<SuppressionGovernanceEvidence>;
```

**`Beta`**

Finds every suppression directive in the source folders, then reconciles the exception
registry with them. It adds a blank record for each new directive, keeps a record whose
directive is gone and reports it as stale, and writes the registry back. It never judges the
directives: the policy does.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | [`SuppressionScanInput`](#suppressionscaninput) | the compiler API, the folders, the registry path and the file access. |

#### Returns

`Promise`\<[`SuppressionGovernanceEvidence`](#suppressiongovernanceevidence)\>

the evidence for the policy. `ok: false` means the scan could not finish.

#### Remarks

Pure apart from what `capabilities` does: it reads and writes only through them, and loads no
TypeScript of its own, so the caller passes the project's compiler. The `createSuppressionGovernanceCheck()`
preset runs it through the `repo-contract suppression-governance` command. It does not throw for a file it cannot
read, a registry that fails validation or a failed write. Each comes back as `{ ok: false, error }`.

#### Example

```ts
import * as ts from "typescript"
import { scanSuppressions } from "repo-contract/helpers"
import type { ExceptionScanCapabilities } from "repo-contract/helpers"

const files: Readonly<Record<string, string>> = { "src/a.ts": "export const a = 1\n" }
// In-memory access for the example; a real run reads the repository, as `repo-contract suppression-governance` does.
const capabilities: ExceptionScanCapabilities = {
  readDirectory: (directory) =>
    Promise.resolve(directory === "src" ? [{ name: "a.ts", kind: "file" as const }] : []),
  readFile: (file) => Promise.resolve(files[file] ?? ""),
  loadRegistry: () => Promise.resolve({ ok: true as const, records: [] }),
  writeRegistry: () => Promise.resolve({ ok: true as const }),
}
const evidence = await scanSuppressions({
  ts,
  sources: ["src"],
  registryPath: ".repo-contract/exceptions/disable-comments.json",
  capabilities,
})
console.log(evidence.ok) // true: a file with no directive leaves the registry empty
```

***

### serializeExceptionRegistry()

```ts
function serializeExceptionRegistry(records): string;
```

The canonical on-disk form of one exception registry: `{ "exceptions": [ ... ] }`. Records are
sorted ascending by `id` (code-unit order, locale-independent), with each record's keys in
`canonicalRecord` order. It uses a 2-space indent, `\n` line endings and a trailing newline. The
same records always serialize to identical bytes. A reconcile that changes nothing produces no
diff, and `writeExceptionRegistry` writes nothing.

Assumes `records` have unique ids (the caller reconciled them and validated its registry).

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `records` | readonly [`ExceptionRegistryRecord`](#exceptionregistryrecord)[] | The reconciled records (`activeRecords` plus any `staleRecords`, in any order). |

#### Returns

`string`

The exact file contents to persist.

#### Example

```ts
import { writeFileSync } from "node:fs"
import { serializeExceptionRegistry } from "repo-contract/helpers"

const records = [{ id: "waiver:b", justification: "" }, { id: "waiver:a", justification: "Reviewed." }]
writeFileSync("waivers.json", serializeExceptionRegistry(records)) // sorted by id
```

#### Throws

If a record holds a value JSON cannot write, such as a `BigInt` or a circular reference.

***

### splitCachePath()

```ts
function splitCachePath(value): string[];
```

Splits a cache path into its segments after refusing any that could name something outside a store.
Every store applies the same rule, so a path one store accepts is never one another store treats
as an escape.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `value` | `string` | A store-relative, slash-separated path from the caller. |

#### Returns

`string`[]

The path's segments.

#### Throws

If the path is empty, absolute, or holds an empty segment, `.`, `..`, a backslash, a NUL or a colon. Pass a relative path such as `index/lint/key.json`.

#### Example

```ts
import { splitCachePath } from "repo-contract/helpers"

console.log(splitCachePath("index/lint/key.json")) // ["index", "lint", "key.json"]
```

***

### summarizeExceptionRegistries()

```ts
function summarizeExceptionRegistries(
   registries, 
   now, 
   errors?
): ExceptionInventory;
```

Counts every registry's records by type, legacy, expired and incomplete.

#### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `registries` | readonly [`ExceptionRegistryContents`](#exceptionregistrycontents)[] | `undefined` | the registries' records. |
| `now` | `Date` | `undefined` | the date `expires` is compared with. |
| `errors?` | readonly [`ExceptionRegistryError`](#exceptionregistryerror)[] | `[]` | files that could not be read, carried into the inventory. |

#### Returns

[`ExceptionInventory`](#exceptioninventory)

the inventory.

#### Example

```ts
import { readExceptionRegistries, summarizeExceptionRegistries } from "repo-contract/helpers"

const { registries, errors } = await readExceptionRegistries(".repo-contract/exceptions")
const inventory = summarizeExceptionRegistries(registries, new Date(), errors)
console.log(`${inventory.expired} expired, ${inventory.incomplete} incomplete`)
```

#### Throws

If `now` is an invalid `Date` and a record holds a valid `expires` date.

***

### updateExceptionRegistry()

```ts
function updateExceptionRegistry<T>(input): Promise<UpdateExceptionRegistryResult>;
```

Reads an exception registry, applies `update` to its records and writes the result, holding the registry the whole
time ([holdExceptionRegistry](#holdexceptionregistry)), so that two commands at once never drop each other's change. The write goes
through a temporary file and a rename ([writeExceptionRegistry](#writeexceptionregistry)).

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-t-1"></a> `T` |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | \{ `path`: `string`; `schema`: [`StandardSchemaV1`](index/README.md#standardschemav1)\<`unknown`, readonly `T`[]\>; `update`: (`records`) => \| [`ExceptionRegistryUpdate`](#exceptionregistryupdate) \| `Promise`\<[`ExceptionRegistryUpdate`](#exceptionregistryupdate)\>; `waitMs?`: `number`; \} | the registry and the change. |
| `input.path` | `string` | the registry file. A missing file is an empty registry. |
| `input.schema` | [`StandardSchemaV1`](index/README.md#standardschemav1)\<`unknown`, readonly `T`[]\> | the schema its records must satisfy. A registry that fails it is left unchanged. |
| `input.update` | (`records`) => \| [`ExceptionRegistryUpdate`](#exceptionregistryupdate) \| `Promise`\<[`ExceptionRegistryUpdate`](#exceptionregistryupdate)\> | the new records from the current ones, read under the hold; `undefined` writes nothing. It may throw: the hold is released and the error is rethrown, with nothing written. |
| `input.waitMs?` | `number` | how long to wait for another holder; 30 seconds by default. |

#### Returns

`Promise`\<[`UpdateExceptionRegistryResult`](#updateexceptionregistryresult)\>

whether it wrote, or the stage that stopped it and why.

#### Throws

whatever `update` throws.

#### Example

```ts
import { createExceptionRegistryStandardSchema, updateExceptionRegistry } from "repo-contract/helpers"

interface Waiver {
  readonly id: string
  readonly version: number
  readonly justification: string
  readonly owner: string
}

const schema = createExceptionRegistryStandardSchema<Waiver>({
  namespace: "waiver:",
  metadataKeys: ["owner"],
  validateRecord: ({ core, raw, index, errors }) => {
    if (typeof raw.owner !== "string") {
      errors.push(`exceptions[${index}].owner must be a string.`)
      return undefined
    }
    return { ...core, owner: raw.owner }
  },
})

const result = await updateExceptionRegistry({
  path: ".repo-contract/exceptions/waivers.json",
  schema,
  update: (records) => records.map((record) => (record.id === "waiver:a" ? { ...record, owner: "team-a" } : record)),
})
if (!result.ok) throw new Error(result.errors.join("\n"))
```

***

### validateExceptionPolicyConfig()

```ts
function validateExceptionPolicyConfig(config, validRequirements?): readonly string[];
```

Validates an `ExceptionPolicyConfig`'s shape. Every group's `default` and every entry in its
`rules` must be a well-formed `ExceptionPolicy` (see `validateExceptionPolicyValue`). No group's
`rules` may use the literal `"*"` as a key, because that key is never a blanket policy.
`resolveExceptionPolicy` applies the blanket policy when the *input* `category` is `"*"`. A
`"*"` rules key is consulted only as an ordinary glob, which matches no category containing a
`/`. See `resolveExceptionPolicy`'s doc comment, case 1, for the failure mode this prevents.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `config` | [`ExceptionPolicyConfig`](#exceptionpolicyconfig) | The exception policy configuration to validate. |
| `validRequirements?` | readonly `string`[] | The complete set of field names this consumer's policy may require, if the consumer wants that checked. Omit to skip that check entirely. |

#### Returns

readonly `string`[]

Every configuration problem found; empty if `config` is valid.

#### Example

```ts
import { validateExceptionPolicyConfig } from "repo-contract/helpers"

const config = {
  eslint: {
    default: { mode: "exception", requirements: ["justification"] },
    rules: { "no-console": { mode: "allowed" } },
  },
} as const

const errors = validateExceptionPolicyConfig(config, ["justification", "owner"])
if (errors.length > 0) throw new TypeError(errors.join("\n"))
```

***

### validateExceptionRegistry()

```ts
function validateExceptionRegistry<TRecord>(value, schema): 
  | {
  ok: true;
  records: readonly TRecord[];
}
  | {
  errors: readonly string[];
  ok: false;
};
```

Validates an untrusted `exceptions` array: the core, the id namespace, unknown keys, duplicate
ids, the v2 fields of a `version: 2` record, then `schema.validateRecord`. Reports every
problem. A blank field is valid data; completeness is the check's policy.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-trecord-13"></a> `TRecord` *extends* \{ `id`: `string`; \} |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `value` | `unknown` | the parsed `exceptions` value. |
| `schema` | [`ExceptionRegistrySchema`](#exceptionregistryschema)\<`TRecord`\> | the registry's schema. |

#### Returns

  \| \{
  `ok`: `true`;
  `records`: readonly `TRecord`[];
\}
  \| \{
  `errors`: readonly `string`[];
  `ok`: `false`;
\}

every rebuilt record, or every problem found.

#### Example

```ts
import { readFileSync } from "node:fs"
import { validateExceptionRegistry } from "repo-contract/helpers"

const result = validateExceptionRegistry(JSON.parse(readFileSync("waivers.json", "utf8")), {
  namespace: "waiver:",
  metadataKeys: [],
  validateRecord: ({ core }) => core,
})
if (!result.ok) throw new Error(result.errors.join("\n"))
```

***

### validateSecurityExceptionFields()

```ts
function validateSecurityExceptionFields(options): SecurityExceptionFields | undefined;
```

Validates the four security fields. Each must be a string; `method` and `exceptionType` must be
`""` or a known member. A filled `validated-false-positive` needs `mechanical-reverification`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | \{ `allowedExceptionTypes`: readonly ( \| `"dev-only-not-shipped"` \| `"validated-false-positive"` \| `"accepted-risk"` \| `"compensating-control"` \| `"tooling-limitation"` \| `"scheduled-remediation"` \| `"platform-or-vendor-constraint"` \| `"required-for-package-to-exist"`)[]; `errors`: `string`[]; `index`: `number`; `raw`: `Readonly`\<`Record`\<`string`, `unknown`\>\>; \} | The arguments, as one object. |
| `options.allowedExceptionTypes` | readonly ( \| `"dev-only-not-shipped"` \| `"validated-false-positive"` \| `"accepted-risk"` \| `"compensating-control"` \| `"tooling-limitation"` \| `"scheduled-remediation"` \| `"platform-or-vendor-constraint"` \| `"required-for-package-to-exist"`)[] | the types this registry accepts. |
| `options.errors` | `string`[] | collects one message per problem. |
| `options.index` | `number` | its index, for messages. |
| `options.raw` | `Readonly`\<`Record`\<`string`, `unknown`\>\> | the untrusted record. |

#### Returns

[`SecurityExceptionFields`](#securityexceptionfields) \| `undefined`

the four fields, or `undefined` when one is invalid.

#### Example

```ts
import { validateSecurityExceptionFields, validateExceptionRegistry } from "repo-contract/helpers"

const schema = {
  namespace: "socket:",
  metadataKeys: ["alternatives", "remediation", "method", "exceptionType"],
  validateRecord: ({ core, raw, index, errors }: {
    core: { id: string; version: number; justification: string }
    raw: Readonly<Record<string, unknown>>
    index: number
    errors: string[]
  }) => {
    const allowedExceptionTypes = ["accepted-risk", "dev-only-not-shipped"] as const
    const fields = validateSecurityExceptionFields({ raw, index, allowedExceptionTypes, errors })
    return fields === undefined ? undefined : { ...core, ...fields }
  },
}
const result = validateExceptionRegistry({ exceptions: [] }, schema)
```

#### Remarks

Never throws. Each problem is added to `errors` and the function returns `undefined`.

***

### writeExceptionRegistry()

```ts
function writeExceptionRegistry(input): Promise<
  | {
  ok: true;
  written: boolean;
}
  | {
  error: string;
  ok: false;
}>;
```

Writes one exception registry to disk in its canonical form (`serializeExceptionRegistry`),
atomically and idempotently: the sole filesystem-writing primitive in `repo-contract/helpers`.

- **A record that is not an object with a string `id`** -> `{ ok: false }` naming its index.
  Nothing is read or written.
- **Symlinked target** -> `{ ok: false }`: a governance registry is never a symlink, and writing
  through one would escape `.repo-contract/exceptions/`. The default `readFile` opens the target
  without following a link and reads through that handle, so a link swapped in after the
  `getIsSymlink` check still fails. The temp file is created with `O_EXCL` and no-follow, so
  nothing already at its path is written through, and `rename` replaces a link rather than
  following it.
- **No file yet** -> written.
- **On-disk bytes already equal the canonical form** -> `{ ok: true, written: false }`, no
  write. A reconcile that changed nothing never dirties the working tree.
- **Different** -> the canonical bytes go to a sibling temp file (`<path>.<uuid>.tmp`), which is
  `rename`d over the target. The target is replaced atomically and never holds partial content.
  A `rename` failure (e.g. a Windows lock on the target) returns `{ ok: false }`. The temp file
  stays in place: it has a uuid name and the run has already failed. `.gitignore` covers
  `.repo-contract/exceptions/*.tmp`.

Path containment is the caller's responsibility: repo-contract's checks always pass
`.repo-contract/exceptions/<name>.json`. `readFile`/`writeFile`/`rename`/`getIsSymlink` default to
`node:fs/promises` and are overridable for tests or a non-`node:fs` environment, mirroring
`loadExceptionRegistry`'s `readFile` parameter.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `input` | \{ `getIsSymlink?`: (`path`) => `Promise`\<`boolean`\>; `path`: `string`; `readFile?`: (`path`) => `Promise`\<`string`\>; `records`: readonly [`ExceptionRegistryRecord`](#exceptionregistryrecord)[]; `rename?`: (`from`, `to`) => `Promise`\<`void`\>; `writeFile?`: (`path`, `data`) => `Promise`\<`void`\>; \} | The target path, the records to persist, and (optional) filesystem-capability overrides. |
| `input.getIsSymlink?` | (`path`) => `Promise`\<`boolean`\> | Whether `path` is a symlink. Default: `lstat(path).isSymbolicLink()`, treating a missing path as not a symlink. |
| `input.path` | `string` | Where to write. Passed verbatim to every capability. |
| `input.readFile?` | (`path`) => `Promise`\<`string`\> | Reads the current file. Default: opens it without following a link, checks the handle is a regular file, and reads through it. |
| `input.records` | readonly [`ExceptionRegistryRecord`](#exceptionregistryrecord)[] | The reconciled records; serialized via `serializeExceptionRegistry`. |
| `input.rename?` | (`from`, `to`) => `Promise`\<`void`\> | Replaces the target with the temp file. Default: `node:fs/promises` `rename`. |
| `input.writeFile?` | (`path`, `data`) => `Promise`\<`void`\> | Writes the temp file. Default: creates it with `O_EXCL` and no-follow, then writes through that handle. |

#### Returns

`Promise`\<
  \| \{
  `ok`: `true`;
  `written`: `boolean`;
\}
  \| \{
  `error`: `string`;
  `ok`: `false`;
\}\>

`{ ok: true, written }` on success, or `{ ok: false, error }` for a symlink, an unreadable target, a failed write/rename, or the 0.16 option name `isSymlink` (now `getIsSymlink`).

#### Example

```ts
import { writeExceptionRegistry } from "repo-contract/helpers"

const result = await writeExceptionRegistry({
  path: ".repo-contract/exceptions/waivers.json",
  records: [{ id: "waiver:a", version: 2, justification: "" }],
})
if (!result.ok) throw new Error(result.error)
```

***

### writeFileAtomically()

```ts
function writeFileAtomically(target, text): Promise<void>;
```

Writes a file so that a reader, or a second run writing the same path, never sees part of it. The
text goes to a new temporary file in the same directory, created with `O_EXCL` and without
following a link, and is then renamed over the target. A rename replaces a link at the target
instead of writing through it. On Windows, where a file open in another process cannot be replaced, the rename is
tried again for about five seconds. The last writer's whole text stands; none is ever mixed.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `target` | `string` | The file to create or replace. Its directory must exist. |
| `text` | `string` | The content, written as UTF-8. |

#### Returns

`Promise`\<`void`\>

Resolves once the whole text is in place at `target`.

#### Throws

If the temporary file cannot be created or renamed, for example `ENOENT` when the directory is missing. The temporary file is removed first; create the directory and call again.

#### Example

```ts
import { writeFileAtomically } from "repo-contract/helpers"

await writeFileAtomically("reports/verdict.json", JSON.stringify({ ok: true }))
```

## References

### StandardSchemaV1

Re-exports [StandardSchemaV1](index/README.md#standardschemav1)
