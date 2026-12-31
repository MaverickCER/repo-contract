// Field checks the exception registries share. Each pushes one message naming the record and the
// field when the value is wrong, and returns whether it was right, so a schema can collect every
// problem in one pass. Internal: not re-exported from repo-contract/helpers.

import { getIsOneOf } from "../parsing/get-is-one-of.js"

const WINDOWS_DRIVE_PATH = /^[A-Za-z]:[/\\]/

/**
 * Whether `file` is a well-formed repository-relative POSIX path. It must be non-empty and never
 * absolute (POSIX `/...` or a Windows drive path). It must never be backslash-separated or contain
 * a `..` segment. This is defense-in-depth against a hand-edited record smuggling in a path that
 * escapes the repository root.
 * @param file - The candidate `file` value.
 * @returns `true` if `file` is a well-formed repository-relative POSIX path.
 */
function getIsWellFormedRepoRelativePath(file: string): boolean {
  if (file.length === 0) return false
  if (file.startsWith("/") || WINDOWS_DRIVE_PATH.test(file)) return false
  if (file.includes("\\")) return false
  return !file.split("/").includes("..")
}

/**
 * @param value - a record's `file`, untrusted.
 * @param at - the record's place, such as `exceptions[2]`.
 * @param errors - collects the message.
 * @returns whether `value` is a well-formed repository-relative path.
 */
export function checkRepoPath(value: unknown, at: string, errors: string[]): value is string {
  if (typeof value === "string" && getIsWellFormedRepoRelativePath(value)) return true
  errors.push(
    `${at}.file must be a non-empty, repository-relative POSIX path with no ".." segments (got ${JSON.stringify(value)}).`,
  )
  return false
}

/**
 * @param value - a record field, untrusted.
 * @param at - the record's place, such as `exceptions[2]`.
 * @param name - the field's name, such as `line`.
 * @param errors - collects the message.
 * @returns whether `value` is an integer from 1.
 */
export function checkPositiveInteger(
  value: unknown,
  at: string,
  name: string,
  errors: string[],
): value is number {
  if (Number.isInteger(value) && Number(value) >= 1) return true
  errors.push(`${at}.${name} must be a positive integer (got ${JSON.stringify(value)}).`)
  return false
}

/**
 * @param value - a record field, untrusted.
 * @param allowed - the values it may take.
 * @param at - the record's place, such as `exceptions[2]`.
 * @param name - the field's name, such as `category`.
 * @param errors - collects the message.
 * @returns whether `value` is one of `allowed`.
 */
export function checkOneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  at: string,
  name: string,
  errors: string[],
): value is T {
  if (getIsOneOf(allowed, value)) return true
  errors.push(
    `${at}.${name} must be one of ${allowed.map((entry) => JSON.stringify(entry)).join(", ")} (got ${JSON.stringify(value)}).`,
  )
  return false
}
