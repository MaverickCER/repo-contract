/** The most runs history.json keeps (see contract-history.mjs). */
export const MAX_HISTORY_ENTRIES: number
/** The default byte budget for history.json's entries, as written. */
export const DEFAULT_HISTORY_MAX_BYTES: number
/** The note that replaces a stdout history.json drops. */
export const OMITTED_STDOUT: string
/** The byte budget from REPO_CONTRACT_HISTORY_MAX_BYTES, or the default. */
export function readHistoryMaxBytes(env: Record<string, string | undefined>): number
/** One run as history.json stores it: a check whose stdout parsed keeps `output` and drops `stdout`. */
export function formatCompactEntry(entry: {
  evidence: { checks: Record<string, Record<string, unknown>> }
  verdict: unknown
}): { evidence: unknown; verdict: unknown }
/** The newest entries that fit both limits, oldest first; the newest entry is always kept. */
export function trimHistory(
  history: readonly unknown[],
  maxEntries?: number,
  maxBytes?: number,
): unknown[]
/**
 * Reads history.json, applies `update` and writes the result under a lock (`<file>.lock`), through a temporary file
 * renamed into place. An unreadable log is reset with a warning.
 */
export function updateHistory(input: {
  file: string
  update: (history: unknown[]) => unknown[]
  waitMs?: number
  warn?: (line: string) => void
}): Promise<unknown[]>
/**
 * Appends one line to a log (such as runs.jsonl) under the same lock as `updateHistory` (`<file>.lock`), so two runs
 * at once never tear a line on any platform.
 */
export function appendLine(input: { file: string; line: string; waitMs?: number }): Promise<void>
