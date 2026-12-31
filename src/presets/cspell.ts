import type { CheckDefinitionConfig, PolicyResult } from "../types.js"
import { combinedOutput } from "./shared/exit-code-fail-rationale.js"
import { checkDependencyInstalled } from "./shared/missing-dependency.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { ownOptions } from "./rules/option-checks.js"
import { guideFix, withFixOnFail } from "./shared/with-fix-on-fail.js"

/** Options accepted by {@link createCspellCheck}. */
export interface CspellOptions {
  /**
   * Globs cspell checks. Files a `.gitignore` excludes are skipped, as cspell does by default.
   * @defaultValue `["**\/*.md"]`
   */
  readonly globs?: readonly string[]
  /**
   * A cspell config file, passed as `--config`.
   * Not set by default: createCspellCheck finds its own config, such as `cspell.json`.
   * @defaultValue `undefined` (cspell finds its own config)
   */
  readonly config?: string
}

/** The printed tail kept when cspell fails without an issue line. */
const TAIL_LENGTH = 4000

// cspell's default issue line: `<file>:<line>:<column> - Unknown word (<word>)`, then ` fix: (<word>)` or
// ` Suggestions: [<words>]` when it has some. It is read with string methods, so no line can make it backtrack.
const MARKER = " - Unknown word ("
const POSITION = /^\d{1,9}$/

/**
 * @param line - one line cspell printed.
 * @returns the line as `file:line:column: word`, with its fix or suggestions, or `undefined` when it is not an issue.
 */
function issueLine(line: string): string | undefined {
  const at = line.indexOf(MARKER)
  if (at === -1) return undefined
  const head = line.slice(0, at)
  const columnAt = head.lastIndexOf(":")
  const rowAt = head.lastIndexOf(":", columnAt - 1)
  const file = head.slice(0, Math.max(rowAt, 0))
  const row = head.slice(rowAt + 1, columnAt)
  const column = head.slice(columnAt + 1)
  if (rowAt <= 0 || !POSITION.test(row) || !POSITION.test(column)) return undefined
  const rest = line.slice(at + MARKER.length)
  const close = rest.indexOf(")")
  const word = rest.slice(0, close)
  const tail = rest.slice(close + 1)
  if (close <= 0 || word.includes("(")) return undefined
  let hint = ""
  if (tail.startsWith(" fix: (") && tail.endsWith(")")) hint = ` (fix: ${tail.slice(7, -1)})`
  else if (tail.startsWith(" Suggestions: [") && tail.endsWith("]"))
    hint = ` (suggestions: ${tail.slice(15, -1)})`
  else if (tail !== "") return undefined
  return `${file}:${row}:${column}: ${word}${hint}`
}

/**
 * @param stdout - what cspell printed on stdout.
 * @returns one `file:line:column: word` entry per unknown word, with its fix or suggestions when cspell gave them.
 */
function issueLines(stdout: string): string[] {
  return stdout.split(/\r?\n/).flatMap((line) => {
    const issue = issueLine(line)
    return issue === undefined ? [] : [issue]
  })
}

/**
 * Judges a finished cspell run by its exit code and printed lines, as cspell 10 reports them.
 * @param result - the run's exit code, stdout and combined output.
 * @param result.exitCode - the exit code.
 * @param result.stdout - stdout, where cspell prints its issue lines.
 * @param result.output - stdout and stderr together, for a failure with no issue line.
 * @returns the verdict.
 */
function judgeCspell(result: {
  readonly exitCode: number | null
  readonly stdout: string
  readonly output: string
}): PolicyResult {
  if (result.exitCode === 0) return { outcome: "pass", rationale: "cspell found no unknown words." }
  const issues = result.exitCode === 1 ? issueLines(result.stdout) : []
  if (issues.length > 0) {
    return {
      outcome: "fail",
      rationale: [
        `cspell found ${String(issues.length)} unknown word(s):`,
        ...issues.map((issue) => `- ${issue}`),
        "Fix the spelling, or add a word the project uses to the cspell config's `words`.",
      ].join("\n"),
    }
  }
  // Exit 1 with no issue line: no file matched the globs, or the config failed to load. cspell says which.
  const said =
    result.exitCode === 1
      ? "cspell exited 1 and reported no unknown word"
      : `cspell exited ${String(result.exitCode)}`
  const printed = result.output.slice(-TAIL_LENGTH)
  return {
    outcome: "fail",
    rationale:
      printed.length > 0 ? `${said}. cspell printed:\n${printed}` : `${said}, and printed nothing.`,
  }
}

/**
 * Spell-checks files with cspell, opt-in. A misspelled word fails with its file, line and column; a glob that finds
 * no file, or a config cspell cannot read, fails with what cspell printed, so neither passes silently. Words the
 * project uses go in the consumer's own cspell config.
 * @param options - configuration for this check; see {@link CspellOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @throws {RangeError} when `globs` is an empty list.
 * @example
 * ```ts
 * import { createCspellCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   spelling: createCspellCheck({ globs: ["*.md", "docs/**\/*.md"] }),
 * }
 * ```
 * @beta
 */
export function createCspellCheck(options: CspellOptions = {}): CheckDefinitionConfig {
  options = ownOptions("createCspellCheck", options)
  const { globs = ["**/*.md"], config } = options
  if (globs.length === 0)
    throw new RangeError("createCspellCheck: globs must name at least one glob.")

  return withFixOnFail(
    {
      run: [
        "cspell",
        "lint",
        "--no-progress",
        "--no-color",
        ...(config === undefined ? [] : ["--config", config]),
        ...globs,
      ],
      policy: ({ result }) => {
        const missing = checkDependencyInstalled(result, "cspell")
        if (missing) return missing

        const terminated = checkTerminatedAbnormally(result, "cspell")
        if (terminated) return terminated

        return judgeCspell({
          exitCode: result.exitCode,
          stdout: result.stdout,
          output: combinedOutput(result),
        })
      },
    },
    guideFix("presets"),
  )
}
