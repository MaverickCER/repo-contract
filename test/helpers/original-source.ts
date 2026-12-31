/**
 * Stryker's mutant runs load an instrumented copy of each mutated file. The copy starts with
 * three helper functions that Stryker prints itself (`stryNS_9fa48`, `stryCov_9fa48`,
 * `stryMutAct_9fa48`). The first reads `g.process.env`. A test that scans source text for
 * forbidden calls must look past those helpers, or it fails under mutation on code the file
 * never wrote.
 */
const PRELUDE_START = "function stryNS_9fa48()"
const PRELUDE_END = "  stryMutAct_9fa48 = isActive;\n  return isActive(id);\n}\n"

/**
 * Returns `code` without Stryker's instrumentation helpers. Code without them is returned as is.
 *
 * @param code - The text of a source file, instrumented or not.
 * @returns The text with Stryker's helper functions taken out.
 * @throws Error when the helpers start but their known end is missing: the prelude changed shape,
 *   and a scan of the remaining text would not be trustworthy.
 */
export function removeStrykerPrelude(code: string): string {
  const start = code.indexOf(PRELUDE_START)
  if (start === -1) return code
  const end = code.indexOf(PRELUDE_END, start)
  if (end === -1) {
    throw new Error(
      "Stryker's instrumentation prelude has no known end; update test/helpers/original-source.ts",
    )
  }
  return code.slice(0, start) + code.slice(end + PRELUDE_END.length)
}
