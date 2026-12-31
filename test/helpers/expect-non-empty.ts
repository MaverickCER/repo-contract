import { expect } from "vitest"

/**
 * Asserts that a collection a test is about to loop over holds at least one item, then returns its
 * items as an array. A loop over an empty collection runs no `expect` at all, so a test that checks
 * "every finding names its file" would pass on a run that found nothing. Wrapping the loop's
 * collection, as in `for (const finding of expectNonEmpty(evidence.findings))`, turns that empty
 * run into a failure. test/unit/meta/vacuous-rows.test.ts treats a wrapped collection as guarded.
 * @param items - The collection the loop reads: an array, a `Set`, a `Map`, or any other iterable.
 * @param label - What the collection is, for the failure message.
 * @returns The collection's items, in iteration order.
 */
export function expectNonEmpty<T>(items: Iterable<T>, label = "the collection"): T[] {
  const list = [...items]
  expect(
    list.length,
    `${label} must not be empty: a loop over it would assert nothing`,
  ).toBeGreaterThan(0)
  return list
}
