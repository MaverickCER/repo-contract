// `repo-contract adr-governance`: the scan behind the createAdrGovernanceCheck() preset. The preset runs this command
// rather than a `node -e` script, so the library holds no code that reaches a child process or the
// environment. bin/repo-contract.mjs, the only entry that may, injects `cp` (`execFileSync` and
// `spawnSync`) and the environment. It prints one JSON report on stdout; the preset's policy judges it.

import fs from "node:fs"

export const ADR_GOVERNANCE_SCAN_USAGE = `Usage: repo-contract adr-governance <base> <governed-json> <adr-dir>

Read the diff and commit messages since <base> and report ADR numbering and governed changes, for
the createAdrGovernanceCheck check. The check runs this command with its options; you do not need to run it
yourself.

Options:
  -h, --help     Show this help
  -V, --version  Print the version`

/**
 * Runs the scan.
 * @param {{ args: readonly string[], cp: { execFileSync: Function, spawnSync: Function }, processEnv: Record<string, string | undefined>, stdout: (text: string) => void }} input
 *   - The arguments after the command name, the child-process functions and the environment, injected.
 */
export function scanAdrGovernance({ args, cp, processEnv, stdout }) {
  const [base, governedJson, adrDir] = args
  const governed = JSON.parse(governedJson)
  const env = { ...processEnv }
  for (const name of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  ])
    delete env[name]
  function git(args) {
    const spawned = cp.spawnSync("git", args, {
      encoding: "utf8",
      env,
      maxBuffer: 512 * 1024 * 1024,
    })
    if (spawned.error) throw spawned.error
    return spawned.status === 0 ? spawned.stdout : undefined
  }
  const isGoverned = (file) => governed.some((prefix) => file.startsWith(prefix))
  const diff =
    git(["-c", "core.quotePath=false", "diff", "--name-status", "-M", base + "...HEAD"]) || ""
  const changed = []
  for (const line of diff.split("\n")) {
    const [status, first, second] = line.split("\t")
    if (!status || !first) continue
    if (status.startsWith("R")) {
      if (second) changed.push({ file: second, from: first })
    } else changed.push({ file: first })
  }
  const governedFilesTouched = changed
    .filter(
      (entry) => isGoverned(entry.file) || (entry.from !== undefined && isGoverned(entry.from)),
    )
    .map((entry) => (isGoverned(entry.file) ? entry.file : entry.from))
    .sort()
  const adrFilesTouched = changed
    .filter((entry) => entry.file.startsWith(adrDir + "/"))
    .map((entry) => entry.file)
  let report = {
    baseRef: base,
    governedFilesTouched,
    adrFilesTouched,
    commitsScanned: 0,
    referencedAdrNumbers: [],
    resolvedAdrNumbers: [],
    satisfied: true,
  }
  if (governedFilesTouched.length > 0 && adrFilesTouched.length === 0) {
    const log = git(["log", "--format=%B%x00", base + "..HEAD"]) || ""
    const messages = log
      .split("\0")
      .map((message) => message.trim())
      .filter((message) => message.length > 0)
    const referenced = [
      ...new Set(
        [...messages.join("\n\n").matchAll(/\bADR[- ]?(\d{4})\b/gi)].map((match) => match[1]),
      ),
    ]
    let entries = []
    try {
      entries = fs.readdirSync(adrDir)
    } catch {
      entries = []
    }
    const resolved = referenced.filter((number) =>
      entries.some((entry) => entry.startsWith(number + "-")),
    )
    report = {
      ...report,
      commitsScanned: messages.length,
      referencedAdrNumbers: referenced,
      resolvedAdrNumbers: resolved,
      satisfied: resolved.length > 0,
    }
  }
  stdout(JSON.stringify(report))
}
