/**
 * A Stryker config that mutates the source directory minus the exclude list, with the settings the
 * `createMutationCheck()` preset expects. Incremental mode is off: the preset judges full, cold runs.
 * @packageDocumentation
 */
import { mergeExcludeGlobs, createExclusionGlobs, sourceGlob } from "./exclude.js"
import type { ToolConfigOptions } from "./types.js"
import { ownFields } from "../parsing/own-fields.js"

/** Options for {@link createStrykerConfig}. */
export interface StrykerConfigOptions extends Pick<ToolConfigOptions, "srcDir" | "exclude"> {
  /**
   * How many mutants Stryker tests at once.
   * @defaultValue `4`
   */
  readonly concurrency?: number
  /**
   * Per-mutant timeout, in milliseconds.
   * @defaultValue `20000`
   */
  readonly timeoutMS?: number
}

/**
 * The Stryker settings the helper sets. Export it as the config's default. Arrays are mutable
 * copies, as Stryker's options type takes.
 */
export interface StrykerConfigFragment {
  /** The test runner; always `"vitest"`. */
  readonly testRunner: "vitest"
  /** How coverage picks the tests for a mutant; always `"perTest"`. */
  readonly coverageAnalysis: "perTest"
  /** Whether static mutants are skipped; always `true` from `createStrykerConfig`. */
  readonly ignoreStatic: boolean
  /** Whether Stryker reuses an earlier run; always `false`. */
  readonly incremental: false
  /** Globs of the files to mutate: the source glob, then the negated excludes. */
  readonly mutate: string[]
  /** The reporters Stryker runs: `json`, `progress` and `clear-text`. */
  readonly reporters: string[]
  /** Where the JSON report goes; the presets read `reports/mutation/mutation.json`. */
  readonly jsonReporter: { readonly fileName: string }
  /** The directory Stryker works in; `.stryker-tmp`. */
  readonly tempDirName: string
  /** How many mutants run at once. */
  readonly concurrency: number
  /** The per-mutant timeout, in milliseconds. */
  readonly timeoutMS: number
  /** `10`. The first, unmutated run reruns the suite with per-test coverage, and Stryker's 5-minute default aborts it on a loaded machine. */
  readonly dryRunTimeoutMinutes: number
}

/**
 * @param name - the option's name, for the message.
 * @param value - the value to check.
 * @returns the value.
 * @throws {RangeError} unless it is a positive whole number.
 */
function positiveWholeNumber(name: string, value: number): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive whole number; got ${String(value)}`)
  }
  return value
}

/**
 * The run settings are the ones repo-contract, env-cap and data-cap share today. `ignoreStatic`
 * is on because a static mutant reruns the whole suite under per-test coverage.
 * @param options - the source directory, exclude list and run limits.
 * @returns the Stryker settings.
 * @throws {RangeError} when `concurrency` or `timeoutMS` is not a positive whole number.
 * @example
 * ```ts
 * // stryker.config.mjs
 * import { createStrykerConfig } from "repo-contract/config/stryker"
 *
 * export default { ...createStrykerConfig({ concurrency: 4 }), thresholds: { break: 80 } }
 * ```
 * @beta
 */
export function createStrykerConfig(options: StrykerConfigOptions = {}): StrykerConfigFragment {
  options = ownFields(options)
  return {
    testRunner: "vitest",
    coverageAnalysis: "perTest",
    ignoreStatic: true,
    incremental: false,
    mutate: [
      sourceGlob(options.srcDir),
      ...createExclusionGlobs(mergeExcludeGlobs(options.exclude)),
    ],
    reporters: ["json", "progress", "clear-text"],
    jsonReporter: { fileName: "reports/mutation/mutation.json" },
    tempDirName: ".stryker-tmp",
    concurrency: positiveWholeNumber("concurrency", options.concurrency ?? 4),
    timeoutMS: positiveWholeNumber("timeoutMS", options.timeoutMS ?? 20_000),
    dryRunTimeoutMinutes: 10,
  }
}
