const TRUTHY = ["1", "true", "yes"]

/**
 * @param value - An environment variable's value, or undefined when it is not set.
 * @returns True for `1`, `true` or `yes`, in any case: how `CI` and the scope variables turn on.
 */
export function getIsTruthy(value: string | undefined): boolean {
  return value !== undefined && TRUTHY.includes(value.toLowerCase())
}
