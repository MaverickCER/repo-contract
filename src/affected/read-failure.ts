import type { Widening } from "./types.js"
import { getOwnErrorCode } from "../helpers/read-if-present.js"

/**
 * @param file - The file the `readFile` capability failed on.
 * @param error - What it rejected with.
 * @returns The widening to report: the whole project, naming the file and the system's code.
 */
export const readFailure = (file: string, error: unknown): Widening => ({
  reason: "read-failed",
  file,
  to: "full",
  detail: `could not be read (${getOwnErrorCode(error) ?? "UNKNOWN"})`,
})
