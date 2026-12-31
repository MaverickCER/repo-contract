/**
 * A knip config built from package.json `exports`: every code entry point is an entry, and the
 * exclude list leaves the same files out of `project`.
 * @packageDocumentation
 */
import { listEntryPoints } from "./entries.js"
import { mergeExcludeGlobs, createExclusionGlobs, sourceGlob } from "./exclude.js"
import type { ToolConfigOptions } from "./types.js"
import { ownFields } from "../parsing/own-fields.js"

/** Options for {@link createKnipConfig}. */
export interface KnipConfigOptions extends ToolConfigOptions {
  /**
   * More entry files, such as scripts and bins. None by default: only the `exports` entries.
   * @defaultValue `[]`
   */
  readonly extraEntries?: readonly string[]
}

/** The knip settings the helper sets. Arrays are mutable copies, as knip's configuration type takes. */
export interface KnipConfigFragment {
  /** Entry files knip starts from; each is listed once. */
  readonly entry: string[]
  /** Globs of the files knip checks: the source glob, then the negated excludes. */
  readonly project: string[]
}

/**
 * Builds knip settings whose entries are the package's `exports`, so knip reports code no entry point reaches.
 * @param options - the manifest and overrides.
 * @returns the knip settings, with each entry listed once.
 * @example
 * ```ts
 * // knip.config.ts
 * import { readFileSync } from "node:fs"
 * import { createKnipConfig } from "repo-contract/config/knip"
 *
 * const manifest: unknown = JSON.parse(readFileSync("package.json", "utf8"))
 * export default createKnipConfig({
 *   manifest: manifest as { exports?: unknown },
 *   extraEntries: ["scripts/*.mjs"],
 * })
 * ```
 * @beta
 * @throws {Error} If the manifest's `exports` cannot be turned into entry points; the message names the cause.
 * @throws {TypeError} If an `exclude` glob is blank or starts with `!`, `srcDir` names no directory, or the
 * options have an `exists` key (the probe is `checkExists`).
 */
export function createKnipConfig(options: KnipConfigOptions): KnipConfigFragment {
  options = ownFields(options)
  const sources = listEntryPoints(options.manifest, options).map((entry) => entry.source)
  return {
    entry: [...new Set([...sources, ...(options.extraEntries ?? [])])],
    project: [
      sourceGlob(options.srcDir),
      ...createExclusionGlobs(mergeExcludeGlobs(options.exclude)),
    ],
  }
}
