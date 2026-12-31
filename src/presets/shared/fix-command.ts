import type { PolicyFix } from "../../types.js"

/** An argument a POSIX shell reads as one word without quotes. */
const PLAIN = /^[\w./:=@%+,-]+$/

/**
 * Builds a `PolicyResult.fix` whose command runs `argv` in a POSIX shell, quoting each argument
 * that needs it. A command must fit on one line, so an argument with a line break gives no fix:
 * a policy returns its result without a next step rather than a command that would not run.
 * @param argv - The command and its arguments, unquoted.
 * @returns The fix, or `undefined` when an argument holds a line break.
 */
export function fixCommand(argv: readonly string[]): PolicyFix | undefined {
  if (argv.some((arg) => /[\r\n]/.test(arg))) return undefined
  const words = argv.map((arg) => (PLAIN.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`))
  return { command: words.join(" ") }
}
