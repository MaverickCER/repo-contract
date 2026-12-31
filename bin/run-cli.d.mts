export const RUN_USAGE: string
export type ParsedRunArgs =
  | { kind: "help" }
  | { kind: "version" }
  | { kind: "error"; message: string }
  | { kind: "run"; options: { tier?: string; cwd?: string; forward: string[] } }
export function parseRunArgs(argv: readonly string[]): ParsedRunArgs
export function printRun(run: unknown, io: Record<string, unknown>): boolean
export function runRun(input: Record<string, unknown>): Promise<number>
