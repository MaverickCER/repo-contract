/**
 * Tells whether a value is an object whose fields can be read: anything `typeof` calls "object" except `null`, so a
 * list, a class instance and an object with no prototype all count, and a function does not. Callers that refuse a
 * list check `Array.isArray` themselves. It lets a validator read fields from an untrusted value without a cast.
 * @param value - the value to test.
 * @returns `true` when `value` is a non-null object.
 */
export function getIsObject(value: unknown): value is Readonly<Record<PropertyKey, unknown>> {
  return typeof value === "object" && value !== null
}
