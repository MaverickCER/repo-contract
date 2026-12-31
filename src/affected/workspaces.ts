import { globMatch } from "../helpers/glob-match.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { parseOwnJson } from "../parsing/own-fields.js"

/** The package managers whose workspace layouts are read. */
export type PackageManager = "npm" | "pnpm" | "yarn"

/** One workspace package of a monorepo. */
export interface Workspace {
  /** The `name` in its `package.json`. */
  readonly name: string
  /** Its directory, relative to the repository root, slash-separated. */
  readonly dir: string
  /** The names of the other workspaces it depends on, in any dependency field. */
  readonly dependsOn: readonly string[]
}

/** The workspaces of a monorepo, in directory order. */
export interface WorkspaceLayout {
  /** Which package manager's rules the layout follows. */
  readonly manager: PackageManager
  /** The workspace globs the root declares, as written, exclusions included. */
  readonly patterns: readonly string[]
  /** Every workspace, sorted by directory. */
  readonly workspaces: readonly Workspace[]
}

/** The result of {@link readWorkspaces}. */
export type WorkspaceRead =
  | { readonly ok: true; readonly layout: WorkspaceLayout }
  | { readonly ok: false; readonly error: string }

const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
] as const

/**
 * @param text - A `package.json`'s text.
 * @returns Its parsed object, or `undefined` when it is not a JSON object.
 */
function parseObject(text: string): Readonly<Record<string, unknown>> | undefined {
  try {
    const parsed: unknown = parseOwnJson(text)
    if (getIsObject(parsed) && !Array.isArray(parsed)) return parsed
  } catch {
    // Not JSON: the same as JSON that is no object.
  }
  return undefined
}

/**
 * Reads the `packages:` list of a `pnpm-workspace.yaml`. Only that list matters here, so this is a
 * line reader, not a YAML parser.
 * @param yaml - The file's text.
 * @returns The globs under `packages:`, unquoted and without comments.
 */
function pnpmPatterns(yaml: string): string[] {
  const patterns: string[] = []
  let inPackages = false
  for (const line of yaml.split(/\r?\n/)) {
    const content = line.replace(/\s#.*/, "").trimEnd()
    const item = /^\s*-\s+(\S.*)/.exec(content)?.[1]
    if (item !== undefined) {
      if (inPackages) patterns.push(item.replace(/^(['"])(.*)\1$/, "$2"))
    } else if (/^[^\s#]/.test(content)) {
      // A key at the start of a line opens its own list and ends the one before it.
      inPackages = content === "packages:"
    }
  }
  return patterns
}

/**
 * @param pattern - A workspace glob as written.
 * @returns The glob without a leading `./` or a trailing `/`.
 */
function normalize(pattern: string): string {
  // Cut at the last segment that has text: a `/+$` pattern takes quadratic time on a long run of slashes.
  const segments = pattern.replace(/^\.\//, "").split("/")
  const last = segments.map((segment) => segment !== "").lastIndexOf(true)
  return segments.slice(0, last + 1).join("/")
}

/**
 * @param root - The root `package.json`.
 * @param files - Every file given.
 * @returns The package manager the repository uses.
 */
function managerOf(
  root: Readonly<Record<string, unknown>>,
  files: Readonly<Record<string, string>>,
) {
  const { packageManager } = root
  const getIsDeclared = (name: string): boolean =>
    typeof packageManager === "string" && packageManager.startsWith(`${name}@`)
  if ("pnpm-workspace.yaml" in files || getIsDeclared("pnpm") || "pnpm-lock.yaml" in files) {
    return "pnpm"
  }
  if (getIsDeclared("yarn") || "yarn.lock" in files) return "yarn"
  return "npm"
}

/**
 * Reads a monorepo's workspaces from its files. It is pure: the caller lists and reads the files,
 * so the library touches neither the disk nor the environment. Give it the text of the root
 * `package.json`, of `pnpm-workspace.yaml` when there is one, and of every other `package.json`,
 * under their paths relative to the root. Any lock file may be listed with any text, to show which
 * package manager the repository uses.
 * @param files - Relative path to file text.
 * @returns The layout, or what is wrong with the files and how to fix it.
 * @example
 * ```ts
 * import { readWorkspaces } from "repo-contract/affected"
 *
 * const read = readWorkspaces({
 *   "package.json": JSON.stringify({ name: "root", workspaces: ["packages/*"] }),
 *   "packages/a/package.json": JSON.stringify({ name: "a" }),
 * })
 * if (!read.ok) throw new Error(read.error)
 * console.log(read.layout.workspaces.map((workspace) => workspace.name))
 * ```
 */
export function readWorkspaces(files: Readonly<Record<string, string>>): WorkspaceRead {
  const rootText = files["package.json"]
  if (rootText === undefined) {
    return {
      ok: false,
      error: "No package.json at the repository root. Pass its text as the key package.json.",
    }
  }
  const root = parseObject(rootText)
  if (root === undefined) {
    return { ok: false, error: "The root package.json is not valid JSON. Fix it, then read again." }
  }
  const manager = managerOf(root, files)
  const declared = root.workspaces
  const listed: unknown =
    getIsObject(declared) && !Array.isArray(declared) ? declared.packages : declared
  const fromRoot: readonly unknown[] = Array.isArray(listed) ? listed : []
  const pnpmText = files["pnpm-workspace.yaml"]
  const patterns =
    pnpmText === undefined
      ? fromRoot.filter((pattern): pattern is string => typeof pattern === "string")
      : pnpmPatterns(pnpmText)
  if (patterns.length === 0) {
    return {
      ok: false,
      error:
        manager === "pnpm"
          ? "pnpm-workspace.yaml declares no workspaces. List them under packages:."
          : 'The root package.json declares no workspaces. Add a "workspaces" array.',
    }
  }
  const included = patterns.filter((pattern) => !pattern.startsWith("!")).map(normalize)
  const excluded = patterns
    .filter((pattern) => pattern.startsWith("!"))
    .map((p) => normalize(p.slice(1)))

  const found: { name: string; dir: string; manifest: Readonly<Record<string, unknown>> }[] = []
  for (const file of Object.keys(files).sort()) {
    if (!file.endsWith("/package.json")) continue
    const dir = file.slice(0, -"/package.json".length)
    if (dir.split("/").includes("node_modules")) continue
    if (!included.some((glob) => globMatch(dir, glob))) continue
    if (excluded.some((glob) => globMatch(dir, glob))) continue
    const manifest = parseObject(String(files[file]))
    if (manifest === undefined) {
      return { ok: false, error: `${file} is not valid JSON. Fix it, then read again.` }
    }
    if (typeof manifest.name !== "string" || manifest.name === "") {
      return { ok: false, error: `${file} has no "name". Give every workspace a unique name.` }
    }
    found.push({ name: manifest.name, dir, manifest })
  }
  const owners = new Map<string, string>()
  for (const { name, dir } of found) {
    const first = owners.get(name)
    if (first !== undefined) {
      return {
        ok: false,
        error: `The name "${name}" is used by both ${first} and ${dir}. Rename one of them.`,
      }
    }
    owners.set(name, dir)
  }
  const workspaces = found.map(({ name, dir, manifest }) => ({
    name,
    dir,
    dependsOn: [
      ...new Set(
        DEPENDENCY_FIELDS.flatMap((field) => {
          const group = manifest[field]
          return Object.keys(getIsObject(group) ? group : {})
        }).filter((dependency) => owners.has(dependency) && dependency !== name),
      ),
    ],
  }))
  return { ok: true, layout: { manager, patterns, workspaces } }
}

/** The workspaces a change reaches. */
export interface AffectedWorkspaces {
  /** `true` when a changed file lies outside every workspace, so every workspace is listed. */
  readonly all: boolean
  /** The workspaces to run, in layout order. */
  readonly names: readonly string[]
}

/**
 * Lists the workspaces a change reaches: each one holding a changed file, then every workspace
 * that depends on one of those, directly or through others. A changed file outside every
 * workspace (a lock file, the root config) can alter any of them, so it lists them all.
 * @param layout - The workspaces from {@link readWorkspaces}.
 * @param changedFiles - Changed paths relative to the repository root, slash-separated.
 * @returns The workspaces to run.
 * @example
 * ```ts
 * import { getAffectedWorkspaces, readWorkspaces } from "repo-contract/affected"
 *
 * const read = readWorkspaces({
 *   "package.json": JSON.stringify({ workspaces: ["packages/*"] }),
 *   "packages/a/package.json": JSON.stringify({ name: "a" }),
 * })
 * if (read.ok) console.log(getAffectedWorkspaces(read.layout, ["packages/a/index.ts"]).names)
 * ```
 * @remarks
 * Never throws; it only reads the layout and the changed paths.
 */
export function getAffectedWorkspaces(
  layout: WorkspaceLayout,
  changedFiles: readonly string[],
): AffectedWorkspaces {
  const everyName = layout.workspaces.map((workspace) => workspace.name)
  const reached = new Set<string>()
  for (const file of changedFiles) {
    // One workspace may sit inside another, and a file of the inner one is in both.
    const owners = layout.workspaces.filter((workspace) => file.startsWith(`${workspace.dir}/`))
    if (owners.length === 0) return { all: true, names: everyName }
    for (const owner of owners) reached.add(owner.name)
  }
  // A Set also visits what is added to it on the way, each name once, so a dependency cycle ends.
  for (const name of reached) {
    for (const workspace of layout.workspaces) {
      if (workspace.dependsOn.includes(name)) reached.add(workspace.name)
    }
  }
  return { all: false, names: everyName.filter((name) => reached.has(name)) }
}

/** What a workspace's run gives back; a `runRepoContract` verdict fits. */
export interface WorkspaceVerdict {
  /** Whether the contract passed. */
  readonly passed: boolean
  /** Each check's outcome, by id. */
  readonly checks: Readonly<Record<string, { readonly outcome: "pass" | "fail" | "warn" }>>
  /** The checks an interruption stopped, when it did. */
  readonly unfinished?: readonly string[]
}

/** One workspace's line in the combined summary. */
export interface WorkspaceResult {
  /** Whether this workspace's contract passed. */
  readonly passed: boolean
  /** The ids of the checks whose outcome was `fail`. */
  readonly failedChecks: readonly string[]
  /** The checks an interruption stopped. */
  readonly unfinished?: readonly string[]
  /** Why the contract could not run, when it threw. */
  readonly error?: string
}

/** The combined summary of a monorepo run. */
export interface WorkspaceRunSummary {
  /** `true` only when every workspace that ran passed. */
  readonly passed: boolean
  /** The workspaces that ran, by name. */
  readonly workspaces: Readonly<Record<string, WorkspaceResult>>
  /** The workspaces the change did not reach. */
  readonly skipped: readonly string[]
}

/** The inputs of {@link runWorkspaceContracts}. */
export interface RunWorkspaceContractsInput {
  /** The workspaces from {@link readWorkspaces}. */
  readonly layout: WorkspaceLayout
  /**
   * Changed paths. Leave out to run every workspace.
   * @defaultValue `undefined`: every workspace runs
   */
  readonly changedFiles?: readonly string[]
  /** Runs one workspace's contract, such as `runRepoContract` on that directory's config. */
  readonly run: (workspace: Workspace) => Promise<WorkspaceVerdict>
}

/**
 * Runs one contract per workspace, one after another in layout order, and combines the verdicts
 * into one summary. A workspace whose contract throws is recorded as failed and the rest still
 * run. With `changedFiles`, only the affected workspaces run.
 * @param input - The layout, the changed files and the function that runs one workspace.
 * @returns The combined summary.
 * @example
 * ```ts
 * import { readWorkspaces, renderWorkspaceSummary, runWorkspaceContracts } from "repo-contract/affected"
 *
 * const read = readWorkspaces({
 *   "package.json": JSON.stringify({ workspaces: ["packages/*"] }),
 *   "packages/a/package.json": JSON.stringify({ name: "a" }),
 * })
 * if (!read.ok) throw new Error(read.error)
 * const summary = await runWorkspaceContracts({
 *   layout: read.layout,
 *   run: () => Promise.resolve({ passed: true, checks: {} }),
 * })
 * console.log(renderWorkspaceSummary(summary))
 * ```
 */
export async function runWorkspaceContracts(
  input: RunWorkspaceContractsInput,
): Promise<WorkspaceRunSummary> {
  const wanted =
    input.changedFiles === undefined
      ? undefined
      : new Set(getAffectedWorkspaces(input.layout, input.changedFiles).names)
  const workspaces: Record<string, WorkspaceResult> = {}
  const skipped: string[] = []
  for (const workspace of input.layout.workspaces) {
    if (wanted !== undefined && !wanted.has(workspace.name)) {
      skipped.push(workspace.name)
      continue
    }
    try {
      const verdict = await input.run(workspace)
      workspaces[workspace.name] = {
        passed: verdict.passed,
        failedChecks: Object.entries(verdict.checks)
          .filter(([, check]) => check.outcome === "fail")
          .map(([id]) => id),
        ...(verdict.unfinished === undefined ? {} : { unfinished: verdict.unfinished }),
      }
    } catch (error) {
      workspaces[workspace.name] = {
        passed: false,
        failedChecks: [],
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }
  return {
    passed: Object.values(workspaces).every((result) => result.passed),
    workspaces,
    skipped,
  }
}

/**
 * Renders the combined summary as one line per workspace, then a total.
 * @param summary - The result of {@link runWorkspaceContracts}.
 * @returns The text, without a trailing newline.
 * @example
 * ```ts
 * import { renderWorkspaceSummary } from "repo-contract/affected"
 *
 * console.log(renderWorkspaceSummary({ passed: true, workspaces: {}, skipped: [] }))
 * ```
 * @remarks
 * Never throws; it only formats the summary it is given.
 */
export function renderWorkspaceSummary(summary: WorkspaceRunSummary): string {
  const ran = Object.entries(summary.workspaces)
  const lines = ran.map(([name, result]) => {
    if (result.passed) return `[PASS] ${name}`
    if (result.error !== undefined) return `[FAIL] ${name}: ${result.error}`
    if (result.unfinished !== undefined) {
      return `[FAIL] ${name}: did not finish ${result.unfinished.join(", ")}`
    }
    return `[FAIL] ${name}: failed ${result.failedChecks.join(", ")}`
  })
  for (const name of summary.skipped) lines.push(`[SKIP] ${name}: nothing it depends on changed`)
  const passed = ran.filter(([, result]) => result.passed).length
  lines.push(
    `${String(passed)} of ${String(ran.length)} workspaces passed; ${String(summary.skipped.length)} skipped.`,
  )
  return lines.join("\n")
}
