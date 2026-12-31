import type { CheckDefinitionConfig } from "../types.js"
import { exitCodeFailRationale } from "./shared/exit-code-fail-rationale.js"
import { checkDependencyInstalled, missingDependencyResult } from "./shared/missing-dependency.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { guideFix, withFixOnFail } from "./shared/with-fix-on-fail.js"
import { parseOwnJson } from "../parsing/own-fields.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { READ_IF_PRESENT_SOURCE, checkUnreadableFile } from "./shared/unreadable-file.js"

interface LicenseeEntry {
  readonly name: string
  readonly version: string
  /** The dependency's package.json `license`, passed through as written: text, a legacy list, or anything else. */
  readonly license?: unknown
}

/**
 * @param value - one parsed ndjson line, untrusted.
 * @returns whether it names a package and its version.
 */
function getIsLicenseeEntry(value: unknown): value is LicenseeEntry {
  return getIsObject(value) && typeof value.name === "string" && typeof value.version === "string"
}

/**
 * Shows a dependency's license the way licensee's own text output does.
 * @param license - the package.json `license` licensee passed through.
 * @returns the text, a legacy list as JSON, or a note for anything else.
 */
function showLicense(license: unknown): string {
  if (license === undefined) return "unknown license"
  if (typeof license === "string") return license
  if (Array.isArray(license)) return JSON.stringify(license)
  return "invalid license metadata"
}

/** The launcher's first stderr line when it found `.licensee.json` and left the policy to it. */
const CONFIG_FILE_MARKER = "repo-contract license preset: using .licensee.json"
/** The launcher's first stderr line when there is no `.licensee.json`, so it passed `--osi`. */
const OSI_MARKER = "repo-contract license preset: no .licensee.json, using --osi"
/** The launcher's only stderr line when `licensee` cannot be resolved from the working directory. */
const MISSING_MARKER = "repo-contract license preset: licensee is not installed"
/** The launcher's exit code alongside `MISSING_MARKER`: the shell's "command not found". */
const MISSING_EXIT_CODE = 127

// licensee reads `.licensee.json` only when no policy flag (`--osi`,
// `--spdx`, `--blueoak`, `--packages`) is on its command line: any one of
// them replaces the file entirely. A fixed `run` can't pass `--osi` "only
// when there is no file", so the preset runs this launcher instead. It looks
// for `.licensee.json` in the check's working directory at spawn time
// (the same directory licensee itself reads it from). It adds `--osi` only
// when there is none, then runs the consumer's installed licensee CLI
// in-process with those arguments. The repository's file is the policy
// when it exists; OSI approval is the default when it doesn't.
//
// `--production` scopes evaluation to the dependency graph shipped
// to consumers. A devDependency never ends up in a consumer's install, so
// its license carries no obligation onto this package's license. Same
// runtime-only rationale the createSecurityDepsCheck() preset already applies to `npm
// audit --omit=dev`. `--errors-only` keeps the ndjson evidence limited to
// the packages that drive the verdict. That matches the report-issues-only shape of the
// createDeadCodeCheck() and createDuplicationCheck() presets.
//
// `licensee` is resolved from the working directory with Node's module
// resolution (a local devDependency, as `missingDependencyResult` tells a
// consumer to install). It is loaded with `require`: no second spawn, so no
// PATH lookup and no Windows `.cmd` shim. The first stderr line records
// which policy applied, so the verdict can say so. Truncation keeps
// stderr's prefix, so that line always survives.
const LAUNCHER_SOURCE = `
const fs = require("node:fs")
${READ_IF_PRESENT_SOURCE}
const path = require("node:path")
const cwd = process.cwd()
let manifestPath
try {
  manifestPath = require.resolve("licensee/package.json", { paths: [cwd] })
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error
  process.stderr.write(${JSON.stringify(MISSING_MARKER)} + "\\n")
  process.exit(${String(MISSING_EXIT_CODE)})
}
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"))
const bin = typeof manifest.bin === "string" ? manifest.bin : manifest.bin.licensee
const binPath = path.resolve(path.dirname(manifestPath), bin)
// Only a .licensee.json that is not there falls back to --osi. One that is there but cannot be inspected stops the
// run (exit 74): falling back would silently drop the project's own policy.
const useConfigFile = statIfPresent(path.join(cwd, ".licensee.json")) !== undefined
process.stderr.write((useConfigFile ? ${JSON.stringify(CONFIG_FILE_MARKER)} : ${JSON.stringify(OSI_MARKER)}) + "\\n")
const policyFlags = useConfigFile ? [] : ["--osi"]
process.argv = [process.argv[0], binPath, "--production", ...policyFlags, "--errors-only", "--ndjson"]
require(binPath)
`

/**
 * Dependency license compliance via licensee. The repository's `.licensee.json` is the policy
 * when it exists; otherwise a dependency's license must be OSI-approved (`--osi`).
 * @returns a new check definition on every call, so a config can spread it and override any field.
 * @beta
 * @example
 * ```ts
 * import { spawn } from "node:child_process"
 * import { defineRepoContract } from "repo-contract"
 * import { createLicenseCheck } from "repo-contract/presets"
 *
 * export default defineRepoContract({ spawn, env: process.env, checks: { license: createLicenseCheck() } })
 * ```
 */
export function createLicenseCheck(): CheckDefinitionConfig {
  return withFixOnFail(
    {
      run: ["node", "-e", LAUNCHER_SOURCE],
      policy: ({ result }) => {
        // A config that overrides `run` to spawn licensee directly still gets the
        // ENOENT "not installed" verdict. The launcher's `node` being missing
        // is not a missing licensee, so it falls through to the spawn-error result.
        if (result.command !== "node") {
          const missing = checkDependencyInstalled(result, "licensee")
          if (missing) return missing
        }

        const terminated = checkTerminatedAbnormally(result, "licensee")
        if (terminated) return terminated
        const unreadable = checkUnreadableFile(result)
        if (unreadable) return unreadable

        if (result.exitCode === MISSING_EXIT_CODE && result.stderr.startsWith(MISSING_MARKER)) {
          return missingDependencyResult("licensee")
        }

        const usesConfigFile = result.stderr.startsWith(CONFIG_FILE_MARKER)
        const passSubject = usesConfigFile
          ? "with a license .licensee.json does not approve"
          : "with a non-OSI-approved license"
        const failSubject = usesConfigFile
          ? "that .licensee.json does not approve"
          : "without an OSI-approved license"

        const trimmed = result.stdout.trim()

        // `--errors-only` makes licensee exit non-zero *because* it found an
        // offending dependency. So a non-zero exit with ndjson on stdout is the
        // expected failure path, handled below. But a non-zero exit with *empty*
        // stdout means licensee never evaluated anything (node_modules not
        // installed, an unreadable dependency tree, an internal `die()`). The
        // error is on stderr and there is nothing to parse. Treating that as
        // "found 0 offending dependencies" would let the compliance gate pass on
        // a run that never ran. Only an empty stdout from a process that
        // exited cleanly on its own is a "nothing offending" pass.
        if (trimmed.length === 0) {
          if (result.status === "completed" && result.exitCode === 0) {
            return {
              outcome: "pass",
              rationale: `licensee found 0 production dependencies ${passSubject}.`,
            }
          }

          return {
            outcome: "fail",
            rationale: exitCodeFailRationale(
              result,
              "licensee did not evaluate any dependency licenses (it produced no output)",
            ),
          }
        }

        let parsed: readonly unknown[]

        try {
          parsed = trimmed
            .split("\n")
            // `licensee` emits one JSON object per line. A blank line between
            // records (some versions/locales print one, as can a leading
            // informational line) is not invalid evidence. Skip it rather than
            // feed "" to JSON.parse and discard the violation list.
            .map((line) => line.trim())
            .filter((line) => line.length > 0)
            .map((line) => parseOwnJson(line))
        } catch {
          return { outcome: "fail", rationale: "licensee produced invalid JSON evidence." }
        }
        if (!parsed.every(getIsLicenseeEntry)) {
          return { outcome: "fail", rationale: "licensee produced invalid JSON evidence." }
        }

        const details = parsed
          .map((entry) => `${entry.name}@${entry.version}: ${showLicense(entry.license)}`)
          .sort()

        return {
          outcome: "fail",
          rationale: [
            `licensee found ${String(details.length)} production dependency(ies) ${failSubject}:`,
            ...details.map((detail) => `- ${detail}`),
          ].join("\n"),
        }
      },
    },
    guideFix("presets"),
  )
}
