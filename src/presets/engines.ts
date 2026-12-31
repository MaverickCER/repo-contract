import type { CheckDefinitionConfig } from "../types.js"
import { ownOptions, shownValue } from "./rules/option-checks.js"
import { scriptFindingsPolicy } from "./shared/script-findings.js"
import { READ_IF_PRESENT_SOURCE } from "./shared/unreadable-file.js"

/** Options accepted by {@link createEnginesCheck}. */
export interface EnginesOptions {
  /**
   * Node major versions your CI runs, such as `[20, 22]`. Each must be admitted by `engines.node`.
   * @defaultValue `[]` (no matrix to compare)
   */
  readonly matrix?: readonly number[]
}

/**
 * Runs under `node -e` with the options as JSON in `argv[1]`. A range admits a major when some
 * version in that major satisfies it; the candidates are the major's lowest and highest versions
 * and every version the range names.
 */
const SCRIPT_SOURCE = String.raw`
${READ_IF_PRESENT_SOURCE}
const options = JSON.parse(process.argv[1])
const BIG = 999999
const OPERATOR = /^(>=|<=|>|<|=|\^|~)?v?(\d+|[xX*])?(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?$/
function compare(a, b) {
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1
  return 0
}
function number(part) {
  return part === undefined || /[xX*]/.test(part) ? undefined : Number(part)
}
function comparator(text, mentioned) {
  const match = OPERATOR.exec(text)
  if (match === null) return () => false
  const [, op = "", majorText, minorText, patchText] = match
  const major = number(majorText)
  const minor = number(minorText)
  const patch = number(patchText)
  if (major === undefined) return () => true
  const low = [major, minor || 0, patch || 0]
  mentioned.push(low)
  const upperExclusive =
    patch !== undefined ? [major, minor, patch + 1]
    : minor !== undefined ? [major, minor + 1, 0]
    : [major + 1, 0, 0]
  const caret = minor === undefined || major > 0 ? [major + 1, 0, 0] : [0, minor + 1, 0]
  const tilde = minor === undefined ? [major + 1, 0, 0] : [major, minor + 1, 0]
  if (op === ">=") return (v) => compare(v, low) >= 0
  if (op === ">") return (v) => compare(v, upperExclusive) >= 0
  if (op === "<") return (v) => compare(v, low) < 0
  if (op === "<=") return (v) => compare(v, upperExclusive) < 0
  if (op === "^") return (v) => compare(v, low) >= 0 && compare(v, caret) < 0
  if (op === "~") return (v) => compare(v, low) >= 0 && compare(v, tilde) < 0
  return (v) => compare(v, low) >= 0 && compare(v, upperExclusive) < 0
}
function admits(range, majorWanted) {
  const text = range
    .replace(/(\S+)\s+-\s+(\S+)/g, ">=$1 <=$2")
    .replace(/(>=|<=|>|<|=|\^|~)\s+/g, "$1")
  return text.split("||").some((set) => {
    const mentioned = []
    const tests = set.trim().split(/\s+/).filter(Boolean).map((part) => comparator(part, mentioned))
    const candidates = [[majorWanted, 0, 0], [majorWanted, BIG, BIG], ...mentioned.filter((v) => v[0] === majorWanted)]
    return candidates.some((candidate) => tests.every((test) => test(candidate)))
  })
}
function readText(file) {
  const text = readIfPresent(file)
  return text === undefined ? undefined : text.trim()
}
function finish(findings, summary) {
  process.stdout.write(JSON.stringify({ findings, summary }))
}
let pkg
try {
  pkg = JSON.parse(readText("package.json"))
} catch {
  pkg = undefined
}
if (typeof pkg !== "object" || pkg === null || Array.isArray(pkg)) {
  finish(["package.json is missing or is not valid JSON."], "")
} else if (typeof (pkg.engines || {}).node !== "string") {
  finish(["package.json has no engines.node. Set it to the Node range you support."], "")
} else {
  const range = pkg.engines.node
  const findings = []
  const mismatch = (what) => what + ", but engines.node is " + JSON.stringify(range) + ". Make them agree."
  let compared = "has no .nvmrc, .node-version or matrix to compare with."
  const versionFile = [".nvmrc", ".node-version"].find((name) => readText(name) !== undefined)
  const parts = []
  if (versionFile !== undefined) {
    const value = readText(versionFile)
    const match = /^v?(\d+)/.exec(value)
    if (match === null) {
      findings.push(versionFile + " says " + JSON.stringify(value) + ", which has no Node major to compare. Pin a version such as 20.")
    } else {
      if (!admits(range, Number(match[1]))) findings.push(mismatch(versionFile + " says Node " + match[1]))
      parts.push(versionFile + " (" + match[1] + ")")
    }
  }
  for (const major of options.matrix) {
    if (!admits(range, major)) findings.push(mismatch("matrix lists Node " + major))
  }
  if (options.matrix.length > 0) parts.push("the matrix (" + options.matrix.join(", ") + ")")
  if (parts.length > 0) compared = "admits " + parts.join(" and ") + "."
  finish(findings, "engines.node " + JSON.stringify(range) + " " + compared)
}
`

/**
 * Compares `engines.node` in `package.json` with `.nvmrc` (or `.node-version` when there is no
 * `.nvmrc`) and with an optional matrix of Node majors, and fails when one is outside the range.
 * Every finding names both values. Reads the common semver range forms (`>=`, `^`, `~`, `x`
 * ranges, hyphen ranges, `||`) without a dependency.
 * @param options - configuration for this check; see {@link EnginesOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @throws {RangeError} when `matrix` is not a list of positive integers.
 * @example
 * ```ts
 * import { createEnginesCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   engines: createEnginesCheck({ matrix: [20, 22] }),
 * }
 * ```
 * @beta
 */
export function createEnginesCheck(options: EnginesOptions = {}): CheckDefinitionConfig {
  options = ownOptions("createEnginesCheck", options)
  const { matrix = [] } = options
  if (!Array.isArray(matrix) || matrix.some((major) => !Number.isInteger(major) || major < 1)) {
    throw new RangeError(
      `createEnginesCheck: matrix must be a list of Node major versions such as [20, 22], got ${shownValue(matrix)}.`,
    )
  }

  return {
    run: ["node", "-e", SCRIPT_SOURCE, JSON.stringify({ matrix })],
    output: { format: "json" },
    policy: scriptFindingsPolicy(
      "The engines check",
      (count) => `${String(count)} Node version mismatch(es):`,
      { command: "npm pkg get engines.node" },
    ),
  }
}
