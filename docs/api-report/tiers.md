# tiers

Four tiers of checks, each a function that returns `checks` to spread into
`defineRepoContract`: `basic`, `app`, `library` and `strict`. Each tier holds every check of the
tier before it. One overrides object, keyed by check id, changes a check's options or turns it
off. `explainTier` and `renderExplain` say what a config runs and what it loosened.

Built from `repo-contract/presets`, so Experimental like them. Published under its `./tiers`
subpath, independent of the other barrels.

## Interfaces

### ExplainableConfig

The part of a config `explainTier` reads. A config built by a tier carries `tier`.

#### Properties

##### checks

```ts
readonly checks: Readonly<Record<string, unknown>>;
```

The config's checks, keyed by id.

##### tier?

```ts
readonly tier?: unknown;
```

The tier metadata a tier function attached, read as `unknown` so any config can be passed.
Absent by default, as in a hand-built config, whose checks `explainTier` compares only with the baseline it is given.

###### Default Value

`undefined`

***

### ExplainBaseline

What a config is compared against: a tier's defaults, or a stricter standard such as IPC's.

#### Properties

##### checks

```ts
readonly checks: readonly string[];
```

The check ids the baseline turns on.

##### name

```ts
readonly name: string;
```

A name for the rendered output, such as `"strict"`.

##### planned

```ts
readonly planned: readonly PlannedCheck[];
```

The checks the baseline will turn on later.

##### settings

```ts
readonly settings: TierSettings;
```

The numeric settings the baseline holds.

***

### ExplainedCheck

One check in the config, as `explain` reports it.

#### Properties

##### enabled

```ts
readonly enabled: boolean;
```

`false` when the tier's overrides turned the check off.

##### id

```ts
readonly id: string;
```

The check's id in the config.

##### loosened

```ts
readonly loosened: readonly Loosening[];
```

The settings of this check that are looser than the baseline's.

##### setBy?

```ts
readonly setBy?: "tier" | "standard" | "repository";
```

For a config built by a `defineTier` standard, the layer that set this check: `"tier"`,
`"standard"` or `"repository"`. Absent for a config built by a tier alone.

##### settings

```ts
readonly settings: Readonly<Record<string, number>>;
```

The numeric settings in force, as `explain` knows them from the tier metadata.

##### source

```ts
readonly source: "added" | "tier";
```

`"tier"` when the baseline turns the check on; `"added"` when only the config does.

***

### Loosening

One setting looser than the baseline, or a baseline check turned off (`setting: "enabled"`).

#### Properties

##### baseline

```ts
readonly baseline: number | boolean | undefined;
```

The baseline's value.

##### check

```ts
readonly check: string;
```

The id of the check.

##### setting

```ts
readonly setting: string;
```

The setting that is looser, or `"enabled"` when the check was turned off.

##### value

```ts
readonly value: number | boolean | undefined;
```

The config's value.

***

### LooseningRule

One numeric setting `explain` compares, and which way it gets stricter.

#### Properties

##### check

```ts
readonly check: "Duplication" | "DocsLinks" | "Coverage" | "Mutation" | "Crap";
```

The check the setting belongs to.

##### direction

```ts
readonly direction: LooseningDirection;
```

Which way the setting gets stricter.

##### setting

```ts
readonly setting: string;
```

The setting's name in that check's options, such as `lines`.

***

### PlannedCheck

A check a tier will turn on later, with the tier it belongs to and why it waits.

#### Properties

##### id

```ts
readonly id: PlannedCheckId;
```

The planned check's id.

##### reason

```ts
readonly reason: string;
```

Why the check is not on yet.

##### tier

```ts
readonly tier: TierName;
```

The tier the check will join.

***

### RenderExplainOptions

Options for [renderExplain](#renderexplain).

#### Properties

##### format?

```ts
readonly format?: "text" | "markdown";
```

`"text"` for a terminal (the default), `"markdown"` for a report or step summary.

###### Default Value

`"text"`

##### heading?

```ts
readonly heading?: string;
```

The heading over the loosened settings. Defaults to `"Loosened"`.

###### Default Value

`"Loosened"`

***

### StandardConfig

What a standard's function returns. Spread it into `defineRepoContract`, as a tier is.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-id"></a> `Id` *extends* [`TierCheckId`](#tiercheckid) |
| <a id="type-parameter-extra"></a> `Extra` *extends* `string` |

#### Properties

##### checks

```ts
readonly checks: TierChecks<Id> & Readonly<Record<Extra, CheckDefinitionConfig>>;
```

The tier's checks plus the standard's added checks, keyed by id.

##### tier

```ts
readonly tier: StandardMetadata;
```

The standard's metadata, which `explain` reads.

***

### StandardDefinition

What a standard declares: the tier it extends, its own overrides, and the checks it adds.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-base"></a> `Base` *extends* [`TierName`](#tiername) |
| <a id="type-parameter-extra-1"></a> `Extra` *extends* `string` |

#### Properties

##### checks?

```ts
readonly checks?: Readonly<Record<Extra, CheckDefinitionConfig>>;
```

Checks the standard adds after the tier's, keyed by an id the tier does not use.

###### Default Value

`{}`

##### extends

```ts
readonly extends: Base;
```

The tier the standard builds on.

##### name

```ts
readonly name: string;
```

The standard's name, shown by `explain`, such as `"acme"`.

##### overrides?

```ts
readonly overrides?: TierOverrides<TierCheckIds[Base]>;
```

The standard's overrides of the tier, in the tier's own shape. A repository's override of
the same check is merged over these, key by key.

###### Default Value

`{}`

***

### StandardMetadata

What a standard records about itself, on top of the tier's metadata.

#### Extends

- [`TierMetadata`](#tiermetadata)

#### Properties

##### checks

```ts
readonly checks: readonly StrictCheckId[];
```

The ids the tier put in `checks`, in schedule order, turned-off ones included.

###### Inherited from

[`TierMetadata`](#tiermetadata).[`checks`](#checks-7)

##### name

```ts
readonly name: TierName;
```

The tier the config was built from.

###### Inherited from

[`TierMetadata`](#tiermetadata).[`name`](#name-4)

##### off

```ts
readonly off: readonly StrictCheckId[];
```

The ids the overrides turned off.

###### Inherited from

[`TierMetadata`](#tiermetadata).[`off`](#off-1)

##### overrides

```ts
readonly overrides: TierOverrides;
```

The overrides object exactly as passed.

###### Inherited from

[`TierMetadata`](#tiermetadata).[`overrides`](#overrides-2)

##### planned

```ts
readonly planned: readonly PlannedCheck[];
```

Planned checks at this tier and below.

###### Inherited from

[`TierMetadata`](#tiermetadata).[`planned`](#planned-4)

##### setBy

```ts
readonly setBy: Readonly<Record<string, TierLayer>>;
```

For each check id, the layer that last set its options or turned it off.

##### settings

```ts
readonly settings: TierSettings;
```

The settings in force: the tier's defaults with the overrides applied.

###### Inherited from

[`TierMetadata`](#tiermetadata).[`settings`](#settings-4)

##### standard

```ts
readonly standard: string;
```

The standard's name. `name` stays the tier it extends.

***

### TierCheckIds

The check ids each tier builds, so a standard's overrides are typed by the tier it extends.

#### Properties

##### app

```ts
readonly app: AppCheckId;
```

The check ids the `app` tier builds.

##### basic

```ts
readonly basic: BasicCheckId;
```

The check ids the `basic` tier builds.

##### library

```ts
readonly library: LibraryCheckId;
```

The check ids the `library` tier builds.

##### strict

```ts
readonly strict: StrictCheckId;
```

The check ids the `strict` tier builds.

***

### TierCheckOptions

What each check accepts in a tier's overrides object. `never` means the check takes no options,
so the only override is `false`.

#### Properties

##### Build

```ts
readonly Build: Partial<NpmScriptOptions>;
```

What an override of the `Build` check accepts, besides `false`; `never` means it takes no options.

##### BundledDependencies

```ts
readonly BundledDependencies: never;
```

What an override of the `BundledDependencies` check accepts, besides `false`; `never` means it takes no options.

##### Commits

```ts
readonly Commits: CommitlintOptions;
```

What an override of the `Commits` check accepts, besides `false`; `never` means it takes no options.

##### Coverage

```ts
readonly Coverage: CoverageOptions;
```

What an override of the `Coverage` check accepts, besides `false`; `never` means it takes no options.

##### Crap

```ts
readonly Crap: CrapOptions;
```

What an override of the `Crap` check accepts, besides `false`; `never` means it takes no options.

##### DeadCode

```ts
readonly DeadCode: DeadCodeOptions;
```

What an override of the `DeadCode` check accepts, besides `false`; `never` means it takes no options.

##### DistNoUrls

```ts
readonly DistNoUrls: DistNoUrlsOptions;
```

What an override of the `DistNoUrls` check accepts, besides `false`; `never` means it takes no options.

##### DocsLinks

```ts
readonly DocsLinks: BrokenLinksOptions;
```

What an override of the `DocsLinks` check accepts, besides `false`; `never` means it takes no options.

##### DocsMarkdown

```ts
readonly DocsMarkdown: MarkdownlintOptions;
```

What an override of the `DocsMarkdown` check accepts, besides `false`; `never` means it takes no options.

##### Duplication

```ts
readonly Duplication: DuplicationOptions;
```

What an override of the `Duplication` check accepts, besides `false`; `never` means it takes no options.

##### Format

```ts
readonly Format: never;
```

What an override of the `Format` check accepts, besides `false`; `never` means it takes no options.

##### Licenses

```ts
readonly Licenses: never;
```

What an override of the `Licenses` check accepts, besides `false`; `never` means it takes no options.

##### Lint

```ts
readonly Lint: LintOptions;
```

What an override of the `Lint` check accepts, besides `false`; `never` means it takes no options.

##### Mutation

```ts
readonly Mutation: MutationOptions;
```

What an override of the `Mutation` check accepts, besides `false`; `never` means it takes no options.

##### Packaging

```ts
readonly Packaging: never;
```

What an override of the `Packaging` check accepts, besides `false`; `never` means it takes no options.

##### QuickStart

```ts
readonly QuickStart: QuickStartOptions;
```

What an override of the `QuickStart` check accepts, besides `false`; `never` means it takes no options.

##### SecurityDeps

```ts
readonly SecurityDeps: SecurityDepsOptions;
```

What an override of the `SecurityDeps` check accepts, besides `false`; `never` means it takes no options.

##### SecuritySecrets

```ts
readonly SecuritySecrets: never;
```

What an override of the `SecuritySecrets` check accepts, besides `false`; `never` means it takes no options.

##### Tests

```ts
readonly Tests: never;
```

What an override of the `Tests` check accepts, besides `false`; `never` means it takes no options.

##### Typecheck

```ts
readonly Typecheck: never;
```

What an override of the `Typecheck` check accepts, besides `false`; `never` means it takes no options.

##### TypeResolution

```ts
readonly TypeResolution: ArethetypeswrongOptions;
```

What an override of the `TypeResolution` check accepts, besides `false`; `never` means it takes no options.

***

### TierConfig

What a tier function returns. Spread it into `defineRepoContract` next to `spawn` and `env`.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-id-1"></a> `Id` *extends* [`TierCheckId`](#tiercheckid) |

#### Properties

##### checks

```ts
readonly checks: TierChecks<Id>;
```

The tier's checks, keyed by id, in schedule order.

##### tier

```ts
readonly tier: TierMetadata;
```

The tier's metadata, which `explain` reads.

***

### TierDefinition

One tier's own definition: what it adds to the tier it extends, and its default settings.

#### Properties

##### adds

```ts
readonly adds: readonly StrictCheckId[];
```

The checks this tier adds, in schedule order.

##### extends

```ts
readonly extends: TierName | undefined;
```

The tier this one builds on; `undefined` for `basic`.

##### name

```ts
readonly name: TierName;
```

The tier's name.

##### planned

```ts
readonly planned: readonly PlannedCheck[];
```

The planned checks that belong to this tier.

##### settings

```ts
readonly settings: TierSettings;
```

The default settings at this tier.

***

### TierExplanation

What `explainTier` returns, and what `repo-contract explain --json` prints.

#### Properties

##### baseline

```ts
readonly baseline: string | undefined;
```

The baseline's name, or `undefined` when there was nothing to compare against.

##### checks

```ts
readonly checks: readonly ExplainedCheck[];
```

Every check in the config, in config order.

##### loosened

```ts
readonly loosened: readonly Loosening[];
```

Every loosening, in check order.

##### missing

```ts
readonly missing: readonly string[];
```

Baseline checks the config does not contain at all.

##### planned

```ts
readonly planned: readonly PlannedCheck[];
```

Checks the tier will turn on in a later release.

##### schemaVersion

```ts
readonly schemaVersion: 1;
```

The shape of this report; always `1`.

##### standard?

```ts
readonly standard?: string;
```

The `defineTier` standard the config was built from, when it was.

###### Default Value

`undefined`: the config was not built by `defineTier`

##### tier

```ts
readonly tier: TierName | undefined;
```

The tier the config was built from, or `undefined` when it carries no tier metadata.

***

### TierMetadata

What a tier records about itself. It rides along on the config as `tier`, which
`validateRepoContractConfig` ignores, so `explain` can read it back.

#### Extended by

- [`StandardMetadata`](#standardmetadata)

#### Properties

##### checks

```ts
readonly checks: readonly StrictCheckId[];
```

The ids the tier put in `checks`, in schedule order, turned-off ones included.

##### name

```ts
readonly name: TierName;
```

The tier the config was built from.

##### off

```ts
readonly off: readonly StrictCheckId[];
```

The ids the overrides turned off.

##### overrides

```ts
readonly overrides: TierOverrides;
```

The overrides object exactly as passed.

##### planned

```ts
readonly planned: readonly PlannedCheck[];
```

Planned checks at this tier and below.

##### settings

```ts
readonly settings: TierSettings;
```

The settings in force: the tier's defaults with the overrides applied.

***

### TierSettings

The numeric settings `explain` compares against a baseline.

#### Properties

##### Coverage

```ts
readonly Coverage: {
  branches?: number;
  functions?: number;
  lines?: number;
  statements?: number;
};
```

Minimum coverage per metric. A metric left out is not judged.

###### branches?

```ts
readonly branches?: number;
```

###### functions?

```ts
readonly functions?: number;
```

###### lines?

```ts
readonly lines?: number;
```

###### statements?

```ts
readonly statements?: number;
```

##### Crap

```ts
readonly Crap: {
  maxComplexity: number;
  threshold: number;
};
```

The CRAP ceiling and the cyclomatic-complexity ceiling per function.

###### maxComplexity

```ts
readonly maxComplexity: number;
```

###### threshold

```ts
readonly threshold: number;
```

##### DocsLinks

```ts
readonly DocsLinks: {
  maxRateLimited?: number;
};
```

The most links DocsLinks lets stay unverified for answering HTTP 429 before it fails. Left out,
they warn and the check never fails for them.

###### maxRateLimited?

```ts
readonly maxRateLimited?: number;
```

##### Duplication

```ts
readonly Duplication: {
  maxPercentage: number;
};
```

The largest duplicated share of scanned lines, in percent.

###### maxPercentage

```ts
readonly maxPercentage: number;
```

##### Mutation

```ts
readonly Mutation: {
  minScore: number;
};
```

The lowest mutation score that passes, in percent.

###### minScore

```ts
readonly minScore: number;
```

## Type Aliases

### AppCheckId

```ts
type AppCheckId = 
  | BasicCheckId
  | "Build"
  | "DeadCode"
  | "Duplication"
  | "Licenses"
  | "DocsLinks"
  | "Coverage";
```

The checks `app` turns on: `basic` plus what built, shipped and maintained code needs.

***

### BasicCheckId

```ts
type BasicCheckId = 
  | "Format"
  | "Lint"
  | "Typecheck"
  | "Tests"
  | "SecuritySecrets"
  | "SecurityDeps";
```

The checks `basic` turns on: what every codebase with source code needs.

***

### LibraryCheckId

```ts
type LibraryCheckId = 
  | AppCheckId
  | "Packaging"
  | "TypeResolution"
  | "BundledDependencies"
  | "QuickStart";
```

The checks `library` turns on: `app` plus what keeps a package working for the people who install it.

***

### LooseningDirection

```ts
type LooseningDirection = "higher-is-stricter" | "lower-is-stricter";
```

Which way a setting gets stricter.

***

### PlannedCheckId

```ts
type PlannedCheckId = 
  | "DocsFragments"
  | "GithubActions"
  | "GitHygiene"
  | "PackedConsumer"
  | "EngineMatrix"
  | "Suppressions"
  | "SecurityDevDeps"
  | "CleanCheckout";
```

General checks a tier will turn on in a later minor release. `explain` lists them so no tier looks more complete than it is.

***

### SettingComparison

```ts
type SettingComparison = "stricter" | "same" | "looser";
```

How a configured value compares with its baseline.

***

### StandardOverrides

```ts
type StandardOverrides<Id, Extra> = TierOverrides<Id> & Readonly<Partial<Record<Extra, false>>>;
```

A repository's overrides of a standard: the tier's checks as usual, and `false` for an added one.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-id-2"></a> `Id` *extends* [`TierCheckId`](#tiercheckid) |
| <a id="type-parameter-extra-2"></a> `Extra` *extends* `string` |

***

### StrictCheckId

```ts
type StrictCheckId = 
  | LibraryCheckId
  | "Mutation"
  | "Crap"
  | "DistNoUrls"
  | "DocsMarkdown"
  | "Commits";
```

The checks `strict` turns on: `library` plus general rigor that costs time.

***

### TierCheck

```ts
type TierCheck<Dependency> = CheckDefinitionConfig & {
  dependsOn?: readonly Dependency[];
};
```

One check as a tier builds it. `dependsOn` is narrowed to the tier's other ids, which is what
lets `defineRepoContract` accept a spread tier.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-dependency"></a> `Dependency` *extends* `string` |

#### Type Declaration

##### dependsOn?

```ts
readonly dependsOn?: readonly Dependency[];
```

***

### TierCheckId

```ts
type TierCheckId = StrictCheckId;
```

Every check id a tier can turn on. The ids are PascalCase so a stricter config can replace one by id.

***

### TierChecks

```ts
type TierChecks<Id> = { readonly [K in Id]: TierCheck<Exclude<Id, K>> };
```

Every check of a tier, keyed by id, in schedule order.

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-id-3"></a> `Id` *extends* [`TierCheckId`](#tiercheckid) |

***

### TierLayer

```ts
type TierLayer = "tier" | "standard" | "repository";
```

Which layer set a check's options: the tier's own defaults, the standard's overrides or added
checks, or the repository's overrides.

***

### TierName

```ts
type TierName = "basic" | "app" | "library" | "strict";
```

The four tiers, loosest first. Each tier holds every check of the tier before it.

***

### TierOverrides

```ts
type TierOverrides<Id> = { readonly [K in Id]?: TierCheckOptions[K] | false };
```

The one overrides object a tier takes, keyed by check id. Options replace the tier's options for
that check. `false` turns the check off: it stays in the config and passes with a rationale that
names the override, so the run still shows it.

#### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-id-4"></a> `Id` *extends* [`TierCheckId`](#tiercheckid) | [`TierCheckId`](#tiercheckid) |

## Variables

### LIBRARY\_ONLY\_CHECKS

```ts
const LIBRARY_ONLY_CHECKS: readonly TierCheckId[];
```

The checks that only matter to a package someone installs. On a `private: true` package they pass as not applicable.

#### Example

```ts
import { LIBRARY_ONLY_CHECKS } from "repo-contract/tiers"

const onlyForLibraries = LIBRARY_ONLY_CHECKS.includes("Packaging")
```

***

### LOOSENING\_RULES

```ts
const LOOSENING_RULES: readonly LooseningRule[];
```

Every numeric setting `explain` compares. Coverage and the mutation score are stricter higher.
The duplication budget, the CRAP and complexity ceilings and the rate-limited link allowance are
stricter lower. A check turned
off is always looser, and needs no rule.

#### Example

```ts
import { LOOSENING_RULES } from "repo-contract/tiers"

const coverageRules = LOOSENING_RULES.filter((rule) => rule.check === "Coverage")
```

***

### TIER\_NAMES

```ts
const TIER_NAMES: readonly TierName[];
```

The tier names, loosest first.

#### Example

```ts
import { TIER_NAMES } from "repo-contract/tiers"

for (const name of TIER_NAMES) console.log(name)
```

## Functions

### compareSetting()

```ts
function compareSetting(
   direction, 
   baseline, 
   value
): SettingComparison;
```

Compares one setting with its baseline. A value the baseline sets but the config leaves out
(a coverage metric no longer judged) is looser; one only the config sets is stricter.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `direction` | [`LooseningDirection`](#looseningdirection) | which way the setting gets stricter. |
| `baseline` | `number` \| `undefined` | the baseline's value, or `undefined` when the baseline does not judge it. |
| `value` | `number` \| `undefined` | the config's value, or `undefined` when the config does not judge it. |

#### Returns

[`SettingComparison`](#settingcomparison)

whether the config is stricter, the same or looser.

#### Example

```ts
import { compareSetting } from "repo-contract/tiers"

const comparison = compareSetting("higher-is-stricter", 80, 60) // the coverage floor went down
```

#### Remarks

Never throws; it only compares the two numbers.

***

### createAppTier()

```ts
function createAppTier(overrides?): TierConfig<AppCheckId>;
```

**`Beta`**

`basic` plus Build, DeadCode, Duplication (2%), Licenses, DocsLinks and Coverage (80% of lines
and statements): what built, shipped and maintained code needs. Tests also writes the coverage
reports Coverage reads.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `overrides?` | [`TierOverrides`](#tieroverrides)\<[`AppCheckId`](#appcheckid)\> | options per check id, or `false` to turn a check off. |

#### Returns

[`TierConfig`](#tierconfig)\<[`AppCheckId`](#appcheckid)\>

the checks and the tier's metadata, to spread into `defineRepoContract`.

#### Throws

on overrides that are not an object, an override for a check the tier
lacks, or one that is neither `false` nor an options object the check accepts.

#### Example

```ts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createAppTier } from "repo-contract/tiers"

export default defineRepoContract({
  spawn,
  env: process.env,
  ...createAppTier({ Coverage: { thresholds: { branches: 70 } } }),
})
```

***

### createBasicTier()

```ts
function createBasicTier(overrides?): TierConfig<BasicCheckId>;
```

**`Beta`**

Format, Lint, Typecheck, Tests, SecuritySecrets and SecurityDeps: what every codebase with
source code needs.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `overrides?` | [`TierOverrides`](#tieroverrides)\<[`BasicCheckId`](#basiccheckid)\> | options per check id, or `false` to turn a check off. |

#### Returns

[`TierConfig`](#tierconfig)\<[`BasicCheckId`](#basiccheckid)\>

the checks and the tier's metadata, to spread into `defineRepoContract`.

#### Throws

on overrides that are not an object, an override for a check the tier
lacks, or one that is neither `false` nor an options object the check accepts.

#### Example

```ts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createBasicTier } from "repo-contract/tiers"

export default defineRepoContract({
  spawn,
  env: process.env,
  ...createBasicTier({ Lint: false }),
})
```

***

### createLibraryTier()

```ts
function createLibraryTier(overrides?): TierConfig<LibraryCheckId>;
```

**`Beta`**

`app` plus Packaging, TypeResolution, BundledDependencies and QuickStart: what keeps a package
working for the people who install it. On a `private: true` package these four pass as not
applicable.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `overrides?` | [`TierOverrides`](#tieroverrides)\<[`LibraryCheckId`](#librarycheckid)\> | options per check id, or `false` to turn a check off. |

#### Returns

[`TierConfig`](#tierconfig)\<[`LibraryCheckId`](#librarycheckid)\>

the checks and the tier's metadata, to spread into `defineRepoContract`.

#### Throws

on overrides that are not an object, an override for a check the tier
lacks, or one that is neither `false` nor an options object the check accepts.

#### Example

```ts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createLibraryTier } from "repo-contract/tiers"

export default defineRepoContract({
  spawn,
  env: process.env,
  ...createLibraryTier({ Duplication: { path: "src" } }),
})
```

***

### createStrictTier()

```ts
function createStrictTier(overrides?): TierConfig<StrictCheckId>;
```

**`Beta`**

`library` plus Crap (30, complexity 20), DistNoUrls, DocsMarkdown, Commits and Mutation (score
80, no unconfirmed Timeout). Coverage rises to 80% on all four metrics and Duplication falls to
0.75%. DocsLinks fails on any link left rate-limited (`maxRateLimited: 0`), after linkinator's
retries.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `overrides?` | [`TierOverrides`](#tieroverrides) | options per check id, or `false` to turn a check off. |

#### Returns

[`TierConfig`](#tierconfig)\<[`StrictCheckId`](#strictcheckid)\>

the checks and the tier's metadata, to spread into `defineRepoContract`.

#### Throws

on overrides that are not an object, or an override that is neither
`false` nor an options object the check accepts.

#### Example

```ts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createStrictTier } from "repo-contract/tiers"

export default defineRepoContract({
  spawn,
  env: process.env,
  ...createStrictTier({ Mutation: { minScore: 90 } }),
})
```

***

### createTier()

```ts
function createTier(name, overrides?): TierConfig<StrictCheckId>;
```

**`Beta`**

Builds a tier chosen at run time, as `init --preset <tier>` and `explain` do.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `name` | [`TierName`](#tiername) | the tier. |
| `overrides?` | [`TierOverrides`](#tieroverrides) | options per check id, or `false` to turn a check off. |

#### Returns

[`TierConfig`](#tierconfig)\<[`StrictCheckId`](#strictcheckid)\>

the checks and the tier's metadata.

#### Throws

on an unknown tier, overrides that are not an object, an override for a
check the tier lacks, or one that is neither `false` nor an options object the check accepts.

#### Example

```ts
import { createTier } from "repo-contract/tiers"

const name = process.env.CONTRACT_TIER === "strict" ? "strict" : "library"
export const contract = createTier(name, { Commits: false })
```

***

### defineTier()

```ts
function defineTier<Base, Extra>(definition): (overrides?) => StandardConfig<TierCheckIds[Base], Extra>;
```

**`Beta`**

Defines an organization's standard on top of a tier. The result is a function like `createLibraryTier()`:
a repository spreads it into `defineRepoContract` and passes its own overrides, which are
merged over the standard's, key by key. `explainTier` then compares the config with the tier,
names the standard, and says which layer set each check.

#### Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-base-1"></a> `Base` *extends* [`TierName`](#tiername) | - |
| <a id="type-parameter-extra-3"></a> `Extra` *extends* `string` | `never` |

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `definition` | [`StandardDefinition`](#standarddefinition)\<`Base`, `Extra`\> | the standard's name, the tier it extends, its overrides and added checks. |

#### Returns

the standard's function, which takes the repository's overrides.

(`overrides?`) => [`StandardConfig`](#standardconfig)\<[`TierCheckIds`](#tiercheckids)\[`Base`\], `Extra`\>

#### Throws

when the name is empty, the tier is unknown, or an added check reuses one of
the tier's ids; the returned function throws as the tier does for a bad override, and for an
override of an added check that is not `false`.

#### Example

```ts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { defineTier } from "repo-contract/tiers"

// Published by the organization, for example as @acme/contract.
export const acme = defineTier({
  name: "acme",
  extends: "library",
  overrides: { Coverage: { thresholds: { lines: 90 } } },
})

// In one repository:
export default defineRepoContract({
  spawn,
  env: process.env,
  ...acme({ Duplication: { path: "src" } }),
})
```

***

### explainTier()

```ts
function explainTier(config, baseline?): TierExplanation;
```

**`Beta`**

Lists what a config runs and every setting looser than the baseline. Without a baseline it
compares against the defaults of the tier the config carries. Settings come from the tier
metadata alone: a check replaced by hand keeps the metadata's settings, and a config without
metadata has its checks compared but not its settings.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `config` | [`ExplainableConfig`](#explainableconfig) | a config, usually one spread from a tier. |
| `baseline?` | [`ExplainBaseline`](#explainbaseline) | what to compare against; defaults to the config's own tier. |

#### Returns

[`TierExplanation`](#tierexplanation)

the explanation.

#### Example

```ts
import { explainTier, createLibraryTier, renderExplain } from "repo-contract/tiers"

// Prints the checks createLibraryTier() runs, with the lowered line floor listed as loosened.
console.log(renderExplain(explainTier(createLibraryTier({ Coverage: { thresholds: { lines: 60 } } }))))
```

#### Remarks

Never throws. A config with no tier metadata is compared with the baseline you give it, or not at all.

***

### getPlannedChecks()

```ts
function getPlannedChecks(name): readonly PlannedCheck[];
```

Lists the checks a tier keeps on paper, its own and every tier's below it, none of which runs yet.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `name` | [`TierName`](#tiername) | the tier. |

#### Returns

readonly [`PlannedCheck`](#plannedcheck)[]

the planned checks at this tier and below.

#### Throws

when `name` is not one of [TIER\_NAMES](#tier_names).

#### Example

```ts
import { getPlannedChecks } from "repo-contract/tiers"

for (const check of getPlannedChecks("strict")) console.log(check.id)
```

***

### getTierBaseline()

```ts
function getTierBaseline(name): ExplainBaseline;
```

**`Beta`**

Builds the baseline `explainTier` compares a config against: the named tier's checks and settings as shipped.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `name` | [`TierName`](#tiername) | a tier. |

#### Returns

[`ExplainBaseline`](#explainbaseline)

that tier's defaults as a baseline.

#### Example

```ts
import { explainTier, createLibraryTier, getTierBaseline } from "repo-contract/tiers"

// What a library-tier config lacks before it can move up to strict.
const explanation = explainTier(createLibraryTier(), getTierBaseline("strict"))
```

#### Remarks

Never throws for a valid `TierName`.

***

### getTierChecks()

```ts
function getTierChecks(name): readonly StrictCheckId[];
```

Lists the check ids a tier runs, the tiers below it first, in schedule order.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `name` | [`TierName`](#tiername) | the tier. |

#### Returns

readonly [`StrictCheckId`](#strictcheckid)[]

every check the tier turns on, the checks of the tiers below it first, in schedule order.

#### Throws

when `name` is not one of [TIER\_NAMES](#tier_names).

#### Example

```ts
import { getTierChecks } from "repo-contract/tiers"

getTierChecks("basic") // ["Format", "Lint", "Typecheck", "Tests", "SecuritySecrets", "SecurityDeps"]
```

***

### getTierDefinition()

```ts
function getTierDefinition(name): TierDefinition;
```

Each tier's own definition. A tier's full check list is its `adds` after every tier it extends.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `name` | [`TierName`](#tiername) | the tier. |

#### Returns

[`TierDefinition`](#tierdefinition)

its definition.

#### Throws

when `name` is not one of [TIER\_NAMES](#tier_names).

#### Example

```ts
import { getTierDefinition } from "repo-contract/tiers"

const { extends: below } = getTierDefinition("app") // "basic"
```

***

### getTierSettings()

```ts
function getTierSettings(name): TierSettings;
```

A tier's setting for a check it does not run is that preset's own default: what the preset
judges when added by hand with no options.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `name` | [`TierName`](#tiername) | the tier. |

#### Returns

[`TierSettings`](#tiersettings)

the tier's default settings.

#### Throws

when `name` is not one of [TIER\_NAMES](#tier_names).

#### Example

```ts
import { getTierSettings } from "repo-contract/tiers"

const settings = getTierSettings("library")
console.log(settings)
```

***

### renderExplain()

```ts
function renderExplain(explanation, options?): string;
```

**`Beta`**

Renders an explanation for a person: each check with its settings, then the loosened settings
under their own heading, then the planned checks.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `explanation` | [`TierExplanation`](#tierexplanation) | what [explainTier](#explaintier) returned. |
| `options?` | [`RenderExplainOptions`](#renderexplainoptions) | the format and heading. |

#### Returns

`string`

the text, ending in a newline.

#### Example

```ts
import { createAppTier, explainTier, renderExplain } from "repo-contract/tiers"

const text = renderExplain(explainTier(createAppTier({ Coverage: false })), { format: "markdown" })
```

#### Remarks

Never throws; it only formats the explanation it is given.
