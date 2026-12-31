import type { CheckDefinitionConfig } from "../types.js"
import { hasNestedQuantifier, MAX_PATTERN_LENGTH } from "./rules/regex-safety.js"
import { ownFields } from "../parsing/own-fields.js"
import { ownOptions, shownValue } from "./rules/option-checks.js"
import { exitCodeFailRationale } from "./shared/exit-code-fail-rationale.js"
import { tokenizeRunString } from "../config/tokenize-command.js"
import { fixCommand } from "./shared/fix-command.js"
import { checkDependencyInstalled } from "./shared/missing-dependency.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"

/** What counts as a pass for {@link createCommandCheck}. */
export interface CommandPass {
  /**
   * Exit codes that pass. Any other exit code fails.
   * @defaultValue `[0]`
   */
  readonly exitCodes?: readonly number[]
  /**
   * A regular expression that standard output must match to pass, such as `/no leaks found/`.
   * It must have no nested unbounded quantifier such as `(a+)+`, which can take super-linear time, and no `g` or
   * `y` flag.
   * @defaultValue `undefined` (standard output is not read)
   */
  readonly stdoutMatches?: RegExp
}

/** Options accepted by {@link createCommandCheck}. */
export interface CommandOptions {
  /** Names the tool in rationales, such as `"ruff"`. Required and non-empty. */
  readonly id: string
  /**
   * The command to run: a string, split as a check's `run` string is (quotes group words, no shell), or an argv
   * array used as written.
   */
  readonly run: string | readonly string[]
  /**
   * What counts as a pass.
   * @defaultValue `{ exitCodes: [0] }`
   */
  readonly pass?: CommandPass
}

/**
 * @param run - the `run` option.
 * @returns the program name, for the missing-tool message.
 */
function programOf(run: string | readonly string[]): string {
  return typeof run === "string" ? (run.trim().split(/\s+/)[0] ?? run) : (run[0] ?? "")
}

/**
 * Validates the options when the config loads.
 * @param options - the options argument.
 * @throws {RangeError} naming the first option that is wrong and what to give instead.
 */
function checkCommandOptions(options: CommandOptions): void {
  const { id, run, pass = {} } = options
  if (typeof id !== "string" || id.trim() === "") {
    throw new RangeError(
      `createCommandCheck: id must be a non-empty name for the tool, got ${shownValue(id)}.`,
    )
  }
  const argv = typeof run === "string" ? [run] : run
  if (
    !(typeof run === "string" || Array.isArray(run)) ||
    argv.length === 0 ||
    argv.some((word) => typeof word !== "string") ||
    programOf(run).trim() === ""
  ) {
    throw new RangeError(
      `createCommandCheck: run must be a command string or a non-empty list of strings, got ${shownValue(run)}.`,
    )
  }
  // The default `{}` would inherit; a copy with no prototype reads only what the caller set.
  const { exitCodes = [0], stdoutMatches } = ownFields(pass)
  if (
    !Array.isArray(exitCodes) ||
    exitCodes.length === 0 ||
    exitCodes.some((code) => !Number.isInteger(code))
  ) {
    throw new RangeError(
      `createCommandCheck: pass.exitCodes must be a non-empty list of integers, got ${shownValue(exitCodes)}.`,
    )
  }
  if (stdoutMatches === undefined) return
  if (!(stdoutMatches instanceof RegExp)) {
    throw new RangeError(
      `createCommandCheck: pass.stdoutMatches must be a regular expression literal such as /no leaks found/, got ${shownValue(stdoutMatches)}.`,
    )
  }
  if (stdoutMatches.global || stdoutMatches.sticky) {
    throw new RangeError(
      `createCommandCheck: pass.stdoutMatches ${String(stdoutMatches)} must not use the g or y flag, which make a match depend on the one before. Drop the flag.`,
    )
  }
  if (stdoutMatches.source.length > MAX_PATTERN_LENGTH) {
    throw new RangeError(
      `createCommandCheck: pass.stdoutMatches must be at most ${String(MAX_PATTERN_LENGTH)} characters. Shorten the pattern.`,
    )
  }
  if (hasNestedQuantifier(stdoutMatches.source)) {
    throw new RangeError(
      `createCommandCheck: pass.stdoutMatches ${String(stdoutMatches)} nests an unbounded quantifier, which can take super-linear time. Rewrite it without a pattern like (a+)+.`,
    )
  }
}

/**
 * Adopts any tool in one line. The check runs `run` and passes when the exit code is one of
 * `pass.exitCodes` (default `[0]`) and, when `pass.stdoutMatches` is set, standard output matches
 * it. A failure shows what the tool printed and re-running the command is the fix.
 * @param options - configuration for this check; see {@link CommandOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @throws {RangeError} when `id`, `run` or `pass` is malformed, or `pass.stdoutMatches` is invalid or unsafe.
 * @throws {InvalidCheckConfigError} when a `run` string holds an unquoted shell operator, such as `|` or `;`.
 * @example
 * ```ts
 * import { createCommandCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   ruff: createCommandCheck({ id: "ruff", run: ["ruff", "check", "."] }),
 *   gitleaks: createCommandCheck({
 *     id: "gitleaks",
 *     run: "gitleaks detect",
 *     pass: { exitCodes: [0], stdoutMatches: /no leaks found/ },
 *   }),
 * }
 * ```
 * @beta
 */
export function createCommandCheck(options: CommandOptions): CheckDefinitionConfig {
  options = ownOptions("createCommandCheck", options)
  checkCommandOptions(options)
  const { id, run, pass = {} } = options
  // The default `{}` would inherit; a copy with no prototype reads only what the caller set.
  const { exitCodes = [0], stdoutMatches } = ownFields(pass)
  const program = programOf(run)
  const fix = (typeof run === "string" ? { command: run } : fixCommand(run)) ?? {
    command: `${program} --help`,
  }

  // The runner splits a string the same way, so the argv it spawns is unchanged.
  const argv = typeof run === "string" ? tokenizeRunString(run, id) : run

  return {
    run: [...argv],
    policy: ({ result }) => {
      const missing = checkDependencyInstalled(result, program)
      if (missing) return { ...missing, fix }

      const terminated = checkTerminatedAbnormally(result, id)
      if (terminated) return { ...terminated, fix }

      if (!exitCodes.some((code) => code === result.exitCode)) {
        return {
          outcome: "fail",
          rationale: exitCodeFailRationale(
            result,
            `${id} exited ${String(result.exitCode)}, not one of ${exitCodes.join(", ")}`,
          ),
          fix,
        }
      }
      if (stdoutMatches !== undefined && !stdoutMatches.test(result.stdout)) {
        return {
          outcome: "fail",
          rationale: `${id} output did not match ${String(stdoutMatches)}. Check what it printed, or change pass.stdoutMatches.`,
          fix,
        }
      }
      return {
        outcome: "pass",
        rationale: `${id} exited ${String(result.exitCode)}${stdoutMatches === undefined ? "" : ` and its output matched ${String(stdoutMatches)}`}.`,
      }
    },
  }
}
