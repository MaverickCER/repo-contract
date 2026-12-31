export type ParsedScanArgs =
  | { kind: "help" }
  | { kind: "version" }
  | { kind: "error"; message: string }
  | { kind: "run"; options: { sources: string[]; registry: string; cwd?: string; dryRun?: true } }
export function parseScanArgs(
  argv: readonly string[],
  defaults: { sources: readonly string[]; registry: string },
): ParsedScanArgs
export function runScanCommand(
  input: Record<string, unknown>,
  spec: Record<string, unknown>,
): Promise<number>
