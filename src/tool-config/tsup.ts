/**
 * A tsup config built from package.json `exports`: one entry per code subpath.
 * @packageDocumentation
 */
import { listEntryPoints } from "./entries.js"
import type { ToolConfigOptions } from "./types.js"
import { ownFields } from "../parsing/own-fields.js"

/** Options for {@link createTsupConfig}. */
export interface TsupConfigOptions extends ToolConfigOptions {
  /**
   * The module formats to build.
   * @defaultValue `["esm", "cjs"]`
   */
  readonly format?: readonly ("esm" | "cjs")[]
  /**
   * The platform esbuild targets.
   * @defaultValue `"node"`
   */
  readonly platform?: "node" | "neutral" | "browser"
  /**
   * The esbuild target, such as the oldest supported Node.
   * @defaultValue `"node22"`
   */
  readonly target?: string
}

/**
 * The tsup settings the helper sets. Spread it into `defineConfig`. Arrays are mutable copies
 * because tsup's `Options` type takes mutable arrays.
 */
export interface TsupConfigFragment {
  /** Built file name to source file, from {@link listEntryPoints}. */
  readonly entry: Record<string, string>
  /** The output formats, copied from the options. */
  readonly format: ("esm" | "cjs")[]
  /** The platform the bundle targets. */
  readonly platform: "node" | "neutral" | "browser"
  /** The language target, such as `"node22"`. */
  readonly target: string
  /** Whether source maps are written; always `true`. */
  readonly sourcemap: boolean
  /** Whether unused code is dropped; always `true`. */
  readonly treeshake: boolean
}

/**
 * The defaults are what repo-contract, env-cap and data-cap build with today. Declarations are
 * left to the caller: all three emit them with `tsc`, so the fragment sets no `dts`.
 * @param options - the manifest and overrides.
 * @returns the tsup settings.
 * @throws {RangeError} when `format` is empty.
 * @throws {TypeError} when the options have an `exists` key; the probe is `checkExists`.
 * @example
 * ```ts
 * // tsup.config.ts
 * import { readFileSync } from "node:fs"
 * import { createTsupConfig } from "repo-contract/config/tsup"
 *
 * const manifest: unknown = JSON.parse(readFileSync("package.json", "utf8"))
 * export default createTsupConfig({ manifest: manifest as { exports?: unknown }, platform: "neutral" })
 * ```
 * @beta
 */
export function createTsupConfig(options: TsupConfigOptions): TsupConfigFragment {
  options = ownFields(options)
  const { format = ["esm", "cjs"], platform = "node", target = "node22" } = options
  if (format.length === 0) {
    throw new RangeError("format needs at least one of esm and cjs")
  }
  return {
    entry: Object.fromEntries(
      listEntryPoints(options.manifest, options).map((entry) => [entry.name, entry.source]),
    ),
    format: [...format],
    platform,
    target,
    sourcemap: true,
    treeshake: true,
  }
}
