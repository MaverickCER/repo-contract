import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { reconcileExceptions } from "../../../src/helpers/index.js"
import {
  runSecurityNetworkScan,
  scanForNetworkCapability,
} from "../../../scripts/security-network/scan.js"
import {
  createNetworkStub,
  deriveNetworkExceptionId,
} from "../../../scripts/security-network/registry.js"
import type {
  NetworkCapabilityFinding,
  NetworkExceptionRecord,
} from "../../../scripts/security-network/evidence-types.js"

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url))

/** The only reason text the owner's ruling of 2026-12-29 allows on a security-network record. */
const OWNER_ACCEPTED = "owner accepted 2026-12-29"

/**
 * @param records - security-network exception records.
 * @returns one line per reason field that holds anything but {@link OWNER_ACCEPTED}.
 */
function notOwnerAccepted(
  records: readonly Pick<
    NetworkExceptionRecord,
    "id" | "justification" | "alternatives" | "remediation"
  >[],
): string[] {
  return records.flatMap((record) =>
    (["justification", "alternatives", "remediation"] as const)
      .filter((field) => record[field] !== OWNER_ACCEPTED)
      .map((field) => `${record.id} ${field}: ${JSON.stringify(record[field])}`),
  )
}

describe("security-network scan: full real path", () => {
  it("this repository's own src/ is network-free, bin/ has only the recorded findings, and the registry reconciles clean (read-only composition, no write)", async () => {
    const { filesScanned, findings } = await scanForNetworkCapability(REPO_ROOT)
    expect(filesScanned).toBeGreaterThan(0)
    // src/ is network-free. The scan also covers the shipped bin/, where each finding loads a
    // module the project itself owns: its TypeScript for `affected`, its tsx for `explain`, and
    // its Stryker config, instrumenter and Stryker itself for `mutation run`. The registry records each one.
    const recorded = [
      "security-network:dynamic-import-non-literal-specifier:bin/explain-cli.mjs:79:30",
      "security-network:dynamic-import-non-literal-specifier:bin/mutation-adopt.mjs:80:34",
      "security-network:dynamic-import-non-literal-specifier:bin/mutation-plan.mjs:52:15",
      "security-network:restricted-named-import:bin/mutation-adopt.mjs:6:10",
      "security-network:restricted-named-import:bin/mutation-cli.mjs:29:10",
      "security-network:restricted-named-import:bin/repo-contract.mjs:24:10",
      "security-network:restricted-named-import:bin/scans/editorconfig.mjs:9:10",
    ]
    const found = findings.map((finding) => finding.id).sort()
    const differences: string[] = []
    for (const id of found)
      if (!recorded.includes(id)) differences.push(`found, not recorded: ${id}`)
    for (const id of recorded)
      if (!found.includes(id)) differences.push(`recorded, not found: ${id}`)
    expect(differences, differences.join("\n")).toEqual([])
    expect(found).toEqual(recorded)

    const registry = JSON.parse(
      await readFile(
        path.join(REPO_ROOT, ".repo-contract/exceptions/security-network.json"),
        "utf8",
      ),
    ) as { exceptions: NetworkExceptionRecord[] }
    const reconciled = reconcileExceptions<NetworkCapabilityFinding, NetworkExceptionRecord>({
      existing: registry.exceptions,
      findings: [...findings],
      deriveId: (finding) => finding.id,
      createStub: createNetworkStub,
    })
    expect(reconciled.ok).toBe(true)
    if (reconciled.ok) {
      expect(reconciled.reconciliation.staleRecords).toEqual([])
      expect(reconciled.reconciliation.newStubIds).toEqual([])
    }
    // Scans every file under src/ and bin/. Measured 2026-12-29 under load: over 20 s (timed out at load ~35), 17.0 s
    // (load 35) and 14.3 s (load 212). The limit leaves room for a loaded batch.
  }, 60_000)

  it("carries the owner's acceptance, and no other reason text, on every record", async () => {
    const { exceptions } = JSON.parse(
      await readFile(
        path.join(REPO_ROOT, ".repo-contract/exceptions/security-network.json"),
        "utf8",
      ),
    ) as { exceptions: NetworkExceptionRecord[] }
    const wrong = notOwnerAccepted(exceptions)
    expect(exceptions).toHaveLength(7)
    expect(wrong, wrong.join("\n")).toEqual([])
  })

  it("names each field of a planted record that carries other reason text", () => {
    const planted = {
      id: "security-network:restricted-named-import:bin/planted.mjs:1:1",
      justification: "owner accepted 2026-12-29",
      alternatives: "None found.",
      remediation: "",
    }
    expect(notOwnerAccepted([planted])).toEqual([
      `${planted.id} alternatives: "None found."`,
      `${planted.id} remediation: ""`,
    ])
  })

  let scratch: string
  beforeEach(async () => {
    scratch = await mkdtemp(path.join(os.tmpdir(), "repo-contract-security-network-integration-"))
  })
  afterEach(async () => {
    await rm(scratch, { recursive: true, force: true })
  })

  it("creates the exceptions directory and scaffolds a stub for a fresh finding", async () => {
    await mkdir(path.join(scratch, "src"), { recursive: true })
    await writeFile(
      path.join(scratch, "src", "bad.ts"),
      'import { request } from "node:https"\nexport const x = request\n',
      "utf8",
    )

    const evidence = await runSecurityNetworkScan(scratch)

    expect(evidence.registryError).toBeUndefined()
    expect(evidence.findings.length).toBeGreaterThan(0)
    expect(evidence.scaffoldedIds.length).toBe(evidence.findings.length)
    for (const finding of evidence.findings) {
      expect(evidence.activeExceptions[finding.id]?.justification).toBe("")
      expect(deriveNetworkExceptionId(finding)).toBe(finding.id)
    }
  })
})
