import type { CheckExecutionEntry } from "./run-checks.js"

/**
 * Names the checks an interrupted run left unfinished: those aborted by the run's signal and those
 * killed because the host received SIGINT or SIGTERM. A check skipped by fail-fast is not listed,
 * because the caller asked for that. A check that timed out, was signaled from outside or failed
 * to spawn reached its own end, so it is not listed either.
 * @param entries - Each check's id, definition and evidence, in declaration order.
 * @returns The ids of the unfinished checks, in declaration order.
 * @internal
 */
export function unfinishedChecks(entries: readonly CheckExecutionEntry[]): readonly string[] {
  return entries
    .filter(([, , evidence]) => {
      if (evidence.status === "host_terminated") return true
      return evidence.status === "aborted" && evidence.skipReason === undefined
    })
    .map(([checkId]) => checkId)
}
