# tool-config

Shared inputs for the tool config helpers: the entry points from package.json `exports`, and
one exclude list. Each tool has its own subpath: `repo-contract/config/tsup`, `/typedoc`,
`/knip`, `/vitest` and `/stryker`. Each returns a plain object to spread into the tool's config,
and imports nothing from the tool itself.

Experimental. Published under its `./config` subpath.

## Interfaces

### EntriesOptions

Options for [listEntryPoints](#listentrypoints).

#### Properties

##### checkExists?

```ts
readonly checkExists?: (path) => boolean;
```

Whether a file exists, relative to the working directory. Defaults to `getHasPath`, which answers `false` only
when the file is not there and throws `FileUnreadableError` when it cannot be inspected; tests pass their own.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `path` | `string` |

###### Returns

`boolean`

###### Default Value

`getHasPath` from `repo-contract/helpers`

##### sources?

```ts
readonly sources?: Readonly<Record<string, string>>;
```

The source file per `exports` subpath, where the convention does not hold.
Defaults to `{}`: `"."` is `<srcDir>/index.ts` and `"./x"` is `<srcDir>/x/index.ts`, else `<srcDir>/x.ts`.

###### Default Value

`{}`

##### srcDir?

```ts
readonly srcDir?: string;
```

The source directory. Defaults to `"src"`.

###### Default Value

`"src"`

***

### EntryPoint

One code entry point, from one `exports` subpath.

#### Properties

##### name

```ts
readonly name: string;
```

The built file's path under the build directory, without extension, such as `"index"` or `"config/tsup"`.

##### source

```ts
readonly source: string;
```

The source file that builds it, such as `"src/helpers/index.ts"`.

##### subpath

```ts
readonly subpath: string;
```

The `exports` key, such as `"."` or `"./helpers"`.

***

### PackageManifest

The package.json fields the config helpers read. Pass the parsed file.

#### Properties

##### exports?

```ts
readonly exports?: unknown;
```

The `exports` field as written; it decides the entry points.

###### Default Value

`undefined`: the field is absent

##### main?

```ts
readonly main?: string;
```

The `main` field; stands in for `"."` when `exports` is absent.

###### Default Value

`undefined`: the field is absent

##### module?

```ts
readonly module?: string;
```

The `module` field; used for `"."` when `exports` and `main` are absent.

###### Default Value

`undefined`: the field is absent

##### name?

```ts
readonly name?: string;
```

The package name.

###### Default Value

`undefined`: the field is absent

##### types?

```ts
readonly types?: string;
```

The `types` field.

###### Default Value

`undefined`: the field is absent

***

### ToolConfigOptions

What every config helper takes.

#### Extended by

- [`TsupConfigOptions`](tool-config/tsup.md#tsupconfigoptions)
- [`KnipConfigOptions`](tool-config/knip.md#knipconfigoptions)

#### Properties

##### checkExists?

```ts
readonly checkExists?: (path) => boolean;
```

Whether a file exists, relative to the working directory. Defaults to `getHasPath`, which answers `false` only
when the file is not there and throws `FileUnreadableError` when it cannot be inspected; tests pass their own.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `path` | `string` |

###### Returns

`boolean`

###### Default Value

`getHasPath` from `repo-contract/helpers`

##### exclude?

```ts
readonly exclude?: readonly string[];
```

Globs left out of the build's checks: mutation targets, coverage and dead-code analysis. Added to [DEFAULT\_EXCLUDE](#default_exclude).
Defaults to `[]`: only `DEFAULT_EXCLUDE` is left out.

###### Default Value

`[]`

##### manifest

```ts
readonly manifest: PackageManifest;
```

The parsed package.json. Its `exports` decide the entry points.

##### sources?

```ts
readonly sources?: Readonly<Record<string, string>>;
```

The source file per `exports` subpath, where the convention does not hold, such as `{ ".": "src/runtime/index.ts" }`.
Defaults to `{}`: `"."` is `<srcDir>/index.ts` and `"./x"` is `<srcDir>/x/index.ts`, else `<srcDir>/x.ts`.

###### Default Value

`{}`

##### srcDir?

```ts
readonly srcDir?: string;
```

The source directory. Defaults to `"src"`.

###### Default Value

`"src"`

## Variables

### DEFAULT\_EXCLUDE

```ts
const DEFAULT_EXCLUDE: readonly string[];
```

Globs every helper leaves out: tests, mocks, fixtures and declarations. Each starts with `**`
so it matches under any source directory.

#### Example

```ts
import { DEFAULT_EXCLUDE, mergeExcludeGlobs } from "repo-contract/config"

// The same list with one more glob added, as every config helper builds it.
const globs = mergeExcludeGlobs(["src/generated/**"])
console.log(DEFAULT_EXCLUDE.length < globs.length)
```

## Functions

### createExclusionGlobs()

```ts
function createExclusionGlobs(globs): readonly string[];
```

Turns globs to leave out into the `!glob` form tools such as Stryker and knip read in an include list.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `globs` | readonly `string`[] | globs to leave out. |

#### Returns

readonly `string`[]

each glob prefixed with `!`, for Stryker's `mutate` and knip's `project`.

#### Throws

on a blank glob or one that already starts with `!`.

#### Example

```ts
import { mergeExcludeGlobs, createExclusionGlobs } from "repo-contract/config"

const project = ["src/**", ...createExclusionGlobs(mergeExcludeGlobs())]
```

***

### listEntryPoints()

```ts
function listEntryPoints(manifest, options?): readonly EntryPoint[];
```

Lists the package's code entry points from `exports`. The source of `"."` is
`<srcDir>/index.ts`; of `"./x"`, `<srcDir>/x/index.ts`, else `<srcDir>/x.ts`. `sources` wins
over the convention. A subpath with no JavaScript target, such as a JSON schema or
`./package.json`, is skipped. Without `exports`, `main` (else `module`) gives `"."` alone.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `manifest` | [`PackageManifest`](#packagemanifest) | the parsed package.json. |
| `options?` | [`EntriesOptions`](#entriesoptions) | overrides and the file-system probe. |

#### Returns

readonly [`EntryPoint`](#entrypoint)[]

the entry points in `exports` order.

#### Throws

when `sources` names a subpath with no code entry, when a wildcard subpath has
a JavaScript target (one entry cannot stand for many files), or when two subpaths build one file.

#### Throws

when `options` has an `exists` key; the probe is `checkExists`.

#### Example

```ts
import { readFileSync } from "node:fs"
import { listEntryPoints } from "repo-contract/config"

const manifest: unknown = JSON.parse(readFileSync("package.json", "utf8"))
for (const entry of listEntryPoints(manifest as { exports?: unknown })) console.log(entry.source)
```

***

### mergeExcludeGlobs()

```ts
function mergeExcludeGlobs(exclude?): readonly string[];
```

The one exclude list every helper uses: the defaults plus the package's own, without
duplicates.

#### Parameters

| Parameter | Type | Default value | Description |
| ------ | ------ | ------ | ------ |
| `exclude?` | readonly `string`[] | `[]` | the package's own globs. |

#### Returns

readonly `string`[]

the merged list, a new array on every call.

#### Throws

on a blank glob or one that starts with `!`.

#### Example

```ts
import { mergeExcludeGlobs } from "repo-contract/config"

const exclude = mergeExcludeGlobs(["src/generated/**"]) // the defaults plus yours
```
