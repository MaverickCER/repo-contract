/**
 * A small, dependency-free glob matcher: the replacement for the `minimatch` runtime dependency
 * (see specs/capabilities.md). Pure string logic: it reads no
 * environment variable, touches no filesystem, imports nothing, and builds no `RegExp` from its
 * input. A pattern is tokenized and matched by a position-set simulation that passes once over the
 * value per token: its cost is the pattern's size times the value's, so no pattern can cause
 * catastrophic backtracking.
 *
 * Supported syntax (what exception-policy category keys use, e.g. `"security/*"`):
 * - `*`   any run of characters except `/`
 * - `**`  any run of characters including `/`; a whole `**` + `/` segment also matches zero segments
 * - `?`   exactly one character except `/`
 * - `[abc]`, `[a-z]`, `[!abc]` / `[^abc]`  a character class (a reversed range matches nothing)
 * - `{a,b}`  alternation (nestable)
 * - `\x`  the literal character `x`
 *
 * Not supported (treated as literal text, never as a special form): extglobs (`+(a|b)`), POSIX
 * classes (`[[:alpha:]]`), dotfile exclusion, case folding.
 */

type Token =
  | { readonly kind: "literal"; readonly char: string }
  | { readonly kind: "one" }
  | { readonly kind: "star" }
  | { readonly kind: "globstar" }
  | { readonly kind: "globstar-slash" }
  | { readonly kind: "class"; readonly negated: boolean; readonly members: string }

/** Longest pattern accepted. Category keys are short identifiers; a limit also bounds every expansion step. */
const MAX_PATTERN_LENGTH = 1000

/** Upper bound on the alternatives one pattern's brace groups may expand to. */
const MAX_EXPANSIONS = 1024

/**
 * Finds the innermost expandable brace group: the first one, scanning closing braces left to right,
 * whose body holds a comma and no braces. `{x}` (no comma) is never expandable.
 * @param pattern - the glob to search.
 * @returns the group's span and its comma-separated alternatives, or `undefined` when none is left.
 */
function findCommaGroup(
  pattern: string,
):
  | { readonly start: number; readonly end: number; readonly alternatives: readonly string[] }
  | undefined {
  const closers = Array.from(pattern, (_char, index) => index).filter(
    (index) => pattern.charAt(index) === "}",
  )
  for (const end of closers) {
    const start = pattern.lastIndexOf("{", end)
    const body = pattern.slice(start + 1, end)
    if (start !== -1 && body.includes(",") && !body.includes("{") && !body.includes("}")) {
      return { start, end, alternatives: body.split(",") }
    }
  }
  return undefined
}

/**
 * Expands every `{a,b}` alternation into the brace-free patterns it stands for.
 * @param pattern - the glob, possibly containing brace groups.
 * @returns every brace-free alternative.
 * @throws {Error} when a pattern exceeds {@link MAX_PATTERN_LENGTH} characters, or the expansion would exceed {@link MAX_EXPANSIONS} patterns.
 */
function expandBraces(pattern: string): readonly string[] {
  const pending = [pattern]
  const done: string[] = []
  // At most MAX_EXPANSIONS patterns are taken off `pending`, and `pending` must be seen empty within them.
  for (let taken = 0; taken < MAX_EXPANSIONS; taken += 1) {
    const next = pending.pop()
    if (next === undefined) return done
    if (next.length > MAX_PATTERN_LENGTH) {
      throw new Error(`Glob pattern is longer than ${String(MAX_PATTERN_LENGTH)} characters.`)
    }
    const group = findCommaGroup(next)
    if (group === undefined) {
      done.push(next)
    } else {
      const head = next.slice(0, group.start)
      const tail = next.slice(group.end + 1)
      pending.push(...group.alternatives.map((alternative) => `${head}${alternative}${tail}`))
    }
  }
  throw new Error(`Glob pattern ${JSON.stringify(pattern)} expands to too many brace alternatives.`)
}

/**
 * Tokenizes one brace-free glob.
 * @param pattern - the brace-free glob.
 * @returns its tokens, in order.
 */
function tokenize(pattern: string): readonly Token[] {
  // Built per call, not once at load: a regex built at import is compiled before any test runs, so a mutation
  // test of it could never take effect.
  const tokenPattern = /\\(.)|\*\*\/|\*\*|\*|\?|\[([^\]]+)\]|[\s\S]/g
  return [...pattern.matchAll(tokenPattern)].map((match): Token => {
    const token = match[0]
    const escaped = match[1]
    const members = match[2]
    if (escaped !== undefined) return { kind: "literal", char: escaped }
    if (members !== undefined) {
      const negated = members.startsWith("!") || members.startsWith("^")
      return { kind: "class", negated, members: negated ? members.slice(1) : members }
    }
    switch (token) {
      case "**/":
        return { kind: "globstar-slash" }
      case "**":
        return { kind: "globstar" }
      case "*":
        return { kind: "star" }
      case "?":
        return { kind: "one" }
      default:
        return { kind: "literal", char: token }
    }
  })
}

/**
 * Whether `char` is in a class body such as `a-cx` (ranges and single characters).
 * @param char - the character under test.
 * @param members - the class body without brackets or negation marker.
 * @returns `true` when the class contains `char`.
 */
function classContains(char: string, members: string): boolean {
  // One `x-y` range (a lone or trailing `-` is a literal dash), built per call for the reason tokenize gives.
  const classRange = /[\s\S]-[\s\S]/g
  const ranges = members.match(classRange) ?? []
  const singles = members.replace(classRange, "")
  return (
    ranges.some((range) => range.charAt(0) <= char && char <= range.charAt(2)) ||
    singles.includes(char)
  )
}

/**
 * Whether a one-character token accepts `char`.
 * @param piece - a literal, `?` or class token.
 * @param char - the character under test.
 * @returns `true` when the token consumes that character.
 */
function acceptsChar(
  piece: Extract<Token, { readonly kind: "literal" | "one" | "class" }>,
  char: string,
): boolean {
  switch (piece.kind) {
    case "literal":
      return char === piece.char
    case "one":
      return char !== "/"
    case "class":
      return char !== "/" && classContains(char, piece.members) !== piece.negated
  }
}

/**
 * Advances the set of reachable value positions across one token, in one pass over the value.
 * `reached[to]` is true when some reachable `from <= to` lets the token consume `value.slice(from, to)`:
 * a one-character token moves each position by one; `*` extends a position forward until it consumes
 * a `/`; `**` extends it to the end; a whole `**` + `/` segment stays put or ends just after any `/`
 * at or beyond a reachable position.
 * @param piece - the token to consume.
 * @param value - the value being matched.
 * @param current - which positions (`0..value.length`) are reachable before the token.
 * @returns which positions are reachable after the token.
 */
function step(piece: Token, value: string, current: readonly boolean[]): boolean[] {
  let carried = false
  return current.map((here, to) => {
    const before = value.charAt(to - 1)
    // Whether a reachable position lies before this one, as far as the token lets it extend.
    const extended = carried
    if (piece.kind === "star") {
      carried = here || (extended && before !== "/")
      return carried
    }
    if (piece.kind === "globstar") {
      carried = here || extended
      return carried
    }
    if (piece.kind === "globstar-slash") {
      carried = here || extended
      return here || (extended && before === "/")
    }
    // At `to` 0, `current[-1]` is undefined, so nothing is reached there.
    return current[to - 1] === true && acceptsChar(piece, before)
  })
}

/**
 * Whether `value` matches the glob `pattern` (see this module's doc comment for the exact
 * syntax). Nothing is cached: compiling a category glob costs microseconds, and a cache would make a
 * pattern's code paths run only for the first caller.
 * @param value - the string to test (an exception category such as `"security/xss"`).
 * @param pattern - the glob to test it against.
 * @returns `true` when the whole of `value` matches `pattern`.
 * @throws {Error} when `pattern` is over 1000 characters, or its brace groups expand to too many alternatives.
 */
export function globMatch(value: string, pattern: string): boolean {
  const alternatives = expandBraces(pattern).map(tokenize)
  return alternatives.some((tokens) => {
    const start = Array.from({ length: value.length + 1 }, (_, position) => position === 0)
    const end = tokens.reduce((current, token) => step(token, value, current), start)
    return end[value.length] === true
  })
}
