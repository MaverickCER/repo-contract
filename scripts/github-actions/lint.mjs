// Entry point for repo-contract's `github-actions` check (see repo-contract.config.ts).
//
// It runs `actionlint` (rhysd/actionlint) over a repository's workflow files, and the example
// workflows under examples/ci/, through ./actionlint.mjs: internal-package-contract's runner, which
// fetches the official actionlint release and checks it against the release's checksums before every
// run. shellcheck, found on PATH, lints each `run:` step; without it the run fails rather than skip them.
// This script does not reimplement actionlint's specialized workflow analysis. It only shells out
// to actionlint and normalizes its JSON, so the tool's evidence can participate in the contract
// verdict. specs/exceptions.md describes this general pattern
// (specs/exceptions.md).
//
// The script enumerates the workflow files itself and passes them to actionlint explicitly.
// It does not rely on actionlint's directory auto-discovery. `filesScanned` in the evidence
// is an authoritative count. The policy can use it to reject a vacuous "nothing to lint"
// pass.
//
// Report-only: actionlint findings never fail this script's process. The `github-actions`
// check's policy, which reads this same JSON evidence, makes that judgment. Only a
// tool-infrastructure failure is reported as `{ ok: false, error }`. Such a failure is the binary
// not resolving, actionlint crashing, or actionlint producing unparseable output.

import { readdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import spawn from "cross-spawn"
import { getIsMain } from "../is-main.mjs"

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

// Run with `node`: it is a script, not a binary on PATH.
const ACTIONLINT_SCRIPT = fileURLToPath(new URL("./actionlint.mjs", import.meta.url))

// The repository's own workflows, and the example workflows the docs tell a consumer to copy:
// an example that stops parsing would break every project that copied it.
const WORKFLOW_DIRECTORIES = [".github/workflows", "examples/ci"]

/**
 * @param root - repository root to resolve each workflow directory against.
 * @param directory - a POSIX path relative to `root`.
 * @returns Repository-relative POSIX paths of every `*.{yml,yaml}` file in it, sorted for determinism.
 */
function listYamlFiles(root, directory) {
  let entries
  try {
    entries = readdirSync(path.join(root, ...directory.split("/")))
  } catch {
    return []
  }
  return entries
    .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
    .sort()
    .map((name) => path.posix.join(directory, name))
}

/**
 * @param root - repository root.
 * @returns every workflow file under {@link WORKFLOW_DIRECTORIES}, in that order.
 */
function listWorkflowFiles(root) {
  return WORKFLOW_DIRECTORIES.flatMap((directory) => listYamlFiles(root, directory))
}

/**
 * @param stdout - raw stdout from `actionlint -format '{{json .}}'`.
 * @returns the parsed finding array, or `undefined` if it did not parse to an array.
 */
function parseFindings(stdout) {
  let parsed
  try {
    parsed = JSON.parse(stdout)
  } catch {
    return undefined
  }
  return Array.isArray(parsed) ? parsed : undefined
}

/**
 * Runs actionlint over `root`'s workflow files and normalizes its output into the evidence shape
 * checks/github-actions.ts's policy consumes.
 * @param root - repository root containing `.github/workflows/`.
 * @param env - the environment actionlint runs with; its PATH is where the runner looks for shellcheck.
 * @returns `{ ok: true, filesScanned, findings }`, or `{ ok: false, error }` for a tool-infrastructure failure.
 */
export function checkWorkflows(root = DEFAULT_ROOT, env = process.env) {
  const files = listWorkflowFiles(root)

  if (files.length === 0) {
    return { ok: true, filesScanned: 0, findings: [] }
  }

  const result = spawn.sync(
    process.execPath,
    [ACTIONLINT_SCRIPT, "-format", "{{json .}}", "-no-color", ...files],
    { cwd: root, encoding: "utf8", env },
  )

  if (result.error) {
    return {
      ok: false,
      error: `actionlint could not be started: ${result.error.message}.`,
    }
  }

  // Exit 0 (clean) and exit 1 (findings) from actionlint are both a successful analysis.
  // Any other exit code (or a null status) is a tool failure, including the runner's exit 3 when the
  // verified binary or shellcheck cannot be had; its one line says which.
  if (result.status !== 0 && result.status !== 1) {
    return {
      ok: false,
      error: `actionlint exited with status ${String(result.status)}: ${result.stderr || result.stdout || "(no output)"}`,
    }
  }

  const rawFindings = parseFindings(result.stdout ?? "")

  if (rawFindings === undefined) {
    return {
      ok: false,
      error: `actionlint did not produce a JSON array. stderr: ${result.stderr || "(none)"}`,
    }
  }

  const findings = rawFindings.map((finding) => ({
    message: typeof finding?.message === "string" ? finding.message : "(no message)",
    // The path actionlint echoes back is the exact one we passed. Keep it repo-relative and
    // POSIX-slashed.
    file:
      typeof finding?.filepath === "string"
        ? finding.filepath.split(path.sep).join("/")
        : "(unknown file)",
    line: Number.isInteger(finding?.line) ? finding.line : 0,
    column: Number.isInteger(finding?.column) ? finding.column : 0,
    kind: typeof finding?.kind === "string" ? finding.kind : "unknown",
  }))

  return { ok: true, filesScanned: files.length, findings }
}

if (getIsMain(import.meta.url)) {
  const evidence = checkWorkflows()
  process.stdout.write(JSON.stringify(evidence))
  process.exitCode = evidence.ok ? 0 : 1
}
