// Runs the "security-network" self-hosting check: `run: ["tsx", "scripts/security-network/scan.ts"]`
// in checks/security-network.ts. It prints ONLY the JSON evidence to stdout, for
// `output: { format: "json" }` to parse.
//
// The scan itself is src/helpers/security-network-scan.ts, the same code `repo-contract
// security-network` runs for a consumer. This file supplies this repository's TypeScript and file
// system, and the folders that ship: `src/` and the hand-written CLI in `bin/`. It never invokes
// ESLint, so a weakened or suppressed ESLint rule still fails here. See
// specs/capabilities.md.

import * as ts from "typescript"
import {
  scanNetworkFiles,
  scanNetworkSource,
  scanSecurityNetwork,
} from "../../src/helpers/security-network-scan.js"
import type {
  NetworkCapabilityFinding,
  NetworkScanEvidence,
} from "../../src/helpers/security-network-scan.js"
import { createScanCapabilities } from "../scan-capabilities.js"
import { getIsMain } from "../is-main.mjs"

/** The folders this repository ships: the library and the CLI beside it. */
const SHIPPED_SOURCES: readonly string[] = ["src", "bin"]

/** This repository's registry, relative to its root. */
const REGISTRY_RELATIVE_PATH = ".repo-contract/exceptions/security-network.json"

/**
 * @param relativePath - the file's repository-relative path.
 * @param text - the file's source text.
 * @returns every finding in the file, found with this repository's TypeScript.
 */
export function scanSourceFile(
  relativePath: string,
  text: string,
): readonly NetworkCapabilityFinding[] {
  return scanNetworkSource(ts, relativePath, text)
}

/**
 * The scan without the registry.
 * @param root - the absolute directory to scan.
 * @returns how many files were read and every raw finding.
 */
export function scanForNetworkCapability(root: string): Promise<{
  readonly filesScanned: number
  readonly findings: readonly NetworkCapabilityFinding[]
}> {
  return scanNetworkFiles({
    ts,
    sources: SHIPPED_SOURCES,
    capabilities: createScanCapabilities(root),
  })
}

/**
 * The full scan: findings, then reconciling and writing the registry.
 * @param root - the absolute directory to scan.
 * @returns the evidence for the policy.
 */
export function runSecurityNetworkScan(root: string): Promise<NetworkScanEvidence> {
  return scanSecurityNetwork({
    ts,
    sources: SHIPPED_SOURCES,
    registryPath: REGISTRY_RELATIVE_PATH,
    capabilities: createScanCapabilities(root),
  })
}

if (getIsMain(import.meta.url)) {
  const evidence = await runSecurityNetworkScan(process.cwd())
  if (evidence.scaffoldedIds.length > 0) {
    process.stderr.write(
      `Scaffolded ${String(evidence.scaffoldedIds.length)} exception stub(s) in ${REGISTRY_RELATIVE_PATH}. ` +
        `Fill in every field and \`git add ${REGISTRY_RELATIVE_PATH}\` before re-running or committing.\n`,
    )
  }
  process.stdout.write(JSON.stringify(evidence))
  process.exitCode = evidence.registryError === undefined ? 0 : 1
}
