// The thin script `npm run contract` invokes. It imports the built package's
// public API (not a special internal shortcut) and runs it against this
// repository's repo-contract.config.ts. This is repo-contract validating
// itself with itself, not a fixture standing in for it.
//
// Prints a human-readable summary, readable without color per
// SECURITY.md/README's accessibility notes. Sets process.exitCode and never
// calls process.exit(). See src/run-repo-contract.ts's doc
// comment for why the library itself never does either.
//
// Run via `npm run contract`, which invokes this through `tsx`. Plain
// `node` has no built-in loader for repo-contract.config.ts's TypeScript on
// this package's Node >=22.0.0 floor. The tsx tool is already a
// devDependency (also used by test/unit/execution/run-checks.test.ts's
// SIGINT fixture).

import { mkdir, readFile, writeFile } from "node:fs/promises"
import { CI_JOB_CHECKS, listChecksLeftToCiJobs } from "./ci-job-checks.mjs"
import { createScopedEnv } from "./contract-env.mjs"
import { writeContractSummary } from "./contract-summary.mjs"
import {
  appendLine,
  formatCompactEntry,
  readHistoryMaxBytes,
  trimHistory,
  updateHistory,
} from "./contract-history.mjs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { execFileSync } from "node:child_process"
import { parseFailFastArgs, resolveFailFast } from "../dist/affected.js"
import { renderMarkdownSummary, renderSarif, runRepoContract } from "../dist/index.js"
import { buildEvidenceManifest, createRunRecord, serializeRunRecord } from "../dist/metrics.js"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const historyPath = path.join(root, "history.json")
// history.json is a local scratch log of recent runs, bounded by run count and size (contract-history.mjs).
// REPO_CONTRACT_HISTORY_MAX_BYTES sets its byte budget; the default is DEFAULT_HISTORY_MAX_BYTES (50 MiB).
const historyMaxBytes = readHistoryMaxBytes(process.env)
// Uses pathToFileURL, not a bare path. On Windows `import()` treats an absolute
// path like `D:\...` as a URL with scheme `d:` and rejects it
// (ERR_UNSUPPORTED_ESM_URL_SCHEME). It requires a file:// URL.
const { default: config } = await import(
  pathToFileURL(path.join(root, "repo-contract.config.ts")).href
)

// The docs link to the benchmark page, which is generated and never committed. Build it first, the
// way every package that runs internal-package-contract's contract does.
const { prepare } = await import(
  pathToFileURL(
    path.join(
      root,
      "node_modules",
      "@maverickcer",
      "internal-package-contract",
      "scripts",
      "contract-prepare.mjs",
    ),
  ).href
)
prepare({ cwd: root, out: process.stdout })

// `--fail-fast` (or REPO_CONTRACT_FAIL_FAST=1) skips the slow checks once a cheap one has failed. Off
// by default, so a run reports every problem, and never on for a release (see resolveFailFast).
const { failFast: failFastFlag, rest: checks } = parseFailFastArgs(process.argv.slice(2))
const failFast = resolveFailFast({ flag: failFastFlag, env: process.env })
// The checks that dominate a run's time; the rest are cheap. Fail-fast skips only these.
const EXPENSIVE = new Set([
  "test-unit",
  "test-integration",
  "test-property",
  "coverage",
  "crap",
  "mutation",
])
// Every check runs with an explicit, minimal environment (scripts/contract-env.mjs), never the
// whole of this process's. The release job inherits secrets, and a check never needs them.
const env = createScopedEnv(process.env)
// In GitHub Actions, checks whose command a CI job of its own runs are left to that job (ci-job-checks.mjs).
// The run says which, so the skip stays visible, and it no longer counts as a run of every check.
const leftToCi = new Set(listChecksLeftToCiJobs({ env: process.env, requested: checks }))
for (const id of leftToCi) {
  process.stdout.write(`[CI] ${id} runs in CI's ${CI_JOB_CHECKS[id]} job, not in this run.\n`)
}
const complete = checks.length === 0 && leftToCi.size === 0
const runConfig = {
  ...config,
  checks: Object.fromEntries(
    Object.entries(config.checks)
      .filter(([id]) => !leftToCi.has(id))
      .map(([id, check]) => [
        id,
        {
          ...check,
          inheritEnv: false,
          env: { ...env, ...check.env },
          ...(EXPENSIVE.has(id) ? { expensive: true } : {}),
        },
      ]),
  ),
}

const startedAt = new Date()
const { evidence, verdict } = await runRepoContract(runConfig, {
  ...(checks.length > 0 ? { checks } : {}),
  ...(failFast ? { failFast: true } : {}),
})
await recordRun(evidence, verdict, startedAt, complete)
await writeManifest(evidence, verdict, complete && verdict.passed)

await appendHistory(evidence, verdict)

// REPO_CONTRACT_SARIF names a file for the verdict as SARIF, which CI uploads to code scanning. A failure to
// write is reported, never fatal, so the printed verdict below still decides the run.
const sarifPath = process.env.REPO_CONTRACT_SARIF
if (sarifPath) {
  try {
    await mkdir(path.dirname(path.resolve(root, sarifPath)), { recursive: true })
    await writeFile(
      path.resolve(root, sarifPath),
      renderSarif(verdict, { location: "repo-contract.config.ts" }),
      "utf8",
    )
  } catch (error) {
    process.stderr.write(`Could not write the SARIF report to ${sarifPath}: ${String(error)}\n`)
  }
}

await writeContractSummary({
  evidence,
  verdict,
  root,
  stepSummary: process.env.GITHUB_STEP_SUMMARY,
  render: renderMarkdownSummary,
  onProblem: (message) => process.stderr.write(message),
})

process.stdout.write("\n\nrepo-contract self-assurance results:\n\n\n")
for (const [id, checkVerdict] of Object.entries(verdict.checks)) {
  const checkEvidence = evidence.checks[id]
  printCheck(id, checkVerdict, checkEvidence)
}

process.stdout.write(
  `\n${verdict.passed ? "PASS" : "FAIL"}: ${String(Object.keys(verdict.checks).length)} check(s), ` +
    `${String(Object.values(verdict.checks).filter((c) => c.outcome !== "fail").length)} passed.\n`,
)

process.exitCode = verdict.passed ? 0 : 1

function printCheck(id, checkVerdict, checkEvidence) {
  const status = checkVerdict.skipped === true ? "SKIP" : checkVerdict.outcome.toUpperCase()
  const { fix } = checkVerdict
  const next =
    checkVerdict.outcome === "pass" || fix === undefined
      ? ""
      : `${fix.command === undefined ? "" : `Fix: ${fix.command}\n`}${fix.docs === undefined ? "" : `Docs: ${fix.docs}\n`}`
  process.stdout.write(
    `[${status}] ${id} (${String(checkEvidence.durationMs)}ms)\n${checkVerdict.rationale}\n${next}\n`,
  )
}

// Appends one line to the local run log that `repo-contract metrics` summarizes. Only a run of every
// check is recorded: a subset is not comparable with the rest. A failure to write is reported, never fatal.
async function recordRun(evidence, verdict, startedAt, complete) {
  if (!complete) return
  try {
    const record = createRunRecord({
      startedAt: startedAt.toISOString(),
      durationMs: Date.now() - startedAt.getTime(),
      scope: "full",
      checks: Object.entries(verdict.checks).map(([id, checkVerdict]) => ({
        id,
        durationMs: evidence.checks[id].durationMs,
        verdict: checkVerdict.outcome,
        ...(checkVerdict.outcome === "pass"
          ? {}
          : {
              nextStep:
                checkVerdict.fix?.command !== undefined || checkVerdict.fix?.docs !== undefined,
            }),
      })),
    })
    const directory = path.join(root, ".repo-contract", "metrics")
    await mkdir(directory, { recursive: true })
    await appendLine({ file: path.join(directory, "runs.jsonl"), line: serializeRunRecord(record) })
  } catch (error) {
    console.warn(
      `[run-contract] could not record this run: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

// Writes the evidence manifest this repository's README describes. It is a digest-sealed
// statement that a full, cache-free run of every check passed. It records each check's verdict,
// the hash of its evidence, the tool versions, and the commit it looked at.
// Only a passing run of every check gets one, and only when the commit can be read. A subset or a
// failure proves nothing about the release. The file lives under reports/, which is not
// committed. The release workflow is where it would be attested.
async function writeManifest(evidence, verdict, complete) {
  if (!complete) return
  // The manifest names a commit, so it is written only when the tree IS that commit. A dirty
  // working tree would make it say that HEAD passed when HEAD plus local edits did.
  if (execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim() !== "")
    return
  try {
    const packageJson = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"))
    const commit = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: root,
      encoding: "utf8",
    }).trim()
    const manifest = buildEvidenceManifest({
      package: { name: packageJson.name, version: packageJson.version },
      createdAt: new Date().toISOString(),
      scope: "full",
      cache: "bypassed",
      inputHash: commit,
      tools: { node: process.versions.node, "repo-contract": packageJson.version },
      subject: { commit },
      checks: Object.entries(verdict.checks).map(([id, checkVerdict]) => ({
        id,
        verdict: checkVerdict.outcome,
        evidence: evidence.checks[id],
      })),
    })
    const directory = path.join(root, "reports")
    await mkdir(directory, { recursive: true })
    await writeFile(
      path.join(directory, "evidence-manifest.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
      "utf8",
    )
  } catch (error) {
    console.warn(
      `[run-contract] could not write the evidence manifest: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

async function appendHistory(evidence, verdict, shouldSave = true) {
  if (!shouldSave) return
  try {
    await updateHistory({
      file: historyPath,
      update: (history) =>
        trimHistory(
          [...history, formatCompactEntry({ evidence, verdict })],
          undefined,
          historyMaxBytes,
        ),
    })
  } catch (error) {
    // history.json is a scratch log: a run that cannot record itself still prints its summary and exit code.
    console.warn(
      `[run-contract] could not record this run in ${path.relative(root, historyPath)}: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}
