// Whether a script is the one Node was started with, so its `runMain()` runs when invoked and stays
// quiet when a test imports it. Node gives a module's `import.meta.url` as its real path, with every
// symlink resolved, but leaves `process.argv[1]` as typed. Comparing the two as written fails
// whenever the path runs through a link (a symlinked worktree or node_modules, or macOS's /tmp,
// which links to /private/tmp), and the script then exits 0 having done nothing. So both sides are
// resolved to real paths first.

import { realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"

/**
 * @param {string} moduleUrl - The script's own `import.meta.url`.
 * @param {string | undefined} [entry] - The path Node was started with; `process.argv[1]` by default.
 * @returns {boolean} Whether `entry` and `moduleUrl` name the same file once every link is resolved.
 *   False when there is no entry (as under `node -e`), or either path does not name a file.
 */
export function getIsMain(moduleUrl, entry = process.argv[1]) {
  if (entry === undefined || entry === "") return false
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(moduleUrl))
  } catch {
    return false
  }
}
