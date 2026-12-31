// `repo-contract security-network`: report network capability in shipped source. It reads the
// source folders with the project's own TypeScript, reconciles the exception registry with what it
// finds, and prints the evidence as JSON for the `createSecurityNetworkCheck()` preset to judge. It judges nothing.
// The shared grammar and runner are in scan-command.mjs.

import { parseScanArgs, runScanCommand } from "./scan-command.mjs"

export const SECURITY_NETWORK_USAGE = `Usage: repo-contract security-network [options]

Report network capability in shipped source: imports of network modules, the fetch family of
globals, createRequire, and module specifiers a scan cannot read. The scan uses the TypeScript
compiler installed in your project and runs nothing it finds. It adds a blank record to the
exception registry for each new finding and writes the registry back. It prints the evidence as
JSON; the createSecurityNetworkCheck preset judges it.

Options:
  --source <dir>   Scan <dir>, relative to the project; repeat it for more folders (default src)
  --registry <file>
                   The exception registry (default .repo-contract/exceptions/security-network.json)
  -C, --cwd <dir>  Run as if started in <dir>
  --json           Accepted for consistency; the evidence is always JSON
  --dry-run        Scan and print the evidence, but write no registry stubs
  -h, --help       Show this help
  -V, --version    Print the version

Exit status: 0 when the scan finished, 1 if it could not run or the registry could not be used, 2
for a usage error.`

const DEFAULTS = { sources: ["src"], registry: ".repo-contract/exceptions/security-network.json" }

/**
 * Parses the arguments after `security-network`.
 * @param {readonly string[]} argv - The arguments.
 * @returns {object} `help`, `version`, a usage `error`, or the options to run with.
 */
export function parseSecurityNetworkArgs(argv) {
  return parseScanArgs(argv, DEFAULTS)
}

/**
 * Runs `repo-contract security-network`.
 * @param {object} input - Everything the command touches, injected; see `runScanCommand`.
 * @param {object} input.engine - The helpers: `scanSecurityNetwork`.
 * @returns {Promise<number>} The exit status.
 */
export function runSecurityNetwork(input) {
  return runScanCommand(input, {
    name: "security-network",
    usage: SECURITY_NETWORK_USAGE,
    defaults: DEFAULTS,
    scan: (scanInput) => input.engine.scanSecurityNetwork(scanInput),
    failed: (evidence) => evidence.registryError !== undefined,
    notice: (evidence) =>
      evidence.scaffoldedIds.length === 0
        ? undefined
        : `Scaffolded ${evidence.scaffoldedIds.length} exception stub(s) in ${evidence.registryPath}. Fill in every field and add the file to git before you run it again or commit.`,
  })
}
