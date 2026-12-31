#!/usr/bin/env node
// Root benchmark orchestrator: runs each suite through the shared internal-package-contract benchmark
// contract (under tsx, because the suites import repo-contract's own TypeScript source). Measuring is
// not part of `npm run contract`: CI measures in its `benchmark-pr` job. The contract's `benchmark-check`
// runs `--check`, which loads each suite and validates its documentation and shape without measuring.

import { execFileSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"

const benchmarksRoot = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(benchmarksRoot, "..")
const runSuite = path.join(
  repoRoot,
  "node_modules",
  "@maverickcer",
  "internal-package-contract",
  "scripts",
  "benchmark",
  "run-suite.mjs",
)
const SUITES = [
  "performance-checks",
  "performance-policy-evidence",
  "performance-api-contract",
  "performance-exceptions",
  "performance-startup",
]
const extra = process.argv.slice(2)

for (const name of SUITES) {
  console.log(`\n[benchmark] ${name}: running...`)
  execFileSync(
    process.execPath,
    [
      path.join(repoRoot, "node_modules", ".bin", "tsx"),
      runSuite,
      path.join(benchmarksRoot, name, "suite.mjs"),
      ...extra,
    ],
    { cwd: repoRoot, stdio: "inherit" },
  )
}
