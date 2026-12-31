// The path glob the preset scans match with: `*` (any run without `/`), `**` (any run), a `**/` segment (zero or
// more whole directories), `?` (one character but `/`) and `\x` (the literal x). Every other character, brackets
// and braces included, is itself, as in CODEOWNERS. It builds no RegExp: a set of glob positions steps through the
// path, so the cost is the path's length times the glob's, whatever the pattern.

/**
 * @param {string} glob - The glob.
 * @returns {{ kind: string, char?: string }[]} One token per glob element.
 */
function tokens(glob) {
  const out = []
  for (let i = 0; i < glob.length; i += 1) {
    const char = glob.charAt(i)
    if (char === "\\" && i + 1 < glob.length) {
      i += 1
      out.push({ kind: "literal", char: glob.charAt(i) })
    } else if (glob.startsWith("**/", i)) {
      out.push({ kind: "directories" })
      i += 2
    } else if (glob.startsWith("**", i)) {
      out.push({ kind: "any" })
      i += 1
    } else if (char === "*") {
      out.push({ kind: "segment" })
    } else if (char === "?") {
      out.push({ kind: "one" })
    } else {
      out.push({ kind: "literal", char })
    }
  }
  return out
}

/**
 * Adds every position reachable without reading a character: past a star, or past a globstar directory segment
 * when the path is at the start of a name, so the segment stands for no directory at all. Every such move goes
 * forward one position, so one pass in order reaches them all.
 * @param {Uint8Array} on - 1 at each position the match may be at; grown in place.
 * @param {{ kind: string }[]} list - The glob's tokens.
 * @param {boolean} atNameStart - Whether the next character starts a name: the path's first, or one after `/`.
 * @returns {boolean} Whether any position is on.
 */
function closure(on, list, atNameStart) {
  let any = false
  for (let state = 0; state < on.length; state += 1) {
    if (on[state] === 0) continue
    any = true
    const kind = list[state]?.kind
    if (kind === "segment" || kind === "any" || (kind === "directories" && atNameStart)) {
      on[state + 1] = 1
    }
  }
  return any
}

/**
 * Whether a path matches a glob. Two arrays of glob positions are reused for every character, so the cost is the
 * path's length times the glob's, with nothing allocated per character.
 * @param {string} value - The path, written with `/`.
 * @param {string} glob - The glob.
 * @returns {boolean} Whether the whole path matches.
 */
export function pathGlobMatches(value, glob) {
  const list = tokens(glob)
  let on = new Uint8Array(list.length + 1)
  let next = new Uint8Array(list.length + 1)
  on[0] = 1
  closure(on, list, true)
  for (const char of value) {
    next.fill(0)
    for (let state = 0; state < list.length; state += 1) {
      if (on[state] === 0) continue
      const token = list[state]
      if (token.kind === "literal") {
        if (token.char === char) next[state + 1] = 1
      } else if (token.kind === "one") {
        if (char !== "/") next[state + 1] = 1
      } else if (token.kind === "segment") {
        if (char !== "/") next[state] = 1
      } else {
        // `**` stays on any character. A `**/` segment stays too, and a `/` may also end it.
        next[state] = 1
        if (token.kind === "directories" && char === "/") next[state + 1] = 1
      }
    }
    if (!closure(next, list, char === "/")) return false
    ;[on, next] = [next, on]
  }
  return on[list.length] === 1
}
