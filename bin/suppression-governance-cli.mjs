// `repo-contract suppression-governance`: list every suppression comment in the project's source:
// eslint-disable, @ts-ignore and its kin, v8 ignore and Stryker disable. It reads files with the
// project's own TypeScript scanner, reconciles the exception registry with what it finds, and
// prints the evidence as JSON for the `createSuppressionGovernanceCheck()` preset to judge. It judges nothing.
// The shared grammar and runner are in scan-command.mjs.

import { parseScanArgs, runScanCommand } from "./scan-command.mjs"

export const SUPPRESSION_GOVERNANCE_USAGE = `Usage: repo-contract suppression-governance [options]

List every suppression comment in your source: eslint-disable, @ts-ignore, @ts-expect-error,
@ts-nocheck, prettier-ignore, v8, c8 and istanbul ignore, and Stryker disable. The scan uses the
TypeScript compiler installed in your project, never ESLint. It adds a blank record to the
exception registry for each new comment and writes the registry back. It prints the evidence as
JSON; the createSuppressionGovernanceCheck preset judges it.

Options:
  --source <dir>   Scan <dir>, relative to the project; repeat it for more folders (default .)
  --registry <file>
                   The exception registry (default .repo-contract/exceptions/disable-comments.json)
  -C, --cwd <dir>  Run as if started in <dir>
  --json           Accepted for consistency; the evidence is always JSON
  --dry-run        Scan and print the evidence, but write no registry stubs
  -h, --help       Show this help
  -V, --version    Print the version

Exit status: 0 when the scan finished, 1 if it could not run or the registry could not be used, 2
for a usage error.`

const DEFAULTS = { sources: ["."], registry: ".repo-contract/exceptions/disable-comments.json" }

/**
 * Parses the arguments after `suppression-governance`.
 * @param {readonly string[]} argv - The arguments.
 * @returns {object} `help`, `version`, a usage `error`, or the options to run with.
 */
export function parseSuppressionGovernanceArgs(argv) {
  return parseScanArgs(argv, DEFAULTS)
}

/**
 * Runs `repo-contract suppression-governance`.
 * @param {object} input - Everything the command touches, injected; see `runScanCommand`.
 * @param {object} input.engine - The helpers: `scanSuppressions`.
 * @returns {Promise<number>} The exit status.
 */
export function runSuppressionGovernance(input) {
  return runScanCommand(input, {
    name: "suppression-governance",
    usage: SUPPRESSION_GOVERNANCE_USAGE,
    defaults: DEFAULTS,
    scan: (scanInput) => input.engine.scanSuppressions(scanInput),
    failed: (evidence) => !evidence.ok,
    notice: (evidence) =>
      evidence.ok && evidence.scaffoldedIds.length > 0
        ? `Scaffolded ${evidence.scaffoldedIds.length} exception stub(s) in ${evidence.registryPath}. Fill in "justification", "category" and "verificationMethod", and add the file to git before you run it again or commit.`
        : undefined,
  })
}
