import { describe, expect, it } from "vitest"
import { hasNestedQuantifier } from "../../../../src/presets/rules/regex-safety.js"

// Every source here compiles: hasNestedQuantifier takes only sources that do.
const NESTED: readonly (readonly [label: string, source: string])[] = [
  ["plus on plus", "(a+)+"],
  ["star on plus", "(?:a|b+)*"],
  ["plus on star", "(a*)+"],
  ["open range on plus", "(a{2,})+"],
  ["a two-digit open range", "(a{12,})+"],
  ["plus on open range", "(a+){2,}"],
  ["an escape", "(\\d+)+"],
  ["a class", "([a]+)+"],
  ["an empty class", "([]+)+"],
  ["an escaped bracket in a class", "([\\]]+)+"],
  ["an inner group", "((a+))+"],
  ["an inner group and more", "((a+)b)+"],
  ["a quantified empty group", "(()+)+"],
  ["a mark before a child group", "(a+(b))+"],
  ["the second group", "(a)(b+)+"],
  ["a mark before another character", "(a+b)+"],
]

const SAFE: readonly (readonly [label: string, source: string])[] = [
  ["empty", ""],
  ["one character", "a"],
  ["one group", "(a+)"],
  ["two quantifiers", "a+b+"],
  ["a closed range", "(a{2})+"],
  ["braces with no count", "(a{,})+"],
  ["a group without one", "(a)+"],
  ["a quantifier after the group", "(a+)b+"],
  ["a quantified group after", "(a+)(b)+"],
  ["a group in the middle", "a(b+)"],
  ["escaped parentheses", "\\(a+\\)+"],
  ["an escaped plus", "(a\\+)+"],
  ["a plus in a class", "(a[+])+"],
  ["a class holding a plus", "([+])+"],
  ["a class holding a group", "[(+)+]"],
  ["a class holding a close and a plus", "(a+[)+])"],
  ["an escaped bracket before a close", "(a+[\\])+])"],
  ["an escaped bracket in a class", "([\\])+])"],
  ["two classes", "[a][)+]"],
  ["a class after a group", "(())[]"],
  ["a bracket after a group", "()a][]"],
  ["two quantifiers in one group", "(a+b*)"],
]

describe("hasNestedQuantifier", () => {
  it.each(NESTED)("finds nesting through %s", (_label, source) => {
    expect(hasNestedQuantifier(source)).toBe(true)
  })

  it.each(SAFE)("finds none in %s", (_label, source) => {
    expect(hasNestedQuantifier(source)).toBe(false)
  })

  it("ends on a source that does not compile, such as a class that never closes", () => {
    expect(hasNestedQuantifier("[a")).toBe(false)
    expect(hasNestedQuantifier("(a+[\\")).toBe(false)
    expect(hasNestedQuantifier(")+")).toBe(false)
  })

  it("holds only sources that compile", () => {
    for (const [, source] of [...NESTED, ...SAFE]) expect(() => new RegExp(source)).not.toThrow()
  })
})
