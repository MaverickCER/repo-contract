import { fileURLToPath } from "node:url"

/** This checkout's own CLI entry, which a `repo-contract ...` command runs in a test. */
export const BIN = fileURLToPath(new URL("../../bin/repo-contract.mjs", import.meta.url))

/**
 * The program and arguments a test spawns for a check's `run`. A `repo-contract` command runs this
 * checkout's bin with the running node, as an installed `repo-contract` would.
 * @param run - The check's `run` array.
 * @returns The program and its arguments.
 */
export function checkCommand(run: readonly string[]): [string, string[]] {
  return run[0] === "repo-contract"
    ? [process.execPath, [BIN, ...run.slice(1)]]
    : [run[0]!, run.slice(1)]
}
