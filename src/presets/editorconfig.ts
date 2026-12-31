import type { CheckDefinitionConfig } from "../types.js"
import { ownOptions, shownValue } from "./rules/option-checks.js"
import { scriptFindingsPolicy } from "./shared/script-findings.js"
import { getIsStringList } from "../parsing/get-is-string-list.js"

/** Options accepted by {@link createEditorconfigCheck}. */
export interface EditorconfigOptions {
  /**
   * Files or directories to check, relative to the repository root.
   * @defaultValue `[]` (every file git tracks or would track)
   */
  readonly paths?: readonly string[]
  /**
   * Globs for paths not to check, matched against each path relative to the repository root, such as `"vendor/**"`:
   * `*` and `?` stay inside one directory, `**` crosses them, and `\x` is the literal x. editorconfig-checker's `Exclude`
   * takes regular expressions; globs here mean no pattern can backtrack. They add to the default excludes, which
   * `ignoreDefaults` turns off.
   * @defaultValue `[]`
   */
  readonly exclude?: readonly string[]
  /**
   * Check the paths the default excludes leave out too, as editorconfig-checker's `IgnoreDefaults` does. The defaults are
   * editorconfig-checker's own project rules at v4.1.0: version control folders, lock and generated files, logs, patches,
   * source maps and minified files.
   * @defaultValue `false`
   */
  readonly ignoreDefaults?: boolean
}

/**
 * The paths `editorconfig` skips unless `ignoreDefaults` is set: editorconfig-checker's own project rules at
 * v4.1.0 (its README, "Default Excludes", read 2026-12-23), for version control folders, lock and generated files,
 * logs, patches, source maps and minified files, written as globs. Its list of binary extensions is not copied: a
 * file with a NUL byte in its first 8000 bytes is skipped as binary instead, as git decides.
 */
const DEFAULT_EXCLUDES: readonly string[] = [
  "**/.git/**",
  "**/.jj/**",
  "**/.github/workflows/actions.lock",
  "**/Cargo.lock",
  "**/target/**",
  "**/composer.lock",
  "**/Gemfile.lock",
  "**/go.mod",
  "**/go.sum",
  "**/go.work",
  "**/go.work.sum",
  "**/gradle/wrapper/gradle-wrapper.properties",
  "**/gradlew",
  "**/gradlew.bat",
  "**/gradle.lockfile",
  "**/buildscript-gradle.lockfile",
  "**/.mvn/wrapper/maven-wrapper.properties",
  "**/.mvn/wrapper/MavenWrapperDownloader.java",
  "**/mvnw",
  "**/mvnw.cmd",
  "**/node_modules/**",
  "**/npm-shrinkwrap.json",
  "**/package-lock.json",
  "**/Pipfile.lock",
  "**/poetry.lock",
  "**/pnpm-lock.yaml",
  "**/.terraform.lock.hcl",
  "**/uv.lock",
  "**/buf.lock",
  "**/*.pnp.js",
  "**/*.pnp.cjs",
  "**/*.pnp.loader.mjs",
  "**/.yarn/**",
  "**/yarn.lock",
  "**/.ansible/**",
  "**/*.avif",
  "**/*.svg",
  "**/*.gpg",
  "**/*.log",
  "**/*.patch",
  "**/*.css.map",
  "**/*.js.map",
  "**/*min.css",
  "**/*min.js",
  "**/*~",
]

/** The longest `exclude` glob accepted. */
const MAX_GLOB_LENGTH = 200

/**
 * Files follow `.editorconfig` (the EditorConfig specification). The check runs `repo-contract editorconfig`, which loads
 * your project's `editorconfig` package, the EditorConfig core library, to find each file's properties, and checks
 * every file git tracks or would track. Each finding names the file, the first line that breaks the property and how
 * many more do. A repository with no `.editorconfig` at its root fails, since no rule would apply.
 *
 * It checks the properties editorconfig-checker checks, the way its v4.1.0 source does: `end_of_line` (`lf`, `crlf`,
 * `cr`), `insert_final_newline`, `trim_trailing_whitespace`, `indent_style` and `indent_size` (with its patterns: with
 * spaces, whole `indent_size` steps and no tab; with tabs, only a block comment's ` *` after them),
 * `max_line_length` (characters under a `utf-8` or `utf-8-bom` charset, otherwise UTF-8 bytes, as it counts) and
 * `charset`. A charset is judged from the bytes alone: a byte order mark, valid UTF-8 (ASCII counts as UTF-8 and as
 * `latin1`), or other 8-bit text (which counts as `latin1`). A UTF-16 file is decoded, by its byte order mark or by
 * the `utf-16be` or `utf-16le` charset it has, before its lines are checked; 8-bit text under a UTF-16 charset is not
 * judged, and a UTF-32 file is judged on its charset only. Like editorconfig-checker, it does not check `tab_width`,
 * `spelling_language`, or `indent_size` under `indent_style = tab`.
 *
 * It skips what editorconfig-checker skips: its default excludes (unless `ignoreDefaults`), your
 * `exclude` patterns, links, binary files (a NUL byte in the first 8000 bytes), a file whose first line holds
 * `editorconfig-checker-disable-file`, and lines marked `editorconfig-checker-disable-line`, the line after
 * `editorconfig-checker-disable-next-line`, and lines from `editorconfig-checker-disable` to
 * `editorconfig-checker-enable`. A block comment's ` *` line is not counted as wrong indentation.
 *
 * Without the `editorconfig` package installed the check fails with one finding: "The editorconfig package is not
 * installed. Run: npm install --save-dev editorconfig".
 * @remarks
 * Nothing is downloaded at check time. The `editorconfig-checker` npm package is a launcher that fetches its binary
 * from GitHub on first run without checking a hash, so this preset does not use it.
 * @param options - configuration for this check; see {@link EditorconfigOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @throws {RangeError} when `paths` is not a list of non-empty strings that do not start with `-`, an `exclude`
 * entry is not a safe regular expression, or `ignoreDefaults` is not a boolean.
 * @example
 * ```ts
 * import { createEditorconfigCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   editorconfig: createEditorconfigCheck({ paths: ["src", "docs"] }),
 * }
 * ```
 * @beta
 */
export function createEditorconfigCheck(options: EditorconfigOptions = {}): CheckDefinitionConfig {
  options = ownOptions("createEditorconfigCheck", options)
  const { paths: givenPaths = [], exclude: givenExclude = [], ignoreDefaults = false } = options
  const paths: unknown = givenPaths
  if (
    !getIsStringList(paths) ||
    paths.some((entry) => entry.trim() === "" || entry.startsWith("-"))
  ) {
    throw new RangeError(
      `createEditorconfigCheck: paths must be a list of non-empty paths that do not start with "-", got ${shownValue(givenPaths)}.`,
    )
  }
  const exclude: unknown = givenExclude
  if (
    !getIsStringList(exclude) ||
    exclude.some((glob) => glob.trim() === "" || glob.length > MAX_GLOB_LENGTH)
  ) {
    throw new RangeError(
      `createEditorconfigCheck: exclude must be a list of non-empty globs of at most ${String(MAX_GLOB_LENGTH)} characters, got ${shownValue(givenExclude)}.`,
    )
  }
  const ignore: unknown = ignoreDefaults
  if (typeof ignore !== "boolean") {
    throw new RangeError(
      `createEditorconfigCheck: ignoreDefaults must be true or false, got ${shownValue(ignoreDefaults)}.`,
    )
  }

  return {
    run: [
      "repo-contract",
      "editorconfig",
      JSON.stringify({
        paths: [...paths],
        exclude: [...exclude],
        ignoreDefaults: ignore,
        defaultExcludes: DEFAULT_EXCLUDES,
      }),
    ],
    output: { format: "json" },
    policy: scriptFindingsPolicy(
      "The editorconfig check",
      (count) => `${String(count)} file problem(s) against .editorconfig:`,
      { docs: "https://editorconfig.org/" },
    ),
  }
}
