/** The longest regular expression source an option may hold. */
export const MAX_PATTERN_LENGTH = 200

/** A group the scan is inside. */
interface OpenGroup {
  /** The group around it, or `undefined` for one at the top. */
  readonly around: OpenGroup | undefined
  /** Whether it holds an unbounded quantifier yet. */
  holdsQuantifier: boolean
}

/**
 * Finds the nesting that makes a regular expression take super-linear time: an unbounded
 * quantifier applied to a group that already holds one, as in `(a+)+`. This is the same
 * "no nested quantifiers" rule this project's `security/detect-unsafe-regex` lint applies.
 * @param source - a regular expression source. The answer is meant for one that compiles, but the
 *   scan ends on any string.
 * @returns whether an unbounded quantifier wraps another one.
 */
export function hasNestedQuantifier(source: string): boolean {
  // An escape and a whole class each match one character, so each counts as a plain one, and `{n,}` counts as `+`.
  // Escapes go first, so an escaped bracket neither opens nor closes a class.
  const plain = source
    .replace(/\\./gs, "x")
    .replace(/\[[^\]]*\]/g, "x")
    .replace(/\{\d+,\}/g, "+")
  // One piece at a time: an opening parenthesis, or a closing one or any other character with the quantifier after
  // it. Built here rather than at module load, so mutation testing runs the tests against each change to it.
  const piece = /(\()|(?:(\))|.)([*+])?/gs
  let group: OpenGroup | undefined
  for (const [, opening, closing, quantifier] of plain.matchAll(piece)) {
    if (opening !== undefined) {
      group = { around: group, holdsQuantifier: false }
      continue
    }
    const closesQuantified = closing !== undefined && group?.holdsQuantifier === true
    if (closesQuantified && quantifier !== undefined) return true
    if (closing !== undefined) group = group?.around
    if (group !== undefined && (closesQuantified || quantifier !== undefined)) {
      group.holdsQuantifier = true
    }
  }
  return false
}
