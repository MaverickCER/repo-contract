// Runs a script that takes an artifacts folder holding this package's packed tarball, as CI's jobs
// run it after `npm pack --pack-destination artifacts`, so the local gate runs the same script:
//
//   node scripts/with-packed-tarball.mjs <script> [args...]
//
// It packs the package (lifecycle scripts off: the gate built dist/ already) into a fresh temp
// folder, runs `node <script> [args...] <folder>`, removes the folder, and exits with the script's
// exit code. Node built-ins only.

import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const [script, ...args] = process.argv.slice(2)
if (script === undefined) {
  console.error("usage: node scripts/with-packed-tarball.mjs <script> [args...]")
  process.exit(2)
}
const windows = process.platform === "win32"
const folder = mkdtempSync(path.join(tmpdir(), "repo-contract-packed-"))
let status = 1
try {
  const pack = spawnSync(
    "npm",
    ["pack", "--silent", "--ignore-scripts", "--pack-destination", folder],
    {
      stdio: ["ignore", "ignore", "inherit"],
      shell: windows,
    },
  )
  if (pack.status !== 0) {
    console.error(`npm pack exited ${String(pack.status ?? pack.signal)}`)
  } else {
    const run = spawnSync(process.execPath, [script, ...args, folder], { stdio: "inherit" })
    status = run.status ?? 1
  }
} finally {
  rmSync(folder, { recursive: true, force: true })
}
process.exit(status)
