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

##### project

```ts
readonly project: string[];
```

***

### KnipConfigOptions

Options for [knipConfig](#knipconfig).

#### Extends

- [`ToolConfigOptions`](../tool-config.md#toolconfigoptions)

#### Properties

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

##### exists?

```ts
readonly exists?: (path) => boolean;
```

Whether a file exists, relative to the working directory. Defaults to `node:fs`'s `existsSync`; tests pass their own.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `path` | `string` |

###### Returns

`boolean`

###### Default Value

`existsSync` from `node:fs`

###### Inherited from

[`ToolConfigOptions`](../tool-config.md#toolconfigoptions).[`exists`](../tool-config.md#exists-1)

##### extraEntries?

```ts
readonly extraEntries?: readonly string[];
```

More entry files, such as scripts and bins.
Defaults to `[]`: only the `exports` entries.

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

### knipConfig()

```ts
function knipConfig(options): KnipConfigFragment;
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
import { knipConfig } from "repo-contract/config/knip"

const manifest: unknown = JSON.parse(readFileSync("package.json", "utf8"))
export default knipConfig({
  manifest: manifest as { exports?: unknown },
  extraEntries: ["scripts/*.mjs"],
})
```
