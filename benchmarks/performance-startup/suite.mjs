// repo-contract benchmark suite: startup, the cost of a fresh process that imports the built package,
// loads a config and runs one check. How to read and write one: ../READING-BENCHMARKS.md and
// ../WRITING-BENCHMARKS.md.
//
// Unlike the other suites, this one measures the built package (`dist/`), because module loading is
// the cost in question and tsx would add its own. `npm run build` must run first; CI's benchmark job
// does.

import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { defineSuite } from "@maverickcer/internal-package-contract/benchmark"

const here = path.dirname(fileURLToPath(import.meta.url))
const dist = path.resolve(here, "../../dist")
const child = path.join(here, "one-check.mjs")
// Each sample starts a node process and spawns one more, so a sample takes a few hundred
// milliseconds; five samples keep a run of the ladder under a minute.
const PROCESS_BOUND = {
  warmupIterations: 1,
  minIterations: 5,
  maxIterations: 5,
  targetDurationMs: 0,
}

/** Refuses to measure a missing build, which would otherwise read as a fast failure. */
function requireDist(n) {
  if (!existsSync(path.join(dist, "index.js")) || !existsSync(path.join(dist, "presets.js"))) {
    throw new Error("benchmarks/performance-startup measures dist/: run `npm run build` first.")
  }
  return n
}

/** Runs one sample in a fresh node process and rejects if it fails. */
function sample(n, mode) {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [child, dist, String(n), mode], (error) => {
      if (error) reject(error)
      else resolve(n)
    })
  })
}

const CHECKS = {
  name: "configured checks",
  how: "swept",
  description:
    "How many checks the config declares. One of them runs; the rest are loaded and validated.",
}
const SELECTED = {
  name: "checks run",
  how: "fixed",
  value: 1,
  description:
    "One check runs, as when a developer reruns a single failing check. Running more is the checks suite's subject.",
}
const PROCESS = {
  name: "work per check",
  how: "fixed",
  value: 'the fastest real process (node -e "")',
  description: "The one check spawns a process that does nothing, so the time measured is startup.",
}
const RUNTIME = {
  name: "runtime",
  how: "fixed",
  value: "Node (V8), the built ESM entry points",
  description:
    "Measured on Node only, importing dist/index.js and dist/presets.js as a consumer's runner does.",
}

export default defineSuite({
  package: { name: "repo-contract", bundleFiles: ["dist/index.js", "dist/presets.js"] },
  tiers: [10, 20, 40, 80, 160, 320, 640],

  workload: {
    unit: "check",
    description:
      "One check declared in the config. This repository declares around forty; the ladder reaches 640 to show how config loading grows. It stops there because every sample starts a fresh process.",
    typicalN: 40,
  },

  endToEnd: {
    purpose:
      "Shows what a developer pays to start repo-contract for one check. A fresh node process imports the package and its presets, loads a config of n checks, runs one and prints nothing. The baseline starts node and spawns the same one process with no repo-contract. The ratio is the startup overhead paid on every `npm run contract` and every single-check rerun, before any tool's own cost.",
    baseline: {
      description: "Start node and spawn one trivial process directly, with no repo-contract.",
      sampling: PROCESS_BOUND,
      setup: (n) => requireDist(n),
      run: (n) => sample(n, "bare"),
    },
    withPackage: {
      description:
        "Start node, import dist/index.js and dist/presets.js, declare n trivial checks and run one of them through runRepoContract.",
      sampling: PROCESS_BOUND,
      setup: (n) => requireDist(n),
      run: (n) => sample(n, "package"),
    },
    variables: [CHECKS, SELECTED, PROCESS, RUNTIME],
  },

  notBenchmarked: {},

  functions: [
    {
      id: "one-check-run",
      name: "A one-check run in a fresh process (import, config load, runRepoContract)",
      why: "It is the floor under every contract run and every rerun of one failing check. A slow start is paid before any tool runs, on every pre-push hook and CI job.",
      poorPerformanceMeans:
        "A slow pre-push hook even when one fast check is selected, and a config with many checks that costs time before anything runs.",
      expectedComplexity: "linear",
      complexityReason:
        "Importing the package is a fixed cost. Each declared check is validated once and its environment is checked for secrets once. So the rest grows in proportion to the number of checks declared.",
      variables: [CHECKS, SELECTED, PROCESS, RUNTIME],
      notCovered: [
        {
          name: "a TypeScript config loaded through tsx",
          reason:
            "tsx's transpile cost belongs to tsx and grows with the config file, not with repo-contract, so the checks are declared in plain JavaScript here.",
        },
      ],
      covers: {
        runRepoContract: {
          "config.checks": "swept",
          "config.env": "fixed: `process.env`, passed by reference as a consumer's config does",
          "config.spawn": "fixed: node's `child_process.spawn`, as a consumer's config passes it",
          "options.checks":
            "fixed: one check selected, the single-check rerun this suite exists to price",
        },
      },
      inEndToEnd: {
        callsPerOperation: 1,
        description: "This is the end-to-end operation itself.",
      },
      sampling: PROCESS_BOUND,
      setup: (n) => requireDist(n),
      run: (n) => sample(n, "package"),
    },
  ],
})
