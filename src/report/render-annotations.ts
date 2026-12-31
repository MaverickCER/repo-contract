import type { CheckSchema, Verdict } from "../types.js"
import { messageOf, sortedChecks } from "./format-common.js"
import { getLocatedLines } from "./read-places.js"

/**
 * @param text - Message text.
 * @returns The text with the escapes GitHub documents for a command's data.
 */
function escapeData(text: string): string {
  return text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A")
}

/**
 * @param text - A property value.
 * @returns The data escapes plus `:` and `,`, which delimit properties.
 */
function escapeProperty(text: string): string {
  return escapeData(text).replace(/:/g, "%3A").replace(/,/g, "%2C")
}

/**
 * Options for {@link renderAnnotations}.
 * @public
 */
export interface RenderAnnotationsOptions {
  /**
   * The repository's root as an absolute path, used to turn an absolute file path in a rationale, as ESLint
   * prints one, into the repository-relative path GitHub places on the diff. A rationale line naming an absolute
   * path outside it gets no inline annotation. Absent by default, and then only relative paths are placed.
   * @defaultValue `undefined`
   */
  readonly root?: string
}

/**
 * Turns a run's verdict into GitHub Actions workflow commands. Each `fail` becomes an `::error` and each `warn`
 * a `::warning`, titled with the check id, sorted by id. Passing checks write nothing. The text is escaped as the
 * workflow command documentation requires, so a rationale cannot start a command of its own. After each check's
 * own command, every rationale line that starts with `file:line` or `file:line:column`, as the lint, secrets,
 * GitHub Actions and network presets write them, gets a command of its own with `file`, `line` and `col`, so it
 * lands on that line of the diff. The function prints nothing itself.
 * @example
 * ```ts
 * import { renderAnnotations, runRepoContract } from "repo-contract"
 * import config from "./repo-contract.config.mjs"
 *
 * const run = await runRepoContract(config)
 * process.stdout.write(renderAnnotations(run.verdict))
 * ```
 * @param verdict - The run's verdict.
 * @param options - The repository root, for absolute paths in rationales.
 * @returns One command per line, each ending in a newline, or an empty string when nothing needs attention.
 * @public
 */
export function renderAnnotations<TChecks extends CheckSchema>(
  verdict: Verdict<TChecks>,
  options: RenderAnnotationsOptions = {},
): string {
  return sortedChecks(verdict)
    .filter(([, result]) => result.outcome !== "pass")
    .map(([id, result]) => {
      const level = result.outcome === "fail" ? "error" : "warning"
      const title = escapeProperty(id)
      const inline = getLocatedLines(result.rationale, options.root).map(
        ({ file, line, column, message }) =>
          `::${level} file=${escapeProperty(file)},line=${line}${column === undefined ? "" : `,col=${column}`},title=${title}::${escapeData(message)}\n`,
      )
      return `::${level} title=${title}::${escapeData(messageOf(result))}\n${inline.join("")}`
    })
    .join("")
}
