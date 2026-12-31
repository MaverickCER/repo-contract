import { assert } from "vitest"

/**
 * Fails with every problem on its own line. A diff of `expect(problems).toEqual([])` shortens a long list to
 * `[ …(10) ]`, so a check that lists problems would hide most of them.
 * @param problems - One line per problem; empty when the check passes.
 * @param what - What was checked, named at the top of the failure.
 */
export function expectNoProblems(problems: readonly string[], what: string): void {
  if (problems.length === 0) return
  assert.fail(`${what}: ${String(problems.length)} problems\n${problems.join("\n")}`)
}
