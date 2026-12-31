/**
 * Memory one check is assumed to need when the caller gives no figure: 512 MiB. A typecheck or a
 * test run is the usual heavy one; this keeps a laptop with little memory from swapping.
 * @public
 * @example
 * ```ts
 * import { DEFAULT_CHECK_MEMORY_BYTES, getDefaultConcurrency } from "repo-contract"
 * import { availableParallelism, totalmem } from "node:os"
 *
 * const concurrency = getDefaultConcurrency({
 *   cores: availableParallelism(),
 *   memoryBytes: totalmem(),
 *   checkMemoryBytes: DEFAULT_CHECK_MEMORY_BYTES,
 * })
 * ```
 */
export const DEFAULT_CHECK_MEMORY_BYTES = 512 * 1024 ** 2

/**
 * What the machine offers. The caller reads it (for example from `node:os`) because the library
 * never reads the operating system itself.
 * @public
 */
export interface ConcurrencyResources {
  /** Cores available to this process, such as `os.availableParallelism()`. */
  readonly cores: number
  /**
   * Memory the checks share, in bytes, such as `os.totalmem()`. Total rather than free memory: macOS counts its file
   * cache as used, so its free figure would hold most runs to one check.
   */
  readonly memoryBytes: number
  /**
   * Memory each check is assumed to need, in bytes.
   * @defaultValue `DEFAULT_CHECK_MEMORY_BYTES`
   */
  readonly checkMemoryBytes?: number
}

/**
 * @param name - The input's name, for the error.
 * @param value - The value to check.
 * @throws {RangeError} If the value is not a number of at least 0.
 */
function requireAtLeastZero(name: string, value: number): void {
  if (!(value >= 0)) {
    throw new RangeError(`${name} must be a number of at least 0, not ${String(value)}.`)
  }
}

/**
 * Picks how many checks to run at once: one per core, fewer when memory cannot hold that many.
 * It is the default `concurrency` for a consumer that sets none. `isolated` checks still run alone
 * whatever this returns, because the scheduler treats them as barriers.
 * @param resources - The cores and memory the caller measured.
 * @returns A whole number of at least 1.
 * @throws {RangeError} If a figure is not a number, is negative, or `checkMemoryBytes` is not above 0.
 * @example
 * ```ts
 * import os from "node:os"
 * import { getDefaultConcurrency } from "repo-contract"
 *
 * const concurrency = getDefaultConcurrency({
 *   cores: os.availableParallelism(),
 *   memoryBytes: os.totalmem(),
 * })
 * ```
 * @public
 */
export function getDefaultConcurrency(resources: ConcurrencyResources): number {
  const perCheck = resources.checkMemoryBytes ?? DEFAULT_CHECK_MEMORY_BYTES
  requireAtLeastZero("cores", resources.cores)
  requireAtLeastZero("memoryBytes", resources.memoryBytes)
  if (!(perCheck > 0)) {
    throw new RangeError(`checkMemoryBytes must be a number above 0, not ${String(perCheck)}.`)
  }
  const byMemory = Math.floor(resources.memoryBytes / perCheck)
  return Math.max(1, Math.min(Math.floor(resources.cores), byMemory))
}

/** What reports the machine's cores and total memory, as `node:os` does. */
export interface MachineReport {
  availableParallelism(): number
  totalmem(): number
}

/**
 * @param error - What reading total memory threw.
 * @returns Whether the runtime's permission model refused the read: Deno 2 names that error `NotCapable`,
 * Deno 1 `PermissionDenied`.
 */
function getIsPermissionRefusal(error: unknown): boolean {
  return (
    error instanceof Error && (error.name === "NotCapable" || error.name === "PermissionDenied")
  )
}

/**
 * The default `concurrency` for the machine `system` describes. When the runtime refuses to report total memory, as
 * Deno does without `--allow-sys=systemMemoryInfo`, memory is left out and one check runs per core, so no grant is
 * needed. Any other error from `system` is thrown unchanged.
 * @param system - What reports the cores and total memory; `runRepoContract` passes `node:os`.
 * @returns A whole number of at least 1.
 * @internal
 */
export function machineConcurrency(system: MachineReport): number {
  const cores = system.availableParallelism()
  let memoryBytes: number
  try {
    memoryBytes = system.totalmem()
  } catch (error) {
    if (!getIsPermissionRefusal(error)) throw error
    memoryBytes = Number.POSITIVE_INFINITY
  }
  return getDefaultConcurrency({ cores, memoryBytes })
}
