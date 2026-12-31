/** One entry of a directory listing, as the source walker needs it. A symbolic link is `"other"`, so the walker never follows it. */
export interface SourceDirectoryEntry {
  /** The entry's name, without its directory. */
  readonly name: string
  /** What the entry is. Only `"directory"` is walked into and only `"file"` is listed. */
  readonly kind: "file" | "directory" | "other"
}

/**
 * Lists one directory. The walker passes repository-relative POSIX paths, `"."` for the root, and
 * the caller resolves them against the real root.
 * @param directory - the repository-relative directory to list.
 * @returns its entries, in any order. A directory that does not exist lists as empty.
 */
export type ReadSourceDirectory = (directory: string) => Promise<readonly SourceDirectoryEntry[]>

/**
 * Directory names the scans never walk into, at any depth: build output, tool scratch space,
 * version-control internals and non-source data.
 */
export const EXCLUDED_DIRECTORY_NAMES: ReadonlySet<string> = new Set([
  "node_modules", // Third-party code, never this repository's source.
  "dist", // Build output, not hand-written source.
  "coverage", // Generated coverage reports.
  "reports", // Generated tool reports.
  ".stryker-tmp", // Stryker's scratch copy of the whole tree: it would double-count every file.
  ".git", // VCS internals.
  ".repo-contract", // Exception registries and snapshots: data, never scanned source.
  ".changeset", // Changeset metadata, not source.
])

/** A directory named `fixtures` at any depth holds scratch content for other tests, never governed source. */
export const EXCLUDED_DIRECTORY_LEAF_NAMES: ReadonlySet<string> = new Set(["fixtures"])

/** The file extensions the scans read. */
export const INCLUDED_EXTENSIONS: readonly string[] = [
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".mts",
  ".cts",
]

/**
 * @param name - a directory's basename.
 * @returns whether the walker skips it. The match ignores case, because a case-preserving file
 * system can produce `Dist` or `Node_Modules`.
 */
function getIsExcludedDirectory(name: string): boolean {
  const lowerName = name.toLowerCase()
  return EXCLUDED_DIRECTORY_NAMES.has(lowerName) || EXCLUDED_DIRECTORY_LEAF_NAMES.has(lowerName)
}

/**
 * @param name - a file's basename.
 * @returns whether it has one of {@link INCLUDED_EXTENSIONS}, ignoring case, so `Legacy.TSX` counts.
 */
function getHasIncludedExtension(name: string): boolean {
  const lowerName = name.toLowerCase()
  return INCLUDED_EXTENSIONS.some((extension) => lowerName.endsWith(extension))
}

/**
 * Converts every backslash in a path to a forward slash. It is a string transform, so it behaves
 * the same on every host.
 * @param relativePath - a path that may use either separator.
 * @returns the path with `/` separators.
 */
export function toPosixPath(relativePath: string): string {
  return relativePath.split("\\").join("/")
}

/**
 * @param root - a source root as a person writes it: `src`, `./src` or `src/`.
 * @returns the root as the walker uses it: no leading `./`, no trailing `/`, `"."` for the whole tree.
 */
export function normalizeSourceRoot(root: string): string {
  const segments = toPosixPath(root).split("/")
  // Segments rather than a pattern, so a long run of slashes costs no backtracking. A root that names no folder
  // finds no start, and then holds no segment or only a `.`.
  const start =
    segments[0] === "." ? segments.findIndex((segment) => segment !== "." && segment !== "") : 0
  const end = segments.map((segment) => segment !== "").lastIndexOf(true) + 1
  return segments.slice(start, end).join("/") || "."
}

/**
 * Walks one directory and adds every governed source file below it to `out`.
 * @param readDirectory - lists a directory.
 * @param directory - the repository-relative directory to walk.
 * @param out - collects the repository-relative POSIX paths.
 */
async function walk(
  readDirectory: ReadSourceDirectory,
  directory: string,
  out: Set<string>,
): Promise<void> {
  for (const entry of await readDirectory(directory)) {
    const child = directory === "." ? entry.name : `${directory}/${entry.name}`
    if (entry.kind === "directory") {
      if (!getIsExcludedDirectory(entry.name)) await walk(readDirectory, child, out)
    } else if (entry.kind === "file" && getHasIncludedExtension(entry.name)) {
      out.add(child)
    }
  }
}

/**
 * Every source file below the given roots that the scans govern. A symbolic link is never
 * followed, so a walked path cannot leave the repository.
 * @param readDirectory - lists a directory; the caller supplies the file system.
 * @param roots - the repository-relative directories to walk.
 * @returns repository-relative POSIX paths, sorted, each listed once.
 * @example
 * ```ts
 * import { listSourceFiles } from "repo-contract/helpers"
 *
 * const tree = { ".": [{ name: "a.ts", kind: "file" as const }] }
 * const files = await listSourceFiles((dir) => Promise.resolve(tree[dir as "."] ?? []), ["."])
 * // ["a.ts"]
 * ```
 * @beta
 * @remarks
 * It adds no error of its own. It rejects with whatever `readDirectory` rejects with.
 */
export async function listSourceFiles(
  readDirectory: ReadSourceDirectory,
  // An empty root is the whole project, as normalizeSourceRoot reads it.
  roots: readonly string[] = [""],
): Promise<string[]> {
  const out = new Set<string>()
  for (const root of roots) await walk(readDirectory, normalizeSourceRoot(root), out)
  return [...out].sort()
}
