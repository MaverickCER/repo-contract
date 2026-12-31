// Reads the places a check's rationale names, `file:line` or `file:line:column` at the start of a line, as the
// lint, secrets, GitHub Actions and network presets write them. The annotations and SARIF writers both place
// findings with it.

/**
 * The `file:line` that starts a rationale line, after an optional list marker. The file may start with a Windows
 * drive, as in `C:\repo\a.ts`, when a slash follows it. No two quantifiers can trade characters, so a long line
 * costs linear time; an optional column and the rest of the line are read separately.
 */
const LOCATED_PREFIX = /^[ \t]*(?:[-*] )?((?:[A-Za-z]:(?=[\\/]))?[^\s:]+):(\d+)/

/** The characters that separate a location from its message. */
const SEPARATORS = new Set<string | undefined>([" ", ":", "\t"])

/** The `:column` that may follow a located prefix. */
const COLUMN = /^:(\d+)/

/**
 * @param file - The path part of a location.
 * @returns Whether it ends in a file extension, such as `.ts`, so a time like `12:30` is not read as a file.
 */
function getHasExtension(file: string): boolean {
  const dot = file.lastIndexOf(".")
  return dot > 0 && /^[A-Za-z0-9]+$/.test(file.slice(dot + 1))
}

/**
 * @param text - What follows a location on its line.
 * @returns The message, without the separating spaces and colon, or `undefined` when the location runs on into
 * other text, as in `a.ts:12abc`.
 */
function messageAfter(text: string): string | undefined {
  let start = 0
  // Past the end, `text[start]` is `undefined`, which is no separator.
  while (SEPARATORS.has(text[start])) start += 1
  return start === 0 && text !== "" ? undefined : text.slice(start)
}

/**
 * One place in a file that a rationale line names, with the rest of the line as its message.
 * @internal
 */
export interface Located {
  readonly file: string
  readonly line: string
  readonly column: string | undefined
  readonly message: string
}

/**
 * @param file - A path from a rationale, relative or absolute, written with `/` or `\`.
 * @param root - The repository root, when the caller gave one.
 * @returns The repository-relative path written with `/`, or `undefined` when it cannot be placed in the repository.
 */
function relativeFile(file: string, root: string | undefined): string | undefined {
  const forward = file.replace(/\\/g, "/")
  const absolute = /^(?:[A-Za-z]:)?\//.test(forward)
  if (!absolute) {
    const trimmed = forward.replace(/^\.\//, "")
    return trimmed.split("/").includes("..") ? undefined : trimmed
  }
  if (root === undefined) return undefined
  const forwardRoot = root.replace(/\\/g, "/")
  let end = forwardRoot.length
  // Before the start, `forwardRoot[-1]` is `undefined`, so the loop ends.
  while (forwardRoot[end - 1] === "/") end -= 1
  const base = `${forwardRoot.slice(0, end)}/`
  return forward.startsWith(base) ? forward.slice(base.length) : undefined
}

/**
 * @param rationale - One check's rationale.
 * @param root - The repository root, when the caller gave one.
 * @returns Each rationale line that names a file and line inside the repository.
 * @internal
 */
export function getLocatedLines(rationale: string, root: string | undefined): Located[] {
  return rationale.split("\n").flatMap((text) => {
    const match = LOCATED_PREFIX.exec(text)
    if (match === null) return []
    // Both groups take part in every match.
    const [prefix] = match
    const file = String(match[1])
    const line = String(match[2])
    const columnMatch = COLUMN.exec(text.slice(prefix.length))
    const column = columnMatch?.[1]
    const message = messageAfter(text.slice(prefix.length + (columnMatch?.[0].length ?? 0)))
    const relative = getHasExtension(file) ? relativeFile(file, root) : undefined
    return relative === undefined || message === undefined || Number(line) < 1
      ? []
      : [{ file: relative, line, column, message: message === "" ? text.trim() : message }]
  })
}

/**
 * One place in the repository, for {@link getPlacesIn} and `RenderSarifOptions.places`.
 * @public
 */
export interface SarifPlace {
  /** The repository-relative file, written with `/`, such as `src/index.ts`. */
  readonly uri: string
  /** The line, counted from 1. */
  readonly line: number
  /**
   * The column, counted from 1. Absent by default, and then the whole line is meant.
   * @defaultValue `undefined`
   */
  readonly column?: number
  /**
   * What is wrong there, such as the rest of the rationale line after `file:line`. When a check names several
   * places, each becomes its own SARIF result with this as its message. Absent by default, and then the
   * rationale's first line is used.
   * @defaultValue `undefined`
   */
  readonly message?: string
}

/**
 * Options for {@link getPlacesIn}.
 * @public
 */
export interface GetPlacesInOptions {
  /**
   * The repository's root as an absolute path, so an absolute file path in the rationale, as ESLint prints one,
   * is placed relative to it. A path outside it is dropped. Absent by default, and then only relative paths are
   * placed.
   * @defaultValue `undefined`
   */
  readonly root?: string
}

/**
 * Reads the places a check's rationale names: each line that starts with `file:line` or `file:line:column`, after
 * an optional `- ` or `* ` list marker, as the lint, secrets, GitHub Actions and network presets write them. A path
 * outside the repository, line 0 and column 0 are dropped. Each place carries the rest of its line as `message`, and
 * a place with the same message is kept once, where it first appears.
 * `renderSarif` uses it by default to place each result.
 * @example
 * ```ts
 * import { getPlacesIn } from "repo-contract"
 *
 * getPlacesIn("2 problems\nsrc/a.ts:3:5 error\nsrc/b.ts:7 warning")
 * // [{ uri: "src/a.ts", line: 3, column: 5, message: "error" }, { uri: "src/b.ts", line: 7, message: "warning" }]
 * ```
 * @param rationale - A check's rationale.
 * @param options - The repository root, for absolute paths.
 * @returns The places, in the order the rationale names them.
 * @public
 */
export function getPlacesIn(rationale: string, options: GetPlacesInOptions = {}): SarifPlace[] {
  const seen = new Set<string>()
  const places: SarifPlace[] = []
  for (const located of getLocatedLines(rationale, options.root)) {
    const line = Number(located.line)
    const column = located.column === undefined ? undefined : Number(located.column)
    if (column === 0) continue
    const { message } = located
    const key = JSON.stringify([located.file, line, column, message])
    if (seen.has(key)) continue
    seen.add(key)
    places.push(
      column === undefined
        ? { uri: located.file, line, message }
        : { uri: located.file, line, column, message },
    )
  }
  return places
}
