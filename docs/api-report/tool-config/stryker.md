# tool-config/stryker

A Stryker config that mutates the source directory minus the exclude list, with the settings the
`createMutationCheck()` preset expects. Incremental mode is off: the preset judges full, cold runs.

## Interfaces

### StrykerConfigFragment

The Stryker settings the helper sets. Export it as the config's default. Arrays are mutable
copies, as Stryker's options type takes.

#### Properties

##### concurrency

```ts
readonly concurrency: number;
```

How many mutants run at once.

##### coverageAnalysis

```ts
readonly coverageAnalysis: "perTest";
```

How coverage picks the tests for a mutant; always `"perTest"`.

##### dryRunTimeoutMinutes

```ts
readonly dryRunTimeoutMinutes: number;
```

`10`. The first, unmutated run reruns the suite with per-test coverage, and Stryker's 5-minute default aborts it on a loaded machine.

##### ignoreStatic

```ts
readonly ignoreStatic: boolean;
```

Whether static mutants are skipped; always `true` from `createStrykerConfig`.

##### incremental

```ts
readonly incremental: false;
```

Whether Stryker reuses an earlier run; always `false`.

##### jsonReporter

```ts
readonly jsonReporter: {
  fileName: string;
};
```

Where the JSON report goes; the presets read `reports/mutation/mutation.json`.

###### fileName

```ts
readonly fileName: string;
```

##### mutate

```ts
readonly mutate: string[];
```

Globs of the files to mutate: the source glob, then the negated excludes.

##### reporters

```ts
readonly reporters: string[];
```

The reporters Stryker runs: `json`, `progress` and `clear-text`.

##### tempDirName

```ts
readonly tempDirName: string;
```

The directory Stryker works in; `.stryker-tmp`.

##### testRunner

```ts
readonly testRunner: "vitest";
```

The test runner; always `"vitest"`.

##### timeoutMS

```ts
readonly timeoutMS: number;
```

The per-mutant timeout, in milliseconds.

***

### StrykerConfigOptions

Options for [createStrykerConfig](#createstrykerconfig).

#### Extends

- `Pick`\<[`ToolConfigOptions`](../tool-config.md#toolconfigoptions), `"srcDir"` \| `"exclude"`\>

#### Properties

##### concurrency?

```ts
readonly concurrency?: number;
```

How many mutants Stryker tests at once.

###### Default Value

`4`

##### exclude?

```ts
readonly exclude?: readonly string[];
```

Globs left out of the build's checks: mutation targets, coverage and dead-code analysis. Added to [DEFAULT\_EXCLUDE](../tool-config.md#default_exclude).
Defaults to `[]`: only `DEFAULT_EXCLUDE` is left out.

###### Default Value

`[]`

###### Inherited from

[`ToolConfigOptions`](../tool-config.md#toolconfigoptions).[`exclude`](../tool-config.md#exclude)

##### srcDir?

```ts
readonly srcDir?: string;
```

The source directory. Defaults to `"src"`.

###### Default Value

`"src"`

###### Inherited from

[`ToolConfigOptions`](../tool-config.md#toolconfigoptions).[`srcDir`](../tool-config.md#srcdir-1)

##### timeoutMS?

```ts
readonly timeoutMS?: number;
```

Per-mutant timeout, in milliseconds.

###### Default Value

`20000`

## Functions

### createStrykerConfig()

```ts
function createStrykerConfig(options?): StrykerConfigFragment;
```

**`Beta`**

The run settings are the ones repo-contract, env-cap and data-cap share today. `ignoreStatic`
is on because a static mutant reruns the whole suite under per-test coverage.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`StrykerConfigOptions`](#strykerconfigoptions) | the source directory, exclude list and run limits. |

#### Returns

[`StrykerConfigFragment`](#strykerconfigfragment)

the Stryker settings.

#### Throws

when `concurrency` or `timeoutMS` is not a positive whole number.

#### Example

```ts
// stryker.config.mjs
import { createStrykerConfig } from "repo-contract/config/stryker"

export default { ...createStrykerConfig({ concurrency: 4 }), thresholds: { break: 80 } }
```
