# tool-config/tsup

A tsup config built from package.json `exports`: one entry per code subpath.

## Interfaces

### TsupConfigFragment

The tsup settings the helper sets. Spread it into `defineConfig`. Arrays are mutable copies
because tsup's `Options` type takes mutable arrays.

#### Properties

##### entry

```ts
readonly entry: Record<string, string>;
```

Built file name to source file, from [listEntryPoints](../tool-config.md#listentrypoints).

##### format

```ts
readonly format: ("esm" | "cjs")[];
```

The output formats, copied from the options.

##### platform

```ts
readonly platform: "node" | "neutral" | "browser";
```

The platform the bundle targets.

##### sourcemap

```ts
readonly sourcemap: boolean;
```

Whether source maps are written; always `true`.

##### target

```ts
readonly target: string;
```

The language target, such as `"node22"`.

##### treeshake

```ts
readonly treeshake: boolean;
```

Whether unused code is dropped; always `true`.

***

### TsupConfigOptions

Options for [createTsupConfig](#createtsupconfig).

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

##### format?

```ts
readonly format?: readonly ("esm" | "cjs")[];
```

The module formats to build.

###### Default Value

`["esm", "cjs"]`

##### manifest

```ts
readonly manifest: PackageManifest;
```

The parsed package.json. Its `exports` decide the entry points.

###### Inherited from

[`ToolConfigOptions`](../tool-config.md#toolconfigoptions).[`manifest`](../tool-config.md#manifest)

##### platform?

```ts
readonly platform?: "node" | "neutral" | "browser";
```

The platform esbuild targets.

###### Default Value

`"node"`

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

##### target?

```ts
readonly target?: string;
```

The esbuild target, such as the oldest supported Node.

###### Default Value

`"node22"`

## Functions

### createTsupConfig()

```ts
function createTsupConfig(options): TsupConfigFragment;
```

**`Beta`**

The defaults are what repo-contract, env-cap and data-cap build with today. Declarations are
left to the caller: all three emit them with `tsc`, so the fragment sets no `dts`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`TsupConfigOptions`](#tsupconfigoptions) | the manifest and overrides. |

#### Returns

[`TsupConfigFragment`](#tsupconfigfragment)

the tsup settings.

#### Throws

when `format` is empty.

#### Throws

when the options have an `exists` key; the probe is `checkExists`.

#### Example

```ts
// tsup.config.ts
import { readFileSync } from "node:fs"
import { createTsupConfig } from "repo-contract/config/tsup"

const manifest: unknown = JSON.parse(readFileSync("package.json", "utf8"))
export default createTsupConfig({ manifest: manifest as { exports?: unknown }, platform: "neutral" })
```
