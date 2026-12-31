/**
 * A Vitest config whose coverage writes what the `createCoverageCheck()` and `createCrapCheck()` presets read, over the
 * source directory minus the exclude list.
 * @packageDocumentation
 */
import { mergeExcludeGlobs, sourceGlob } from "./exclude.js"
import type { ToolConfigOptions } from "./types.js"
import { ownFields } from "../parsing/own-fields.js"

/** Options for {@link createVitestConfig}. */
export interface VitestConfigOptions extends Pick<ToolConfigOptions, "srcDir" | "exclude"> {
  /**
   * Test file globs.
   * @defaultValue `["test/**\/*.test.ts"]`
   */
  readonly include?: readonly string[]
}

/** A coverage report format the fragment names. */
export type CoverageReporterName = "text" | "html" | "lcov" | "json" | "json-summary"

/**
 * The Vitest settings the helper sets. Pass it to `defineConfig` or `mergeConfig`. Arrays are
 * mutable copies, as Vitest's config type takes.
 */
export interface VitestConfigFragment {
  /** The `test` block to merge into the Vitest config: test globs and coverage settings. */
  readonly test: {
    readonly include: string[]
    readonly coverage: {
      readonly provider: "v8"
      /** Includes `json-summary` and `json`, which the presets read. */
      readonly reporter: CoverageReporterName[]
      /** `createCoverageCheck()`: the presets read `coverage/coverage-summary.json` and `coverage/coverage-final.json`. */
      readonly reportsDirectory: string
      readonly reportOnFailure: boolean
      readonly include: string[]
      readonly exclude: string[]
    }
  }
}

/**
 * `reportOnFailure` is on so a failing run still leaves a summary for the `createCoverageCheck()` preset to
 * judge, rather than a stale one from an earlier run.
 * @param options - the source directory, test globs and exclude list.
 * @returns the Vitest settings.
 * @example
 * ```ts
 * // vitest.config.ts
 * import { createVitestConfig } from "repo-contract/config/vitest"
 *
 * export default createVitestConfig({ include: ["test/unit/*.test.ts"] })
 * ```
 * @beta
 * @throws {TypeError} If an `exclude` glob is blank or starts with `!`, or `srcDir` names no directory.
 */
export function createVitestConfig(options: VitestConfigOptions = {}): VitestConfigFragment {
  options = ownFields(options)
  return {
    test: {
      include: [...(options.include ?? ["test/**/*.test.ts"])],
      coverage: {
        provider: "v8",
        reporter: ["text", "html", "lcov", "json", "json-summary"],
        reportsDirectory: "coverage",
        reportOnFailure: true,
        include: [sourceGlob(options.srcDir)],
        exclude: [...mergeExcludeGlobs(options.exclude)],
      },
    },
  }
}
