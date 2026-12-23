/** The package.json fields the config helpers read. Pass the parsed file. */
export interface PackageManifest {
  readonly name?: string
  readonly exports?: unknown
  readonly main?: string
  readonly module?: string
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
   * Whether a file exists, relative to the working directory. Defaults to `node:fs`'s `existsSync`; tests pass their own.
   * @defaultValue `existsSync` from `node:fs`
   */
  readonly exists?: (path: string) => boolean
}

/**
 * Globs every helper leaves out: tests, mocks, fixtures and declarations. Each starts with `**`
 * so it matches under any source directory.
 */
export const DEFAULT_EXCLUDE: readonly string[] = Object.freeze([
  "**/*.{test,spec}.{ts,tsx}",
  "**/__tests__/**",
  "**/__mocks__/**",
  "**/fixtures/**",
  "**/__fixtures__/**",
  "**/*.d.ts",
])
