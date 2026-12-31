// `repo-contract codeowners`: the scan behind the codeowners preset. The preset runs this command
// rather than a `node -e` script, so the library holds no code that reaches a child process or the
// environment. bin/repo-contract.mjs, the only entry that may, injects `cp` (`execFileSync` and
// `spawnSync`). It prints one JSON report on stdout; the preset's policy judges it.

import fs from "node:fs"
import { pathGlobMatches } from "./glob.mjs"
import { getHasPath } from "../fs-present.mjs"

export const CODEOWNERS_SCAN_USAGE = `Usage: repo-contract codeowners <options-json>

Check CODEOWNERS: its syntax, and with requireCoverage that every tracked file has an owner, for
the codeowners check. The check runs this command with its options; you do not need to run it
yourself.

Options:
  -h, --help     Show this help
  -V, --version  Print the version`

/**
 * Runs the scan.
 * @param {{ args: readonly string[], cp: { execFileSync: Function, spawnSync: Function }, stdout: (text: string) => void }} input
 *   - The arguments after the command name, and the child-process functions, injected.
 */
export function scanCodeowners({ args, cp, stdout }) {
  const { execFileSync } = cp
  const options = JSON.parse(args[0])
  const LOCATIONS = [".github/CODEOWNERS", "CODEOWNERS", "docs/CODEOWNERS"]
  const USER = /^@[A-Za-z0-9][A-Za-z0-9-]*$/
  const TEAM = /^@[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/
  // Labels split at each dot, so no two runs can trade characters: linear on any input.
  const EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/
  const findings = []
  function tokens(line) {
    const out = []
    let current = ""
    let started = false
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i]
      if (ch === "\\" && i + 1 < line.length) {
        current += line[i] + line[i + 1]
        i += 1
        started = true
      } else if (ch === "#") {
        break
      } else if (ch === " " || ch === "\t") {
        if (started) out.push(current)
        current = ""
        started = false
      } else {
        current += ch
        started = true
      }
    }
    if (started) out.push(current)
    return out
  }
  // A CODEOWNERS pattern as globs: one with a `/` before its end is anchored at the root, one without matches at any
  // depth, and a trailing `/` matches only what is beneath that directory. A name also owns what is beneath it, as
  // in gitignore, except a last segment of `*`: GitHub's docs say `docs/*` owns `docs/getting-started.md` but not
  // `docs/build-app/troubleshooting.md`.
  function toMatcher(pattern) {
    // An escaped space (`\ `) stays as written: the glob reads `\x` as the literal x.
    let p = pattern
    const directory = p.endsWith("/")
    if (directory) p = p.slice(0, -1)
    const anchored = p.includes("/")
    if (p.startsWith("/")) p = p.slice(1)
    const base = anchored ? p : `**/${p}`
    const globs = directory ? [`${base}/**`] : base.endsWith("/*") ? [base] : [base, `${base}/**`]
    return (file) => globs.some((glob) => pathGlobMatches(file, glob))
  }
  const file = LOCATIONS.find((location) => getHasPath(location))
  const rules = []
  let summary = ""
  if (file === undefined) {
    findings.push("No CODEOWNERS file in .github/, the repository root or docs/.")
  } else {
    fs.readFileSync(file, "utf8")
      .split(/\r?\n/)
      .forEach((line, index) => {
        const at = file + ":" + (index + 1)
        const parts = tokens(line)
        if (parts.length === 0) return
        const [pattern, ...owners] = parts
        let valid = true
        if (pattern.startsWith("!")) {
          findings.push(
            at + " pattern " + pattern + " starts with !, which CODEOWNERS does not support.",
          )
          valid = false
        } else if (/[[\]]/.test(pattern)) {
          findings.push(
            at +
              " pattern " +
              pattern +
              " uses [ ] character ranges, which CODEOWNERS does not support.",
          )
          valid = false
        } else if (pattern.startsWith("\\#")) {
          findings.push(
            at + " pattern " + pattern + " escapes #, which CODEOWNERS does not support.",
          )
          valid = false
        }
        for (const owner of owners) {
          if (!USER.test(owner) && !TEAM.test(owner) && !EMAIL.test(owner)) {
            findings.push(at + " owner " + owner + " is not @user, @org/team or an email address.")
            valid = false
          }
        }
        if (valid) rules.push({ matches: toMatcher(pattern), owned: owners.length > 0 })
      })
    summary = file + " has " + rules.length + " rule(s) with valid syntax and owners"
    if (options.requireCoverage) {
      let tracked = []
      try {
        tracked = execFileSync("git", ["ls-files", "-z"], {
          encoding: "utf8",
          maxBuffer: 1 << 28,
          stdio: ["ignore", "pipe", "pipe"],
        })
          .split("\0")
          .filter(Boolean)
      } catch (error) {
        findings.push(
          "git ls-files failed, so coverage cannot be checked: " +
            String(error.message).split("\n")[0],
        )
      }
      for (const path of tracked) {
        const last = rules.filter((rule) => rule.matches(path)).pop()
        if (last === undefined || !last.owned)
          findings.push(path + " has no owner in " + file + ".")
      }
      summary += ", and all " + tracked.length + " tracked file(s) have an owner"
    }
    summary += "."
  }
  stdout(JSON.stringify({ findings, summary }))
}
