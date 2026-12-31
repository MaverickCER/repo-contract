/**
 * Tells whether a value is a list whose every entry is a string. It narrows an untrusted value without a cast.
 * @param value - the value to test.
 * @returns `true` when `value` is an array of strings, including an empty one.
 */
export function getIsStringList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string")
}
