// The default `concurrency` for the scripts and the CLI: one check per core, fewer when total
// memory cannot hold that many, the same rule `runRepoContract` applies. The library never reads
// the operating system, so this is where it is read, and the numbers go to the library's pure
// `getDefaultConcurrency`.

import os from "node:os"

/**
 * @param {{ getDefaultConcurrency: (resources: { cores: number, memoryBytes: number }) => number }} engine - The library's exports (`import * as engine from "repo-contract"`).
 * @param {{ availableParallelism: () => number, totalmem: () => number }} [system] - What reports the machine's cores and total memory.
 * @returns {number} The number of checks to run at once, at least 1.
 */
export function systemConcurrency(engine, system = os) {
  return engine.getDefaultConcurrency({
    cores: system.availableParallelism(),
    memoryBytes: system.totalmem(),
  })
}
