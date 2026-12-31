// The core call scripts/smoke-floor.mjs makes for repo-contract, from inside the consumer folder.
// It runs one contract with a check that spawns this Node with an empty program, as a consumer
// would: the consumer passes spawn and env, since repo-contract never reads either itself.

import { spawn } from "node:child_process"
import { defineRepoContract, runRepoContract } from "repo-contract"

/** Runs a one-check contract and throws unless it passes. */
export default async function runCore() {
  const config = defineRepoContract({
    spawn,
    env: process.env,
    checks: {
      noop: {
        run: [process.execPath, "-e", ""],
        policy: ({ result }) =>
          result.exitCode === 0
            ? { outcome: "pass", rationale: "exited 0" }
            : { outcome: "fail", rationale: "expected exit code 0" },
      },
    },
  })
  const { verdict } = await runRepoContract(config)
  if (verdict.passed !== true || verdict.checks.noop.outcome !== "pass") {
    throw new Error(`expected the noop check to pass, got ${JSON.stringify(verdict.checks.noop)}`)
  }
}
