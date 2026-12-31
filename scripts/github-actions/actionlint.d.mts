/** internal-package-contract's verified actionlint runner (see actionlint.mjs). */
export const IPC_ACTIONLINT_RUNNER: string

/** Where the verified binary is cached, unless `IPC_ACTIONLINT_CACHE` names another folder. */
export const ACTIONLINT_CACHE: string

/** The runner's environment: the given one, with the cache folder set and no `ACTIONLINT_BIN` (see actionlint.mjs). */
export function createRunnerEnv(
  env: Record<string, string | undefined>,
): Record<string, string | undefined>
