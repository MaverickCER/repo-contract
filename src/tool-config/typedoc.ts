/**
 * A TypeDoc config built from package.json `exports`: one entry point per code subpath.
 * @packageDocumentation
 */
import { entries } from "./entries.js"
import { excludeGlobs } from "./exclude.js"
import type { ToolConfigOptions } from "./types.js"

/** The TypeDoc settings the helper sets. Arrays are mutable copies, as TypeDoc's options type takes. */
export interface TypedocConfigFragment {
  readonly entryPoints: string[]
  readonly exclude: string[]
}

/**
 * Builds TypeDoc settings whose entry points are the package's `exports`, so the API docs cover what npm ships.
 * @param options - the manifest and overrides.
 * @returns the TypeDoc settings.
 * @example
 * ```ts
 * // typedoc.config.mjs
 * import { readFileSync } from "node:fs"
 * import { typedocConfig } from "repo-contract/config/typedoc"
 *
 * const manifest: unknown = JSON.parse(readFileSync("package.json", "utf8"))
 * export default { ...typedocConfig({ manifest: manifest as { exports?: unknown } }), out: "docs/api" }
 * ```
 * @beta
 */
export function typedocConfig(options: ToolConfigOptions): TypedocConfigFragment {
  return {
    entryPoints: entries(options.manifest, options).map((entry) => entry.source),
    exclude: [...excludeGlobs(options.exclude)],
  }
}
