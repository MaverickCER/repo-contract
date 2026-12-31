import type { ParsedScanArgs } from "./scan-command.mjs"
export const SUPPRESSION_GOVERNANCE_USAGE: string
export function parseSuppressionGovernanceArgs(argv: readonly string[]): ParsedScanArgs
export function runSuppressionGovernance(input: Record<string, unknown>): Promise<number>
