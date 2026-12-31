export const MUTATION_USAGE: string
export const CAUGHT_ALONE: string
export interface MutationRunOptions {
  json: boolean
  shard?: string
  shardTimings?: string
  mutate?: string[]
  report?: string
  config?: string
  cache: "read-write" | "read-only" | "off"
  confirmTimeouts: number
  patchVitestRunner: boolean
  cwd?: string
}
export type ParsedMutationArgs =
  | { kind: "help" }
  | { kind: "version" }
  | { kind: "error"; message: string }
  | { kind: "plan"; options: { json: boolean; config?: string; cwd?: string } }
  | { kind: "run"; options: MutationRunOptions }
export function parseMutationArgs(argv: readonly string[]): ParsedMutationArgs
export function getFileTimingsMs(report: unknown): Record<string, number> | undefined
export function getShardWeightsMs(
  sizes: readonly { path: string; bytes: number }[],
  timingsMs: Readonly<Record<string, number>>,
): Record<string, number>
export function runMutation(input: Record<string, unknown>): Promise<number>
export function resolveStrykerBin(
  cwd: string,
): { ok: true; file: string } | { ok: false; error: string }
export type StrykerChild = Pick<import("node:events").EventEmitter, "on"> & {
  readonly stdout?: Pick<import("node:events").EventEmitter, "on"> | null
  readonly stderr?: Pick<import("node:events").EventEmitter, "on"> | null
}
export function startStryker(
  args: readonly string[],
  options: { cwd: string; quiet: boolean; env?: Record<string, string> },
  host: {
    readonly spawn: (
      command: string,
      args: readonly string[],
      options: Record<string, unknown>,
    ) => StrykerChild
    readonly env: Readonly<Record<string, string | undefined>>
  },
  forward?: (text: string) => void,
): Promise<{ exitCode: number | null; output?: string; error?: string }>
