/** A failure with the exit code smoke-floor ends with: 1 for a failed smoke, 2 for a usage or setup error. */
export class SmokeError extends Error {
  constructor(message: string, code: 1 | 2)
  readonly code: 1 | 2
}
/** The run's inputs from the arguments; throws a code-2 SmokeError on any other shape. */
export function parseArgs(args: readonly string[]): {
  consumer?: string
  fromTgz?: string
  core?: string
  noCore: boolean
}
/** The exact floor a ">=x.y.z" engines.node range names, or undefined for any other form. */
export function parseFloor(range: unknown): string | undefined
/** Every entry a manifest's exports declares, with the ways it loads. */
export function listEntries(
  manifest: { name: string; exports?: unknown; main?: string },
  files: readonly string[],
): { specifier: string; esm: boolean; cjs: boolean; json: boolean }[]
/** The file an exports value resolves to for one loader, ignoring types. */
export function resolveTarget(value: unknown, way: "import" | "require"): string | undefined
/** The subpaths a `*` exports pattern covers among the files. */
export function expand(key: string, pattern: string, files: readonly string[]): string[]
/** Runs the smoke from a checkout and returns the success line; throws a SmokeError. */
export function runSmoke(input: { args: readonly string[]; checkout: string; node: string }): string
