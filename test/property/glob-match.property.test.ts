import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { globMatch } from "../../src/helpers/glob-match.js"

// globMatch once advanced each token by trying every (from, to) pair of positions, which cost the pattern's size times
// the square of the value's. It now passes once over the value per token. The matcher it replaced is kept below,
// unchanged, as the oracle: on any pattern and value both must agree.

// A small alphabet, so random patterns and values collide often enough to match.
const VALUE_CHARS = ["a", "b", "-", "/", "."]
const PATTERN_PIECES = [
  "a",
  "b",
  "-",
  "/",
  ".",
  "*",
  "**",
  "**/",
  "?",
  "[a-b]",
  "[!a]",
  "[^-]",
  "{a,b}",
  "{a,**/}",
  "\\*",
  "{x}",
]

const value = fc.string({ maxLength: 14, unit: fc.constantFrom(...VALUE_CHARS) })
const pattern = fc
  .array(fc.constantFrom(...PATTERN_PIECES), { maxLength: 8 })
  .map((pieces) => pieces.join(""))

describe("globMatch, against the quadratic matcher it replaced", () => {
  it("agrees on every pattern and value", () => {
    fc.assert(
      fc.property(pattern, value, (glob, candidate) => {
        expect(globMatch(candidate, glob)).toBe(quadraticGlobMatch(candidate, glob))
      }),
      { numRuns: 5000 },
    )
  })

  it("throws or matches alike at the brace expansion limit: every chain of up to four groups of 2 to 4, and every five-group chain within 256 patterns of the limit", () => {
    const outcome = (match: (candidate: string, glob: string) => boolean, glob: string): string => {
      try {
        return String(match("a".repeat(6), glob))
      } catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    }
    const sizes = [2, 3, 4]
    // Expanding takes one pattern per node of the expansion tree, plus the empty check: 1 + g1 + g1*g2 + ... + 1.
    // Only five-group chains come near the 1,024 limit; those far below it repeat what the shorter chains prove,
    // at most of the cost, so they are left out.
    const getTaken = (chain: readonly number[]): number => {
      let taken = 2
      let product = 1
      for (const size of chain) {
        product *= size
        taken += product
      }
      return taken
    }
    const chains: string[] = []
    for (let length = 1; length <= 5; length += 1) {
      for (let code = 0; code < sizes.length ** length; code += 1) {
        const chain = Array.from(
          { length },
          (_, place) => sizes[Math.floor(code / sizes.length ** place) % sizes.length] ?? 2,
        )
        if (length < 5 || getTaken(chain) > 1024 - 256) {
          chains.push(
            chain.map((size) => `{${["a", "b", "c", "d"].slice(0, size).join(",")}}`).join(""),
          )
        }
      }
    }
    const outcomes = chains.map((glob): readonly [string, string] => [
      outcome(globMatch, glob),
      outcome(quadraticGlobMatch, glob),
    ])
    expect(outcomes.filter(([now, before]) => now !== before)).toEqual([])
    expect(new Set(outcomes.map(([now]) => now.startsWith("Glob pattern")))).toEqual(
      new Set([true, false]),
    )
  })

  it("agrees on values built from the pattern's own pieces, which match more often", () => {
    const pieces = fc.array(fc.constantFrom("a", "b", "/", "ab/", "-"), { maxLength: 6 })
    fc.assert(
      fc.property(pattern, pieces, (glob, parts) => {
        const candidate = parts.join("")
        expect(globMatch(candidate, glob)).toBe(quadraticGlobMatch(candidate, glob))
      }),
      { numRuns: 5000 },
    )
  })
})

// ---- The matcher globMatch replaced (src/helpers/glob-match.ts before 2026-12-29), unchanged but for its name. ----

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

/** One `x-y` range inside a class body (a lone or trailing `-` is a literal dash). */
const CLASS_RANGE = /[\s\S]-[\s\S]/g

const TOKEN = /\\(.)|\*\*\/|\*\*|\*|\?|\[([^\]]+)\]|[\s\S]/g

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
  const finished = Array.from({ length: MAX_EXPANSIONS }).some(() => {
    const next = pending.pop()
    if (next === undefined) return true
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
    return false
  })
  if (!finished) {
    throw new Error(
      `Glob pattern ${JSON.stringify(pattern)} expands to too many brace alternatives.`,
    )
  }
  return done
}

/**
 * Tokenizes one brace-free glob.
 * @param pattern - the brace-free glob.
 * @returns its tokens, in order.
 */
function tokenize(pattern: string): readonly Token[] {
  return [...pattern.matchAll(TOKEN)].map((match): Token => {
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
  const ranges = members.match(CLASS_RANGE) ?? []
  const singles = members.replace(CLASS_RANGE, "")
  return (
    ranges.some((range) => range.charAt(0) <= char && char <= range.charAt(2)) ||
    singles.includes(char)
  )
}

/**
 * Whether one token can consume exactly `value.slice(from, to)`.
 * @param piece - the token.
 * @param value - the value being matched.
 * @param from - where the token starts.
 * @param to - where the token would end.
 * @returns `true` when the token matches that span.
 */
function canGo(piece: Token, value: string, from: number, to: number): boolean {
  const char = value.charAt(from)
  switch (piece.kind) {
    case "literal":
      return to === from + 1 && char === piece.char
    case "one":
      return to === from + 1 && char !== "/"
    case "class":
      return to === from + 1 && char !== "/" && classContains(char, piece.members) !== piece.negated
    case "star":
      return to >= from && !value.slice(from, to).includes("/")
    case "globstar":
      return to >= from
    case "globstar-slash":
      return to >= from && (to === from || value.charAt(to - 1) === "/")
  }
}

/**
 * Advances the set of reachable value positions across one token.
 * @param piece - the token to consume.
 * @param value - the value being matched.
 * @param current - which positions are reachable before the token.
 * @param positions - `0..value.length`, precomputed once per match.
 * @returns which positions are reachable after the token.
 */
function step(
  piece: Token,
  value: string,
  current: readonly boolean[],
  positions: readonly number[],
): boolean[] {
  return positions.map((to) =>
    positions.some((from) => current[from] && canGo(piece, value, from, to)),
  )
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
function quadraticGlobMatch(value: string, pattern: string): boolean {
  const alternatives = expandBraces(pattern).map(tokenize)
  const positions = Array.from({ length: value.length + 1 }, (_, index) => index)
  return alternatives.some((tokens) => {
    const start = positions.map((position) => position === 0)
    const end = tokens.reduce((current, token) => step(token, value, current, positions), start)
    return end[value.length] === true
  })
}
