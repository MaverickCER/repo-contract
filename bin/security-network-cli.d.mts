import type { ParsedScanArgs } from "./scan-command.mjs"
export const SECURITY_NETWORK_USAGE: string
export function parseSecurityNetworkArgs(argv: readonly string[]): ParsedScanArgs
export function runSecurityNetwork(input: Record<string, unknown>): Promise<number>
