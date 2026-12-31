// Runs the "suppression-governance" self-hosting check: `run: ["tsx",
// "scripts/suppression-governance/check.ts"]` in checks/suppression-governance.ts. It prints ONLY
// the JSON evidence to stdout, for `output: { format: "json" }` to parse. A note about new stubs
// goes to stderr.
//
// The scan itself is src/helpers/suppression-scan.ts, the same code `repo-contract
// suppression-governance` runs for a consumer. This file supplies this repository's TypeScript and
// file system. It judges nothing: the check's policy reads the evidence. Only a scan that could not
// finish sets a non-zero exit code. See specs/exceptions.md.

import * as ts from "typescript"
import { scanSuppressions } from "../../src/helpers/suppression-scan.js"
import type { SuppressionGovernanceEvidence } from "../../src/helpers/suppression-scan.js"
import { createScanCapabilities } from "../scan-capabilities.js"
import { getIsMain } from "../is-main.mjs"

const REGISTRY_RELATIVE_PATH = ".repo-contract/exceptions/disable-comments.json"

/**
 * The check's full logic, run against a directory.
 * @param root - the absolute directory to check.
 * @returns the evidence for `output: { format: "json" }`.
 */
export function runSuppressionGovernanceCheck(
  root: string,
): Promise<SuppressionGovernanceEvidence> {
  return scanSuppressions({
    ts,
    sources: ["."],
    registryPath: REGISTRY_RELATIVE_PATH,
    capabilities: createScanCapabilities(root),
  })
}

if (getIsMain(import.meta.url)) {
  const evidence = await runSuppressionGovernanceCheck(process.cwd())
  if (evidence.ok && evidence.scaffoldedIds.length > 0) {
    process.stderr.write(
      `Scaffolded ${String(evidence.scaffoldedIds.length)} exception stub(s) in ${REGISTRY_RELATIVE_PATH}. ` +
        `Fill in "justification" (and "category"/"verificationMethod") and ` +
        `\`git add ${REGISTRY_RELATIVE_PATH}\` before re-running or committing.\n`,
    )
  }
  process.stdout.write(JSON.stringify(evidence))
  process.exitCode = evidence.ok ? 0 : 1
}
