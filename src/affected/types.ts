import type * as TypeScript from "typescript"

/** The TypeScript compiler API, supplied by the caller: this package never imports `typescript` at runtime. */
export type TypeScriptApi = typeof TypeScript

/** How one path differs between the base and the working tree. */
export type ChangeKind = "added" | "modified" | "deleted" | "renamed"

/** One changed path, as reported by the caller (typically from `git diff --name-status -M`). */
export interface ChangedFile {
  /** Repo-relative, forward-slash path. */
  readonly path: string
  /** How the path differs from the base. */
  readonly kind: ChangeKind
  /** For `renamed`: the path the file had at the base. */
  readonly renamedFrom?: string
}

/** The inputs of {@link computeAffected}. Everything is data: this layer reads no file and runs no process. */
export interface ComputeAffectedInput {
  /** The TypeScript compiler API, passed in by the caller. */
  readonly ts: TypeScriptApi
  /** Current contents of every JS/TS module in the project (sources and tests), keyed by repo-relative path. */
  readonly files: ReadonlyMap<string, string>
  /** Base contents of every changed module path that existed at the base (modified, deleted and renamed-from paths). */
  readonly baseFiles: ReadonlyMap<string, string>
  /** Every changed path, module or not. */
  readonly changed: readonly ChangedFile[]
  /**
   * `compilerOptions` for module resolution (`paths`, `baseUrl`, ...). Defaults to bundler resolution.
   * @defaultValue `{ module: ESNext, moduleResolution: Bundler }`
   */
  readonly compilerOptions?: TypeScript.CompilerOptions
  /**
   * Tuning for the analysis; see `AffectedOptions`.
   * @defaultValue `undefined`: every `AffectedOptions` default applies.
   */
  readonly options?: AffectedOptions
  /**
   * When set, the analysis is skipped and everything is reported affected for this reason.
   * @defaultValue `undefined`: the analysis runs.
   */
  readonly fullBecause?: Widening
}

/** Optional tuning. Every default is the conservative choice. */
export interface AffectedOptions {
  /**
   * Globs of non-module files that can never influence a test (default: changesets, changelog, license, codeowners).
   * @defaultValue `DEFAULT_IGNORE`
   */
  readonly ignore?: readonly string[]
  /**
   * Globs of files whose change makes everything affected (default: package manifests, lockfiles, tool configs, CI).
   * @defaultValue `DEFAULT_TRIGGERS`
   */
  readonly triggers?: readonly string[]
  /**
   * Globs of test entry files (default: `*.test.*` and `*.spec.*`).
   * @defaultValue `DEFAULT_TESTS`
   */
  readonly tests?: readonly string[]
  /**
   * Globs of files that are never mutation targets (default: tests, test support and declaration files).
   * @defaultValue `DEFAULT_NOT_MUTATED`
   */
  readonly notMutated?: readonly string[]
  /**
   * Couplings the import graph cannot see: when a changed file matches `when`, every test matching
   * one of `run` is affected. For fixtures, golden files, or anything a test reads without importing.
   * Defaults to `[]`: only the import graph decides.
   * @defaultValue `[]`
   */
  readonly links?: readonly LinkRule[]
}

/**
 * A coupling the import graph cannot see: a changed file matching `when` affects every test matching a glob in `run`.
 */
export interface LinkRule {
  /** A glob; a changed file that matches it triggers the rule. */
  readonly when: string
  /** Globs of the tests to mark affected when `when` matches. */
  readonly run: readonly string[]
}

/** Why a run left the narrow path. */
export interface Widening {
  /** The category of cause. */
  readonly reason: WideningReason
  /** The file (or glob) that caused it. */
  readonly file: string
  /** What got wider: `"full"` for the whole project, otherwise what the file now drags in. */
  readonly to: "full" | "all-exports" | "always-run"
  /** Extra detail about the cause; absent when there is none. */
  readonly detail?: string
}

/**
 * Why an affected run widened. A trigger file changed, or a changed file is not a module and no rule covers it. A file failed to parse, or a dynamic import or side effect hid a dependency. Git failed, the tsconfig could not be read, or a module exists but the `readFile` capability failed on it (`read-failed`).
 */
export type WideningReason =
  | "global-trigger"
  | "unplaced-file"
  | "parse-error"
  | "dynamic-import"
  | "module-side-effect"
  | "git-failed"
  | "read-failed"
  | "tsconfig"

/**
 * What an affected analysis concluded: run only the `affected` part, or the `full` project.
 */
export type AffectedScope = "affected" | "full"

/**
 * What a change reaches: its files and exports, the sources and tests that depend on them, and the mutation targets. It also lists every reason the analysis widened.
 */
export interface AffectedResult {
  /** Whether to run only the `affected` part or the `full` project. */
  readonly scope: AffectedScope
  /**
   * Present when `scope` is `"full"`: the first reason the narrow path was abandoned.
   * @defaultValue `undefined`: set only when `scope` is `"full"`.
   */
  readonly fullBecause?: Widening
  /** Repo-relative paths of every changed file, module or not. */
  readonly changedFiles: readonly string[]
  /** `file#export` for every export whose behavior may differ from the base. */
  readonly changedSymbols: readonly string[]
  /** Non-test modules that depend on a changed symbol (plus the changed modules themselves). */
  readonly affectedSources: readonly string[]
  /** Test entry files to run. */
  readonly affectedTests: readonly string[]
  /** Source files whose mutants are worth re-evaluating: changed sources and their direct symbol dependents. */
  readonly mutateTargets: readonly string[]
  /** Every reason the analysis widened; empty when it stayed narrow. */
  readonly widened: readonly Widening[]
  /** Internal provenance for {@link explainAffected}. */
  readonly causes: ReadonlyMap<string, string>
}
