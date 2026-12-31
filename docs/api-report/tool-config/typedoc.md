# tool-config/typedoc

A TypeDoc config built from package.json `exports`: one entry point per code subpath.

## Interfaces

### TypedocConfigFragment

The TypeDoc settings the helper sets. Arrays are mutable copies, as TypeDoc's options type takes.

#### Properties

##### entryPoints

```ts
readonly entryPoints: string[];
```

The source file of each code entry point, from `exports`.

##### exclude

```ts
readonly exclude: string[];
```

Globs TypeDoc leaves out: the default excludes plus the caller's.

## Functions

### createTypedocConfig()

```ts
function createTypedocConfig(options): TypedocConfigFragment;
```

**`Beta`**

Builds TypeDoc settings whose entry points are the package's `exports`, so the API docs cover what npm ships.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`ToolConfigOptions`](../tool-config.md#toolconfigoptions) | the manifest and overrides. |

#### Returns

[`TypedocConfigFragment`](#typedocconfigfragment)

the TypeDoc settings.

#### Example

```ts
// typedoc.config.mjs
import { readFileSync } from "node:fs"
import { createTypedocConfig } from "repo-contract/config/typedoc"

const manifest: unknown = JSON.parse(readFileSync("package.json", "utf8"))
export default { ...createTypedocConfig({ manifest: manifest as { exports?: unknown } }), out: "docs/api" }
```

#### Throws

If the manifest's `exports` cannot be turned into entry points; the message names the cause.

#### Throws

If an `exclude` glob is blank or starts with `!`, or the options have an `exists` key (the
probe is `checkExists`).
