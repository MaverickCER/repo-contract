/**
 * A TypeDoc config built from package.json `exports`: one entry point per code subpath.
 * @packageDocumentation
 */
import { listEntryPoints } from "./entries.js"
import { mergeExcludeGlobs } from "./exclude.js"
import type { ToolConfigOptions } from "./types.js"
import { ownFields } from "../parsing/own-fields.js"

/** The TypeDoc settings the helper sets. Arrays are mutable copies, as TypeDoc's options type takes. */
export interface TypedocConfigFragment {
  /** The source file of each code entry point, from `exports`. */
  readonly entryPoints: string[]
  /** Globs TypeDoc leaves out: the default excludes plus the caller's. */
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
 * import { createTypedocConfig } from "repo-contract/config/typedoc"
 *
 * const manifest: unknown = JSON.parse(readFileSync("package.json", "utf8"))
 * export default { ...createTypedocConfig({ manifest: manifest as { exports?: unknown } }), out: "docs/api" }
 * ```
 * @beta
 * @throws {Error} If the manifest's `exports` cannot be turned into entry points; the message names the cause.
 * @throws {TypeError} If an `exclude` glob is blank or starts with `!`, or the options have an `exists` key (the
 * probe is `checkExists`).
 */
export function createTypedocConfig(options: ToolConfigOptions): TypedocConfigFragment {
  options = ownFields(options)
  return {
    entryPoints: listEntryPoints(options.manifest, options).map((entry) => entry.source),
    exclude: [...mergeExcludeGlobs(options.exclude)],
  }
}
