/** The package.json fields the config helpers read. Pass the parsed file. */
export interface PackageManifest {
  /**
   * The package name.
   * @defaultValue `undefined`: the field is absent
   */
  readonly name?: string
  /**
   * The `exports` field as written; it decides the entry points.
   * @defaultValue `undefined`: the field is absent
   */
  readonly exports?: unknown
  /**
   * The `main` field; stands in for `"."` when `exports` is absent.
   * @defaultValue `undefined`: the field is absent
   */
  readonly main?: string
  /**
   * The `module` field; used for `"."` when `exports` and `main` are absent.
   * @defaultValue `undefined`: the field is absent
   */
  readonly module?: string
  /**
   * The `types` field.
   * @defaultValue `undefined`: the field is absent
   */
  readonly types?: string
}

/** One code entry point, from one `exports` subpath. */
export interface EntryPoint {
  /** The `exports` key, such as `"."` or `"./helpers"`. */
  readonly subpath: string
  /** The built file's path under the build directory, without extension, such as `"index"` or `"config/tsup"`. */
  readonly name: string
  /** The source file that builds it, such as `"src/helpers/index.ts"`. */
  readonly source: string
}

/** What every config helper takes. */
export interface ToolConfigOptions {
  /** The parsed package.json. Its `exports` decide the entry points. */
  readonly manifest: PackageManifest
  /**
   * The source file per `exports` subpath, where the convention does not hold, such as `{ ".": "src/runtime/index.ts" }`.
   * Defaults to `{}`: `"."` is `<srcDir>/index.ts` and `"./x"` is `<srcDir>/x/index.ts`, else `<srcDir>/x.ts`.
   * @defaultValue `{}`
   */
  readonly sources?: Readonly<Record<string, string>>
  /**
   * The source directory. Defaults to `"src"`.
   * @defaultValue `"src"`
   */
  readonly srcDir?: string
  /**
   * Globs left out of the build's checks: mutation targets, coverage and dead-code analysis. Added to {@link DEFAULT_EXCLUDE}.
   * Defaults to `[]`: only `DEFAULT_EXCLUDE` is left out.
   * @defaultValue `[]`
   */
  readonly exclude?: readonly string[]
  /**
   * Whether a file exists, relative to the working directory. Defaults to `getHasPath`, which answers `false` only
   * when the file is not there and throws `FileUnreadableError` when it cannot be inspected; tests pass their own.
   * @defaultValue `getHasPath` from `repo-contract/helpers`
   */
  readonly checkExists?: (path: string) => boolean
}

/**
 * Globs every helper leaves out: tests, mocks, fixtures and declarations. Each starts with `**`
 * so it matches under any source directory.
 * @example
 * ```ts
 * import { DEFAULT_EXCLUDE, mergeExcludeGlobs } from "repo-contract/config"
 *
 * // The same list with one more glob added, as every config helper builds it.
 * const globs = mergeExcludeGlobs(["src/generated/**"])
 * console.log(DEFAULT_EXCLUDE.length < globs.length)
 * ```
 */
export const DEFAULT_EXCLUDE: readonly string[] = Object.freeze([
  "**/*.{test,spec}.{ts,tsx}",
  "**/__tests__/**",
  "**/__mocks__/**",
  "**/fixtures/**",
  "**/__fixtures__/**",
  "**/*.d.ts",
])
