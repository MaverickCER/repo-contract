// One sample of the startup suite, run in a fresh node process: import the built package the way a
// consumer's runner does, configure n checks, and run one of them. Usage:
//   node one-check.mjs <dist folder> <configured checks> <package|bare>
// `bare` spawns the same one process with no repo-contract, the baseline.

import { spawn } from "node:child_process"
import path from "node:path"
import { pathToFileURL } from "node:url"

const [dist, count, mode] = process.argv.slice(2)
const configured = Number(count)

/** Spawns `node -e ""` once and resolves when it exits. */
function runBareSpawn() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["-e", ""], { stdio: "ignore" })
    child.on("exit", resolve)
    child.on("error", reject)
  })
}

if (mode === "bare") {
  await runBareSpawn()
} else {
  const { runRepoContract } = await import(pathToFileURL(path.join(dist, "index.js")).href)
  // A real config imports presets too, so their load cost is part of every run.
  await import(pathToFileURL(path.join(dist, "presets.js")).href)
  const checks = {}
  for (let index = 0; index < configured; index += 1) {
    checks[`check-${String(index)}`] = {
      run: [process.execPath, "-e", ""],
      policy: () => ({ outcome: "pass", rationale: "done" }),
    }
  }
  const run = await runRepoContract({ checks, spawn, env: process.env }, { checks: ["check-0"] })
  if (!run.verdict.passed) process.exitCode = 1
}
