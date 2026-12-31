# tool-config/knip

A knip config built from package.json `exports`: every code entry point is an entry, and the
exclude list leaves the same files out of `project`.

## Interfaces

### KnipConfigFragment

The knip settings the helper sets. Arrays are mutable copies, as knip's configuration type takes.

#### Properties

##### entry

```ts
readonly entry: string[];
```

Entry files knip starts from; each is listed once.

##### project

```ts
readonly project: string[];
```

Globs of the files knip checks: the source glob, then the negated excludes.

***

### KnipConfigOptions

Options for [createKnipConfig](#createknipconfig).

#### Extends

- [`ToolConfigOptions`](../tool-config.md#toolconfigoptions)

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

###### Inherited from

[`ToolConfigOptions`](../tool-config.md#toolconfigoptions).[`checkExists`](../tool-config.md#checkexists-1)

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

##### extraEntries?

```ts
readonly extraEntries?: readonly string[];
```

More entry files, such as scripts and bins. None by default: only the `exports` entries.

###### Default Value

`[]`

##### manifest

```ts
readonly manifest: PackageManifest;
```

The parsed package.json. Its `exports` decide the entry points.

###### Inherited from

[`ToolConfigOptions`](../tool-config.md#toolconfigoptions).[`manifest`](../tool-config.md#manifest)

##### sources?

```ts
readonly sources?: Readonly<Record<string, string>>;
```

The source file per `exports` subpath, where the convention does not hold, such as `{ ".": "src/runtime/index.ts" }`.
Defaults to `{}`: `"."` is `<srcDir>/index.ts` and `"./x"` is `<srcDir>/x/index.ts`, else `<srcDir>/x.ts`.

###### Default Value

`{}`

###### Inherited from

[`ToolConfigOptions`](../tool-config.md#toolconfigoptions).[`sources`](../tool-config.md#sources-1)

##### srcDir?

```ts
readonly srcDir?: string;
```

The source directory. Defaults to `"src"`.

###### Default Value

`"src"`

###### Inherited from

[`ToolConfigOptions`](../tool-config.md#toolconfigoptions).[`srcDir`](../tool-config.md#srcdir-1)

## Functions

### createKnipConfig()

```ts
function createKnipConfig(options): KnipConfigFragment;
```

**`Beta`**

Builds knip settings whose entries are the package's `exports`, so knip reports code no entry point reaches.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`KnipConfigOptions`](#knipconfigoptions) | the manifest and overrides. |

#### Returns

[`KnipConfigFragment`](#knipconfigfragment)

the knip settings, with each entry listed once.

#### Example

```ts
// knip.config.ts
import { readFileSync } from "node:fs"
import { createKnipConfig } from "repo-contract/config/knip"

const manifest: unknown = JSON.parse(readFileSync("package.json", "utf8"))
export default createKnipConfig({
  manifest: manifest as { exports?: unknown },
  extraEntries: ["scripts/*.mjs"],
})
```

#### Throws

If the manifest's `exports` cannot be turned into entry points; the message names the cause.

#### Throws

If an `exclude` glob is blank or starts with `!`, `srcDir` names no directory, or the
options have an `exists` key (the probe is `checkExists`).
