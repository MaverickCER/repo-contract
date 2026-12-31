import { computeAffected, isModulePath } from "./compute-affected.js"
import { readFailure } from "./read-failure.js"
import { loadCompilerOptions } from "./tsconfig.js"
import type {
  AffectedOptions,
  AffectedResult,
  ChangedFile,
  TypeScriptApi,
  Widening,
} from "./types.js"
import type * as TypeScript from "typescript"
import { ownEntry } from "../parsing/own-fields.js"

/** The two things the collector needs from the machine, supplied by the caller. */
export interface GitCapabilities {
  /** Runs `git <args>` in the repository; resolves to stdout, or `undefined` if git exits non-zero. */
  runGit(args: readonly string[]): Promise<string | undefined>
  /**
   * Reads a repo-relative file from the working tree. Resolves to `undefined` only when the file does not exist;
   * rejects when it exists but cannot be read, which widens the result to `"full"` (`read-failed`).
   * `readTextIfPresent` from `repo-contract/helpers` has this contract.
   */
  readFile(path: string): Promise<string | undefined>
}

/**
 * What {@link computeAffectedFromGit} needs: the TypeScript API, git and file access, and optionally the base ref, compiler options and affected settings.
 */
export interface ComputeAffectedFromGitInput {
  /** The TypeScript compiler API, passed in by the caller. */
  readonly ts: TypeScriptApi
  /** The git and file-read functions the caller supplies. */
  readonly capabilities: GitCapabilities
  /**
   * The ref to compare against. Defaults to the upstream branch, then `origin/main`, then `origin/master`.
   * @defaultValue `undefined`: compares against the merge-base with the upstream branch, then `origin/main`, then `origin/master`.
   */
  readonly base?: string
  /**
   * Compiler options for module resolution. When absent they are read from the tsconfig.
   * @defaultValue `undefined`: read from the tsconfig named by `tsconfig`.
   */
  readonly compilerOptions?: TypeScript.CompilerOptions
  /**
   * The tsconfig to read the options from (default `tsconfig.json`, which may be absent).
   * @defaultValue `"tsconfig.json"`
   */
  readonly tsconfig?: string
  /**
   * Tuning for the analysis; see `AffectedOptions`.
   * @defaultValue `undefined`: every `AffectedOptions` default applies.
   */
  readonly options?: AffectedOptions
}

const DEFAULT_BASES = ["@{upstream}", "origin/main", "origin/master"]

const STATUS_KINDS: Readonly<Record<string, ChangedFile["kind"]>> = {
  M: "modified",
  T: "modified",
  A: "added",
  D: "deleted",
}

/**
 * Parses `git diff --name-status -M -z` output.
 * @param output - The NUL-separated output.
 * @returns The changes, or `undefined` if any entry is not understood (never a partial guess).
 * @example
 * ```ts
 * import { parseNameStatus } from "repo-contract/affected"
 *
 * // The output of `git diff --name-status -z <base>`.
 * const changed = parseNameStatus("M\0src/a.ts\0R100\0src/old.ts\0src/new.ts\0")
 * ```
 * @remarks
 * Never throws. Output it does not understand gives `undefined`, not a partial list.
 */
export function parseNameStatus(output: string): ChangedFile[] | undefined {
  const tokens = output.split("\0")
  if (tokens[tokens.length - 1] === "") {
    tokens.pop()
  }
  const changes: ChangedFile[] = []
  // Entries have different lengths (a rename carries two paths), so remember how far the last one reached.
  let reached = 0
  for (const [index, token] of tokens.entries()) {
    if (index < reached) {
      continue
    }
    const status = token.charAt(0)
    const first = tokens[index + 1]
    if (first === undefined || first === "") {
      return undefined
    }
    if (status === "R" || status === "C") {
      const second = tokens[index + 2]
      if (second === undefined || second === "") {
        return undefined
      }
      changes.push(
        status === "R"
          ? { path: second, kind: "renamed", renamedFrom: first }
          : { path: second, kind: "added" },
      )
      reached = index + 3
      continue
    }
    const kind = ownEntry(STATUS_KINDS, status)
    if (kind === undefined) {
      return undefined
    }
    changes.push({ path: first, kind })
    reached = index + 2
  }
  return changes
}

const failure = (file: string, detail: string): Widening => ({
  reason: "git-failed",
  file,
  to: "full",
  detail,
})

const names = (output: string): string[] => output.split("\0").filter((name) => name !== "")

/**
 * Computes the affected set for the working tree against a base, using git and file reads the
 * caller supplies. Anything git cannot answer makes the result `"full"`.
 * @param input - The TypeScript API, the capabilities and optional tuning.
 * @returns The affected sets, as from `computeAffected`.
 * @example
 * ```ts
 * import { execFile } from "node:child_process"
 * import { promisify } from "node:util"
 * import ts from "typescript"
 * import { computeAffectedFromGit, explainAffected } from "repo-contract/affected"
 * import { readTextIfPresent } from "repo-contract/helpers"
 *
 * const run = promisify(execFile)
 * const capabilities = {
 *   runGit: (args: readonly string[]) =>
 *     run("git", [...args], { maxBuffer: 64 * 1024 * 1024 }).then(({ stdout }) => stdout, () => undefined),
 *   readFile: readTextIfPresent,
 * }
 * const result = await computeAffectedFromGit({ ts, capabilities, base: "origin/main" })
 * for (const line of explainAffected(result)) console.log(line)
 * ```
 * @throws {TypeError} (as a rejection) when `capabilities` has a `git` key; the git runner is `runGit`.
 */
export async function computeAffectedFromGit(
  input: ComputeAffectedFromGitInput,
): Promise<AffectedResult> {
  if (Object.hasOwn(input.capabilities, "git")) {
    throw new TypeError(
      'computeAffectedFromGit takes no "git" capability; pass the git runner as "runGit"',
    )
  }
  const runGit = (args: readonly string[]): Promise<string | undefined> =>
    input.capabilities.runGit(args)
  const readFile = (path: string): Promise<string | undefined> => input.capabilities.readFile(path)
  const base = await resolveBase(runGit, input.base)

  const listing = await runGit(["ls-files", "--cached", "--others", "--exclude-standard", "-z"])
  const modules =
    listing === undefined ? new Map<string, string>() : await readModules(listing, readFile)
  const files = modules instanceof Map ? modules : new Map<string, string>()
  const loaded =
    input.compilerOptions === undefined
      ? await loadCompilerOptions({ ts: input.ts, readFile, file: input.tsconfig })
      : { options: input.compilerOptions }
  const compilerOptions = "options" in loaded ? loaded.options : undefined
  const common = {
    ts: input.ts,
    files,
    compilerOptions,
    options: input.options,
  }
  const full = (fullBecause: Widening): AffectedResult =>
    computeAffected({ ...common, baseFiles: new Map(), changed: [], fullBecause })

  if (base === undefined) {
    return full(
      input.base === undefined
        ? failure("merge-base", "no base to compare against")
        : failure(input.base, "base ref could not be resolved"),
    )
  }
  if (listing === undefined) {
    return full(failure("ls-files", "could not list the repository's files"))
  }
  if (!(modules instanceof Map)) {
    return full(modules.because)
  }
  if ("because" in loaded) {
    return full(loaded.because)
  }
  const diff = await runGit(["diff", "--name-status", "-M", "-z", "--no-ext-diff", base])
  if (diff === undefined) {
    return full(failure("diff", "could not diff against the base"))
  }
  const tracked = parseNameStatus(diff)
  if (tracked === undefined) {
    return full(failure("diff", "unrecognised name-status output"))
  }
  const untracked = await runGit(["ls-files", "--others", "--exclude-standard", "-z"])
  if (untracked === undefined) {
    return full(failure("ls-files", "could not list untracked files"))
  }
  const changed = [
    ...tracked,
    ...names(untracked).map((path): ChangedFile => ({ path, kind: "added" })),
  ]

  const baseFiles = await readBases(runGit, base, changed)
  return computeAffected({ ...common, baseFiles, changed })
}

/**
 * Finds the commit to compare against.
 * @param git - The git capability.
 * @param given - An explicit ref, which is never silently replaced by a default.
 * @returns The merge-base commit, or `undefined` if none could be found.
 */
async function resolveBase(
  git: GitCapabilities["runGit"],
  given: string | undefined,
): Promise<string | undefined> {
  for (const ref of given === undefined ? DEFAULT_BASES : [given]) {
    const sha = (await git(["merge-base", ref, "HEAD"]))?.trim()
    if (sha !== undefined && sha !== "") {
      return sha
    }
  }
  return undefined
}

/**
 * Reads every JS/TS module in a file listing.
 * @param listing - NUL-separated paths from `git ls-files -z`.
 * @param readFile - The file capability.
 * @returns The modules by path, leaving out those that do not exist; or, when a module exists but cannot be read, why
 * the result widens. A module left out silently would drop its edges and narrow the selection.
 */
async function readModules(
  listing: string,
  readFile: (path: string) => Promise<string | undefined>,
): Promise<Map<string, string> | { readonly because: Widening }> {
  const files = new Map<string, string>()
  for (const path of names(listing).filter(isModulePath)) {
    let content: string | undefined
    try {
      content = await readFile(path)
    } catch (error) {
      return { because: readFailure(path, error) }
    }
    if (content !== undefined) {
      files.set(path, content)
    }
  }
  return files
}

/**
 * Reads, from git, the base content of every changed module that existed at the base.
 * @param git - The git capability.
 * @param base - The commit compared against.
 * @param changed - Every change.
 * @returns The base contents by path (a module whose base cannot be read is absent).
 */
async function readBases(
  git: GitCapabilities["runGit"],
  base: string,
  changed: readonly ChangedFile[],
): Promise<Map<string, string>> {
  const baseFiles = new Map<string, string>()
  for (const change of changed) {
    const path = change.renamedFrom ?? change.path
    if (change.kind !== "added" && isModulePath(path)) {
      const content = await git(["show", `${base}:${path}`])
      if (content !== undefined) {
        baseFiles.set(path, content)
      }
    }
  }
  return baseFiles
}
