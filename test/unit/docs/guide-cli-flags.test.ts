import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { AFFECTED_USAGE, parseAffectedArgs } from "../../../bin/affected-cli.mjs"
import { CACHE_USAGE, parseCacheArgs } from "../../../bin/cache-cli.mjs"
import { DOCTOR_USAGE, parseDoctorArgs } from "../../../bin/doctor-cli.mjs"
import { parseExceptArgs } from "../../../bin/except-cli.mjs"
import { parseExceptionsArgs } from "../../../bin/exceptions-cli.mjs"
import { parseExplainArgs } from "../../../bin/explain-cli.mjs"
import { parseInitArgs } from "../../../bin/init-cli.mjs"
import { MERGE_MUTATION_USAGE, parseMergeMutationArgs } from "../../../bin/merge-mutation-cli.mjs"
import { MCP_USAGE, parseMcpArgs } from "../../../bin/mcp-cli.mjs"
import { METRICS_USAGE, parseMetricsArgs } from "../../../bin/metrics-cli.mjs"
import { parseQuickStartArgs, QUICK_START_USAGE } from "../../../bin/quick-start-cli.mjs"
import { MUTATION_USAGE, parseMutationArgs } from "../../../bin/mutation-cli.mjs"
import { NPM_SCRIPT_USAGE, parseNpmScriptArgs } from "../../../bin/npm-script-cli.mjs"
import { parseRunArgs } from "../../../bin/run-cli.mjs"
import {
  SECURITY_NETWORK_USAGE,
  parseSecurityNetworkArgs,
} from "../../../bin/security-network-cli.mjs"
import {
  SUPPRESSION_GOVERNANCE_USAGE,
  parseSuppressionGovernanceArgs,
} from "../../../bin/suppression-governance-cli.mjs"
import { PRESET_SCANS } from "../../../bin/scans/run-scan.mjs"
import { parseFailFastArgs, parseScopeArgs } from "../../../src/affected/index.js"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
const guide = readFileSync(path.join(root, "GUIDE.md"), "utf8")
const readme = readFileSync(path.join(root, "README.md"), "utf8")

type Parse = (argv: readonly string[]) => { kind: string; message?: string }

/** Each `repo-contract` command that takes options: its `--help` text and its argument parser. */
const COMMANDS: Record<string, { readonly usage: string; readonly parse: Parse }> = {
  affected: { usage: AFFECTED_USAGE, parse: parseAffectedArgs },
  cache: { usage: CACHE_USAGE, parse: parseCacheArgs },
  doctor: { usage: DOCTOR_USAGE, parse: parseDoctorArgs },
  mcp: { usage: MCP_USAGE, parse: parseMcpArgs },
  metrics: { usage: METRICS_USAGE, parse: parseMetricsArgs },
  "merge-mutation": { usage: MERGE_MUTATION_USAGE, parse: parseMergeMutationArgs },
  "quick-start": { usage: QUICK_START_USAGE, parse: parseQuickStartArgs },
  // `mutation` parses to its subcommand's kind, `plan` or `run`; either is an accepted line. A bare
  // option is probed as a `run` option, the subcommand that takes most of them.
  mutation: {
    usage: MUTATION_USAGE,
    parse: (argv) => {
      const parsed = parseMutationArgs(argv[0]?.startsWith("-") ? ["run", ...argv] : argv)
      return parsed.kind === "plan" ? { ...parsed, kind: "run" } : parsed
    },
  },
  "npm-script": { usage: NPM_SCRIPT_USAGE, parse: parseNpmScriptArgs },
  "security-network": { usage: SECURITY_NETWORK_USAGE, parse: parseSecurityNetworkArgs },
  "suppression-governance": {
    usage: SUPPRESSION_GOVERNANCE_USAGE,
    parse: parseSuppressionGovernanceArgs,
  },
}

/** Commands GUIDE.md documents outside "Running less": their command lines must still parse. */
const PARSE_ONLY: Record<string, Parse> = {
  explain: parseExplainArgs,
  except: parseExceptArgs,
  exceptions: parseExceptionsArgs,
  init: parseInitArgs,
  run: parseRunArgs,
  // The preset scans take a fixed number of positional arguments, as `runPresetScan` checks.
  ...Object.fromEntries(
    Object.entries(PRESET_SCANS).map(([name, { arity }]): [string, Parse] => [
      name,
      (argv) =>
        argv.length === arity
          ? { kind: "run" }
          : { kind: "error", message: `expected ${String(arity)} argument(s)` },
    ]),
  ),
}

/** `--help` and `--version` work the same in every command, so GUIDE.md need not repeat them. */
const UNIVERSAL = new Set(["-h", "--help", "-V", "--version"])

const FLAG = /^(--[a-z][a-z-]*|-[A-Za-z])(=.*)?$/

/**
 * @param parse - A command's argument parser.
 * @param flag - An option name.
 * @returns Whether the parser knows the option. A known option given alone may still be a usage
 * error (a missing value), but never an unknown one.
 */
function knows(parse: Parse, flag: string): boolean {
  return parse([flag]).message !== `unknown option '${flag}'`
}

/**
 * @param flag - An option name GUIDE.md shows outside a command line.
 * @returns Whether a `repo-contract` command, or a runner-argument parser GUIDE.md documents
 * (`parseScopeArgs`, `parseFailFastArgs`), knows it.
 */
function knownAnywhere(flag: string): boolean {
  if (Object.values(COMMANDS).some(({ parse }) => knows(parse, flag))) return true
  const scope = parseScopeArgs([flag])
  if (!scope.ok || !scope.rest.includes(flag)) return true
  return !parseFailFastArgs([flag]).rest.includes(flag)
}

/** GUIDE.md's "Running less" section, where the commands and their options are documented. */
function runningLessSection(): string {
  const start = guide.indexOf("\n## Running less")
  const end = guide.indexOf("\n## ", start + 1)
  return guide.slice(start, end)
}

/** GUIDE.md's quick-start section, where `quick-start` and its options are documented. */
function quickStartSection(): string {
  const start = guide.indexOf("\n### Run the README's quick start")
  const end = guide.indexOf("\n## ", start + 1)
  return guide.slice(start, end)
}

/** GUIDE.md's npm-script section, where `npm-script` and its options are documented. */
function npmScriptSection(): string {
  const start = guide.indexOf("\n### Run an npm script as a check")
  const end = guide.indexOf("\n## ", start + 1)
  return guide.slice(start, end)
}

/** GUIDE.md's sections for the two scan presets, where `security-network` and `suppression-governance` are documented. */
function scanPresetSections(): string {
  return ["\n### Report network capability in shipped source", "\n### Govern suppression comments"]
    .map((heading) => {
      const start = guide.indexOf(heading)
      const end = guide.indexOf("\n#", start + 1)
      return guide.slice(start, end)
    })
    .join("")
}

/**
 * @param text - Markdown.
 * @returns The inline code spans outside fenced blocks, and the lines inside them.
 */
function codeOf(text: string): { readonly spans: string[]; readonly blockLines: string[] } {
  const spans: string[] = []
  const blockLines: string[] = []
  let fenced = false
  for (const line of text.split("\n")) {
    if (line.startsWith("```")) fenced = !fenced
    else if (fenced) blockLines.push(line)
    else spans.push(...[...line.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? ""))
  }
  return { spans, blockLines }
}

/**
 * @param code - One inline code span or one line of a fenced block.
 * @returns The `repo-contract <command> ...` line it shows, with the shell comment and any pipe cut
 * off, or `undefined` when it shows none.
 */
function invocationIn(
  code: string,
): { readonly command: string; readonly argv: string[] } | undefined {
  // An install line names the package, not a command: `npm install --save-dev repo-contract tsx`
  // or `npm i -D repo-contract tsx`. A flag such as `init --install` is not an install line.
  if (/(?:^|\s)(?:install|add)\b|\bnpm i\b/.test(code)) return undefined
  const match = /(?:^|\s)repo-contract ([a-z-]+)((?: [^#|]*)?)/.exec(code)
  if (match?.[1] === undefined) return undefined
  return { command: match[1], argv: (match[2] ?? "").trim().split(/\s+/).filter(Boolean) }
}

/**
 * @param text - Markdown.
 * @returns Every `repo-contract <command> ...` line the text shows, in a fenced block or an inline
 * code span.
 */
function invocations(text: string): { readonly command: string; readonly argv: string[] }[] {
  const { spans, blockLines } = codeOf(text)
  return [...spans, ...blockLines].flatMap((code) => {
    const found = invocationIn(code)
    return found === undefined ? [] : [found]
  })
}

/**
 * @param found - Command lines a document shows.
 * @returns One message for each line its command's argument parser rejects.
 */
function rejectedInvocations(
  found: readonly { readonly command: string; readonly argv: string[] }[],
): string[] {
  return found.flatMap(({ command, argv }) => {
    const line = `repo-contract ${[command, ...argv].join(" ")}`
    const parse = COMMANDS[command]?.parse ?? PARSE_ONLY[command]
    if (parse === undefined) return [`${line}: no such command`]
    const parsed = parse(argv)
    return parsed.kind === "run" ? [] : [`${line}: ${parsed.message ?? parsed.kind}`]
  })
}

/**
 * README.md names a command's options beside its command line, in their own code spans on the
 * same line (`affected --base ...`, then `--explain`).
 * @param text - Markdown.
 * @returns For each command line shown outside fenced blocks, the command with the flags in its
 * own span and in the flag-only spans after it on the same line.
 */
function flagsBesideInvocations(
  text: string,
): { readonly command: string; readonly flags: string[] }[] {
  let fenced = false
  return text.split("\n").flatMap((line) => {
    if (line.startsWith("```")) fenced = !fenced
    if (fenced || line.startsWith("```")) return []
    const spans = [...line.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? "")
    // Each flag belongs to the command in its own span, or else to the last command before it.
    const groups: { command: string; flags: string[] }[] = []
    for (const span of spans) {
      const command = invocationIn(span)?.command
      if (command !== undefined) groups.push({ command, flags: [] })
      const flags = span
        .split(/\s+/)
        .map((word) => FLAG.exec(word)?.[1])
        .filter((flag): flag is string => flag !== undefined)
      groups.at(-1)?.flags.push(...flags)
    }
    return groups
  })
}

/**
 * @param usage - A command's `--help` text.
 * @returns Every option its "Options:" list names, except the universal ones.
 */
function usageFlags(usage: string): string[] {
  const options = usage.slice(usage.indexOf("\nOptions:\n")).split("\n\n")[0] ?? ""
  const flags = [
    ...options.matchAll(/^ {2}(-[A-Za-z]|--[a-z][a-z-]*)(?:, (--[a-z][a-z-]*))?/gm),
  ].flatMap((match) => [match[1], match[2]].filter((flag) => flag !== undefined))
  return flags.filter((flag) => !UNIVERSAL.has(flag))
}

describe("GUIDE.md's CLI commands and flags", () => {
  it("shows command lines that each command's own argument parser accepts", () => {
    const found = invocations(guide)
    expect(found.map(({ command }) => command)).toEqual(
      expect.arrayContaining([
        "affected",
        "cache",
        "doctor",
        "metrics",
        "merge-mutation",
        "init",
        "mutation",
        "npm-script",
        "security-network",
        "suppression-governance",
      ]),
    )
    expect(rejectedInvocations(found)).toEqual([])
  })

  it("names only flags that a command or a documented runner-argument parser knows", () => {
    const { spans } = codeOf(runningLessSection())
    const flags = spans.flatMap((span) =>
      span
        .split(/\s+/)
        .map((word) => FLAG.exec(word)?.[1])
        .filter((flag): flag is string => flag !== undefined),
    )
    expect(flags.length).toBeGreaterThan(0)
    expect([...new Set(flags)].filter((flag) => !knownAnywhere(flag))).toEqual([])
  })

  it("lists in each command's --help only options its parser accepts", () => {
    const unknown = Object.entries(COMMANDS).flatMap(([command, { usage, parse }]) =>
      usageFlags(usage)
        .filter((flag) => !knows(parse, flag))
        .map((flag) => `${command} ${flag}`),
    )
    expect(unknown).toEqual([])
  })

  it("documents every option each command's --help lists", () => {
    const { spans, blockLines } = codeOf(
      `${runningLessSection()}${quickStartSection()}${npmScriptSection()}${scanPresetSections()}`,
    )
    const shown = new Set(
      [...spans, ...blockLines].flatMap((code) =>
        code
          .split(/\s+/)
          .map((word) => FLAG.exec(word)?.[1])
          .filter((flag): flag is string => flag !== undefined),
      ),
    )
    const missing = Object.entries(COMMANDS).flatMap(([command, { usage }]) =>
      usageFlags(usage)
        .filter((flag) => !shown.has(flag))
        .map((flag) => `${command} ${flag}`),
    )
    expect(missing).toEqual([])
  })

  it("rejects an option no command has, and reads each --help option list, so the probes can fail", () => {
    expect(knownAnywhere("--no-such-option")).toBe(false)
    expect(usageFlags(AFFECTED_USAGE)).toEqual(expect.arrayContaining(["--tsconfig", "-C"]))
    expect(usageFlags(CACHE_USAGE)).toEqual(expect.arrayContaining(["--inputs", "--max-age"]))
  })
})

describe("README.md's CLI commands and flags", () => {
  it("shows command lines that each command's own argument parser accepts", () => {
    const found = invocations(readme)
    expect(found.map(({ command }) => command)).toEqual(
      expect.arrayContaining(["affected", "init"]),
    )
    expect(rejectedInvocations(found)).toEqual([])
  })

  it("names beside a command line only flags that command's parser knows", () => {
    const lines = flagsBesideInvocations(readme)
    expect(lines.flatMap(({ flags }) => flags)).toEqual(
      expect.arrayContaining(["--base", "--explain"]),
    )
    const unknown = lines.flatMap(({ command, flags }) => {
      const parse = COMMANDS[command]?.parse ?? PARSE_ONLY[command]
      const known = (flag: string): boolean => parse !== undefined && knows(parse, flag)
      return flags.filter((flag) => !known(flag)).map((flag) => `${command} ${flag}`)
    })
    expect(unknown).toEqual([])
  })

  it("rejects a flag the command does not have, so the probe can fail", () => {
    const probe = flagsBesideInvocations(
      "`repo-contract affected --base x`, and `--no-such-option`",
    )
    expect(probe).toEqual([{ command: "affected", flags: ["--base", "--no-such-option"] }])
    expect(knows(parseAffectedArgs, "--no-such-option")).toBe(false)
  })

  it("credits each flag to the command in its own span when a line shows two commands", () => {
    const probe = flagsBesideInvocations(
      "Run `repo-contract affected --base x`, `--explain`, then `repo-contract init --install`.",
    )
    expect(probe).toEqual([
      { command: "affected", flags: ["--base", "--explain"] },
      { command: "init", flags: ["--install"] },
    ])
  })
})
