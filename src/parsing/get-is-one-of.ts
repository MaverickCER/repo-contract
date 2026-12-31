/**
 * Tells whether a value is one of a fixed list's entries, compared strictly, so a value of another type never
 * matches. It narrows an untrusted value to the list's entry type without a cast.
 * @param allowed - the entries the value may be.
 * @param value - the value to test.
 * @returns `true` when `value` is one of `allowed`.
 */
export function getIsOneOf<T>(allowed: readonly T[], value: unknown): value is T {
  return allowed.some((entry) => entry === value)
}
