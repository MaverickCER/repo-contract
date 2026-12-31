// `repo-contract github-actions`: the scan behind the createGithubActionsCheck() preset. The preset runs this command
// rather than a `node -e` script, so the library holds no code that reaches a child process or the
// environment. bin/repo-contract.mjs, the only entry that may, injects `cp` (`execFileSync` and
// `spawnSync`). It prints one JSON report on stdout; the preset's policy judges it.

import fs from "node:fs"
import path from "node:path"

export const GITHUB_ACTIONS_SCAN_USAGE = `Usage: repo-contract github-actions <options-json>

Scan .github/workflows for unpinned actions and risky settings, for the createGithubActionsCheck check. The
check runs this command with its options; you do not need to run it yourself.

Options:
  -h, --help     Show this help
  -V, --version  Print the version`

/**
 * Runs the scan.
 * @param {{ args: readonly string[], cp: { execFileSync: Function, spawnSync: Function }, stdout: (text: string) => void }} input
 *   - The arguments after the command name, and the child-process functions, injected.
 */
export function scanGithubActions({ args, cp, stdout }) {
  const options = JSON.parse(args[0])
  const findings = []
  const skipped = []
  const indentOf = (line) => line.length - line.trimStart().length
  const blank = (line) => line.trim() === "" || line.trim().startsWith("#")
  function listFiles() {
    const files = []
    for (const dir of options.dirs) {
      let names = []
      try {
        names = fs.readdirSync(dir)
      } catch {
        names = []
      }
      for (const name of names.sort()) {
        if (/\.ya?ml$/.test(name)) files.push(path.posix.join(dir.split(path.sep).join("/"), name))
      }
    }
    return files
  }
  function add(file, line, kind, message, extra) {
    findings.push({ file, line, column: 1, kind, message, ...extra })
  }
  function pinned(uses) {
    if (uses.startsWith("./")) return true
    if (uses.startsWith("docker://")) return /@sha256:[0-9a-f]{64}$/.test(uses)
    return /@[0-9a-f]{40}$/.test(uses)
  }
  function stepRange(lines, at) {
    let start = at
    if (!/^\s*-\s/.test(lines[at])) {
      while (start > 0 && !/^\s*-\s/.test(lines[start])) start -= 1
    }
    const dash = indentOf(lines[start])
    let end = at + 1
    while (end < lines.length && (blank(lines[end]) || indentOf(lines[end]) > dash)) end += 1
    return [start, end]
  }
  function scanRules(file, lines) {
    const targetsPr = lines.some(
      (line) =>
        // Trimmed first, then one run of spaces, `[` and `-`: no two runs can trade characters.
        /^(?:on:)?[\s[-]*pull_request_target\b/.test(line.trimStart()) ||
        /^\s*pull_request_target:/.test(line) ||
        /^on:.*\bpull_request_target\b/.test(line),
    )
    lines.forEach((line, index) => {
      const used = /^\s*(?:-\s+)?uses:\s*["']?([^"'\s#]+)/.exec(line)
      if (used === null) return
      const uses = used[1]
      if (options.pinned && !pinned(uses)) {
        add(file, index + 1, "unpinned-action", uses + " is not pinned to a full commit SHA.", {
          uses,
        })
      }
      if (options.pullRequestTarget && targetsPr && /^actions\/checkout\b/.test(uses)) {
        const [start, end] = stepRange(lines, index)
        for (let at = start; at < end; at += 1) {
          if (
            /^\s*(?:-\s+)?ref:.*(?:github\.event\.pull_request\.head|github\.head_ref|refs\/pull\/)/.test(
              lines[at],
            )
          ) {
            add(
              file,
              at + 1,
              "pull-request-target-checkout",
              "pull_request_target checks out the pull request head, which runs untrusted code with a write token.",
            )
          }
        }
      }
    })
    if (!options.permissions) return
    const writeAll = lines.findIndex((line) => /^\s*permissions:\s*write-all\b/.test(line))
    if (writeAll !== -1)
      add(
        file,
        writeAll + 1,
        "write-all-permissions",
        "permissions: write-all grants every scope. List only the scopes the job needs.",
      )
    const topLevel = lines.some((line) => line.startsWith("permissions:"))
    if (topLevel) return
    const jobsAt = lines.findIndex((line) => /^jobs:\s*$/.test(line))
    if (jobsAt === -1) return
    let jobsEnd = jobsAt + 1
    while (jobsEnd < lines.length && (blank(lines[jobsEnd]) || indentOf(lines[jobsEnd]) > 0))
      jobsEnd += 1
    const heads = []
    for (let at = jobsAt + 1; at < jobsEnd; at += 1) {
      if (/^ {2}[\w-]+:/.test(lines[at]) && !blank(lines[at])) heads.push(at)
    }
    heads.forEach((head, position) => {
      const end = position + 1 < heads.length ? heads[position + 1] : jobsEnd
      const has = lines.slice(head + 1, end).some((line) => /^ {4}permissions:/.test(line))
      if (!has)
        add(
          file,
          head + 1,
          "missing-permissions",
          "Job " +
            lines[head].trim().replace(/:.*$/, "") +
            " has no permissions and the workflow sets none, so it gets the default token. Add a top-level permissions block.",
        )
    })
  }
  function runTool(name, mode, command, args, accepted, parse) {
    if (mode === "off") return undefined
    const spawned = cp.spawnSync(command[0], [...command.slice(1), ...args], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    })
    if (spawned.error) {
      if (spawned.error.code === "ENOENT" && mode === "auto") {
        skipped.push(name)
        return undefined
      }
      return (
        name +
        " could not be started: " +
        spawned.error.message +
        ". Install it, or set " +
        name +
        ': "off".'
      )
    }
    if (!accepted.includes(spawned.status)) {
      return (
        name +
        " exited with status " +
        String(spawned.status) +
        ": " +
        (spawned.stderr || spawned.stdout || "(no output)")
      )
    }
    let parsed
    try {
      parsed = JSON.parse(spawned.stdout)
    } catch {
      parsed = undefined
    }
    if (!Array.isArray(parsed)) return name + " did not print a JSON array."
    parse(parsed)
    return undefined
  }
  const files = listFiles()
  let error
  for (const file of files) scanRules(file, fs.readFileSync(file, "utf8").split("\n"))
  if (files.length > 0) {
    error = runTool(
      "actionlint",
      options.actionlint,
      options.actionlintCommand,
      ["-format", "{{json .}}", "-no-color", ...files],
      [0, 1],
      (items) => {
        for (const item of items) {
          findings.push({
            message: typeof item.message === "string" ? item.message : "(no message)",
            file:
              typeof item.filepath === "string"
                ? item.filepath.split(path.sep).join("/")
                : "(unknown file)",
            line: Number.isInteger(item.line) ? item.line : 0,
            column: Number.isInteger(item.column) ? item.column : 0,
            kind: typeof item.kind === "string" ? item.kind : "unknown",
          })
        }
      },
    )
  }
  if (error === undefined && files.length > 0) {
    error = runTool(
      "zizmor",
      options.zizmor,
      ["zizmor"],
      ["--format", "json", "--no-progress", ...files],
      [0, 10, 11, 12, 13, 14],
      (items) => {
        for (const item of items) {
          const location = (item.locations || [])[0] || {}
          const given = (((location.symbolic || {}).key || {}).Local || {}).given_path
          const start = ((location.concrete || {}).location || {}).start_point || {}
          findings.push({
            message: typeof item.desc === "string" ? item.desc : "(no description)",
            file: typeof given === "string" ? given : "(unknown file)",
            line: Number.isInteger(start.row) ? start.row + 1 : 0,
            column: Number.isInteger(start.column) ? start.column + 1 : 0,
            kind: "zizmor/" + (typeof item.ident === "string" ? item.ident : "unknown"),
          })
        }
      },
    )
  }
  const report =
    error === undefined
      ? { ok: true, filesScanned: files.length, findings, skipped }
      : { ok: false, error }
  stdout(JSON.stringify(report))
}
