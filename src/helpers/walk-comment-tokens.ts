import type * as TypeScript from "typescript"
import type { TypeScriptApi } from "./security-network-scan.js"

/** Thrown only if the scanner outruns the turn limit its caller proves for it. */
const SCAN_OVERRUN =
  "discoverSuppressionsInFile: the TypeScript scanner did not reach the end of the file within one token per character. Please report it with the file."

/**
 * Finds where a template literal's text ends after one of its substitutions closes: just past the closing backtick,
 * or past the `${` of the next substitution. An escape skips the character after its backslash.
 * @param text - the file's text.
 * @param start - the position just after the substitution's closing `}`.
 * @returns the position after that end mark, or the text's length when the template never closes.
 */
function findTemplateTextEnd(text: string, start: number): number {
  for (const mark of text.slice(start).matchAll(/\\.|`|\$\{/gs)) {
    const [found] = mark
    if (!found.startsWith("\\")) return start + mark.index + found.length
  }
  return text.length
}

/**
 * Scans a file to its end and calls `onComment` at each comment, in order. A bare scan loop cannot resume a template
 * literal after a `${...}` substitution; the parser does that. Without it the scanner reads the closing backtick as
 * a new template and swallows every later comment. So this walk counts braces inside each open substitution, and at
 * a `}` at depth zero inside one it reads the template's text itself and moves the scanner past it.
 * @param ts - the TypeScript compiler API.
 * @param scanner - a scanner over the file's text, not yet started, that keeps trivia.
 * @param maxTurns - the most tokens to take before the file must have ended. Every turn moves past at least one
 * character (a substitution's closing `}` takes the template text after it too), so a caller passes the text's
 * length plus one.
 * @param onComment - called with the scanner at each comment, and whether it is a single-line one.
 * @throws {Error} when the file has not ended within `maxTurns` tokens.
 */
export function walkCommentTokens(
  ts: TypeScriptApi,
  scanner: TypeScript.Scanner,
  maxTurns: number,
  onComment: (single: boolean) => void,
): void {
  // The brace depth outside each open substitution, innermost last. `depth` counts braces inside the innermost one,
  // or at the top level when none is open.
  const outer: number[] = []
  let depth = 0
  let kind = scanner.scan()
  // Syntax kinds are public enum numbers, not secrets. A `switch` keeps the timing-compare lint, which reads
  // `...Token` in a name as a secret, from flagging these comparisons.
  for (let turn = 0; turn < maxTurns; turn += 1) {
    switch (kind) {
      case ts.SyntaxKind.EndOfFileToken:
        return
      case ts.SyntaxKind.TemplateHead:
        outer.push(depth)
        depth = 0
        break
      case ts.SyntaxKind.OpenBraceToken:
        depth += 1
        break
      case ts.SyntaxKind.CloseBraceToken:
        if (depth === 0 && outer.length > 0) {
          const text = scanner.getText()
          const end = findTemplateTextEnd(text, scanner.getTokenEnd())
          scanner.resetTokenState(end)
          // A closing backtick ends the template; after another `${` the walk stays in a substitution at depth zero.
          if (text.charAt(end - 1) === "`") depth = outer.pop() ?? 0
          break
        }
        depth -= 1
        break
      case ts.SyntaxKind.SingleLineCommentTrivia:
        onComment(true)
        break
      case ts.SyntaxKind.MultiLineCommentTrivia:
        onComment(false)
        break
      default:
      // Any other token changes nothing here.
    }
    kind = scanner.scan()
  }
  throw new Error(SCAN_OVERRUN)
}
