/**
 * A knip config built from package.json `exports`: every code entry point is an entry, and the
 * exclude list leaves the same files out of `project`.
 * @packageDocumentation
 */
import { entries } from "./entries.js"
import { excludeGlobs, negateGlobs, sourceGlob } from "./exclude.js"
import type { ToolConfigOptions } from "./types.js"

/** Options for {@link knipConfig}. */
export interface KnipConfigOptions extends ToolConfigOptions {
  /**
   * More entry files, such as scripts and bins.
   * Defaults to `[]`: only the `exports` entries.
   */
  readonly extraEntries?: readonly string[]
}

/** The knip settings the helper sets. Arrays are mutable copies, as knip's configuration type takes. */
export interface KnipConfigFragment {
  readonly entry: string[]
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
 * import { knipConfig } from "repo-contract/config/knip"
 *
 * const manifest: unknown = JSON.parse(readFileSync("package.json", "utf8"))
 * export default knipConfig({
 *   manifest: manifest as { exports?: unknown },
 *   extraEntries: ["scripts/*.mjs"],
 * })
 * ```
 * @beta
 */
export function knipConfig(options: KnipConfigOptions): KnipConfigFragment {
  const sources = entries(options.manifest, options).map((entry) => entry.source)
  return {
    entry: [...new Set([...sources, ...(options.extraEntries ?? [])])],
    project: [sourceGlob(options.srcDir), ...negateGlobs(excludeGlobs(options.exclude))],
  }
}
