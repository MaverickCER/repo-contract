// `repo-contract mcp`: a Model Context Protocol server on stdio, so a coding agent can run the
// contract and read its verdict as tool calls. It serves both protocol eras the specification
// defines: modern requests that carry their version in `_meta` (revision 2026-07-28, with
// `server/discover`), and legacy clients that open with `initialize` (revisions 2025-11-25 and
// 2025-06-18). Each tool runs one fixed command in a child process: the project's `contract`
// script, or one of this CLI's own read-and-report commands. Nothing here spawns a process or
// reads the environment itself; the entry point supplies `exec`.

import { randomBytes } from "node:crypto"
import { checkDirectory } from "./cli-options.mjs"

/** The modern protocol revisions this server serves statelessly, per request. */
export const MODERN_VERSIONS = ["2026-07-28"]
/** The legacy revisions this server answers an `initialize` with. The first is the default. */
export const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18"]

const META_VERSION = "io.modelcontextprotocol/protocolVersion"
const META_CAPABILITIES = "io.modelcontextprotocol/clientCapabilities"
const META_SERVER = "io.modelcontextprotocol/serverInfo"

/** JSON-RPC 2.0 and MCP error codes used here. */
export const ERRORS = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  unsupportedVersion: -32022,
}

export const MCP_USAGE = `Usage: repo-contract mcp [options]

Serve the contract to a coding agent over the Model Context Protocol, on stdin and stdout. The
agent's client starts this command; nothing is printed to stdout except protocol messages.

Tools:
  run_contract  Run the project's contract script and return the verdict
  explain       What the config runs, and every setting looser than its tier
  affected      Which tests and mutation targets the current changes can affect
  except        Fill in one exception record and list what it still lacks
  exceptions    Count the exception records by registry and type

Options:
  -C <dir>       Serve the project in <dir> (default: the current directory)
  -h, --help     Show this help
  -V, --version  Print the version

Exit status: 0 when stdin closes, 1 if -C names no readable directory, 2 for a usage error.
`

/** The longest a contract run may take before it is stopped, unless the call asks for less. */
export const DEFAULT_RUN_MINUTES = 30
const MAX_RUN_MINUTES = 120
/** The longest a read-and-report command may take. */
const COMMAND_TIMEOUT_MS = 5 * 60 * 1000
/** The folder each contract run writes its JSON to, relative to the project: a cache folder, never committed. */
export const RUN_OUTPUT_FOLDER = "node_modules/.cache/repo-contract"
const RUN_ID = /^[\da-z.]+$/

/**
 * Where one contract run writes its JSON. Each call has its own file, so two calls at once, from one server or two
 * servers on one project, never read or remove each other's run.
 * @param {string} runId - The call's run id: letters, digits and dots.
 * @returns {string} The file, relative to the project.
 */
export function getRunOutput(runId) {
  return `${RUN_OUTPUT_FOLDER}/mcp-run.${runId}.json`
}

/** @returns {string} A run id no other call on this machine holds: this process's id and 6 random bytes. */
function createRunId() {
  return `${String(process.pid)}.${randomBytes(6).toString("hex")}`
}
/** A message line longer than this is refused, so a client cannot exhaust memory with one line. */
export const MAX_LINE_CHARS = 1024 * 1024

/** A git revision: no leading dash, so it can never read as an option. */
const REVISION = /^[A-Za-z0-9_][A-Za-z0-9._/@{}~^-]{0,255}$/
/** An exception record id, as the checks write them; no leading dash. */
const RECORD_ID = /^[A-Za-z0-9_][^\s]{0,511}$/
/** An exception record field name. */
const FIELD = /^[A-Za-z][A-Za-z0-9]{0,63}$/

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
}

/** The tools, in the order `tools/list` returns them. */
export const TOOLS = [
  {
    name: "run_contract",
    title: "Run the contract",
    description:
      "Runs the project's contract script (npm run contract) and returns the verdict: each check's outcome, rationale and fix. A fail lists what to change; run it again after the fix. Do not weaken a check or its config to make it pass.",
    inputSchema: {
      type: "object",
      properties: {
        timeoutMinutes: {
          type: "integer",
          minimum: 1,
          maximum: MAX_RUN_MINUTES,
          description: `Stop the run after this many minutes. Default ${String(DEFAULT_RUN_MINUTES)}.`,
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "explain",
    title: "Explain the config",
    description:
      "Lists what the config runs, each check's settings, every setting looser than the tier it spreads, and the tier's checks it lacks. Starts no check.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: READ_ONLY,
  },
  {
    name: "affected",
    title: "Affected tests",
    description:
      "Lists the tests and mutation targets the working tree's changes can affect, compared with a base commit. When the analysis cannot be sure, it reports everything.",
    inputSchema: {
      type: "object",
      properties: {
        base: {
          type: "string",
          description:
            "The git revision to compare with. Default: the upstream branch, then origin/main, then origin/master.",
        },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: "except",
    title: "Fill in an exception record",
    description:
      "Sets fields on one exception record and lists the fields still blank. The check that owns the registry still judges the record on its next run.",
    inputSchema: {
      type: "object",
      properties: {
        id: {
          type: "string",
          description: "The record id the check printed, such as dead-code:unused-file:src/a.ts.",
        },
        set: {
          type: "object",
          additionalProperties: { type: "string" },
          description:
            'Field names and their text, such as { "justification": "Loaded by name." }.',
        },
      },
      required: ["id"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "exceptions",
    title: "Count exception records",
    description:
      "Counts the exception records by registry and type, and how many are legacy, expired or incomplete.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: READ_ONLY,
  },
]

const INSTRUCTIONS =
  "Run run_contract before you call a change done. For each check whose outcome is fail or warn, read its rationale, then follow its fix. Fix the cause and run it again."

/**
 * @param {readonly string[]} argv - The arguments after `mcp`.
 * @returns {{ kind: "help" } | { kind: "version" } | { kind: "error", message: string } | { kind: "run", cwd?: string }}
 *   What the arguments ask for. Never throws.
 */
export function parseMcpArgs(argv) {
  let cwd
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === "-h" || arg === "--help") return { kind: "help" }
    if (arg === "-V" || arg === "--version") return { kind: "version" }
    if (arg === "-C") {
      const value = argv[index + 1]
      if (value === undefined || value === "")
        return { kind: "error", message: "-C needs a directory" }
      cwd = value
      index += 1
      continue
    }
    return { kind: "error", message: `unknown option '${String(arg)}'` }
  }
  return { kind: "run", ...(cwd === undefined ? {} : { cwd }) }
}

/**
 * @param {unknown} value - A value from the client.
 * @returns {value is Record<string, unknown>} Whether it is a plain JSON object. Never throws.
 */
function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * Builds the child process one tool call runs, after checking its arguments.
 * @param {string} name - The tool's name.
 * @param {Record<string, unknown>} args - The call's arguments.
 * @param {{ execPath: string, cli: string }} self - How to start this CLI again: Node and this package's entry point.
 * @param {string} [runId] - The run id for `run_contract`'s output file; a new random one when left out.
 * @returns {{ ok: true, program: string, args: string[], shell: boolean | "windows", timeoutMs: number, output?: string }
 *   | { ok: false, message: string }} The command, or why the arguments are refused. Never throws.
 */
export function commandFor(name, args, self, runId = createRunId()) {
  /**
   * @param {string} command - The subcommand.
   * @param {string[]} rest - Its arguments.
   * @returns {{ ok: true, program: string, args: string[], shell: false, timeoutMs: number }} This CLI, run again.
   */
  const own = (command, rest) => ({
    ok: true,
    program: self.execPath,
    args: [self.cli, command, ...rest],
    shell: false,
    timeoutMs: COMMAND_TIMEOUT_MS,
  })
  const extra = Object.keys(args).filter(
    // Own properties only: an argument named "toString" or "__proto__" is unknown, never an inherited method.
    (key) =>
      !Object.hasOwn(TOOLS.find((tool) => tool.name === name)?.inputSchema.properties ?? {}, key),
  )
  if (extra.length > 0)
    return { ok: false, message: `${name} takes no argument ${extra.join(", ")}.` }
  if (name === "run_contract") {
    const minutes = args.timeoutMinutes ?? DEFAULT_RUN_MINUTES
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_RUN_MINUTES) {
      return {
        ok: false,
        message: `timeoutMinutes must be a whole number from 1 to ${String(MAX_RUN_MINUTES)}.`,
      }
    }
    if (!RUN_ID.test(runId))
      return { ok: false, message: "A run id is letters, digits and dots only." }
    const output = getRunOutput(runId)
    return {
      ok: true,
      program: "npm",
      args: ["run", "--silent", "contract", "--", "--format=json", `--output=${output}`],
      // npm is npm.cmd on Windows, which only a shell starts. Every argument here is fixed or a checked run id.
      shell: "windows",
      timeoutMs: minutes * 60 * 1000,
      output,
    }
  }
  if (name === "explain") return own("explain", ["--json"])
  if (name === "exceptions") return own("exceptions", ["--json"])
  if (name === "affected") {
    if (args.base === undefined) return own("affected", ["--json"])
    if (typeof args.base !== "string" || !REVISION.test(args.base)) {
      return {
        ok: false,
        message: "base must be a git revision such as origin/main, not starting with -.",
      }
    }
    return own("affected", ["--json", "--base", args.base])
  }
  if (name === "except") {
    if (typeof args.id !== "string" || !RECORD_ID.test(args.id)) {
      return {
        ok: false,
        message: "id must be the record id a check printed, without spaces or a leading -.",
      }
    }
    const set = args.set ?? {}
    if (!isObject(set))
      return { ok: false, message: "set must be an object of field names and text." }
    const sets = []
    for (const [field, text] of Object.entries(set)) {
      if (!FIELD.test(field) || typeof text !== "string") {
        return { ok: false, message: `set.${field} must be a field name with text.` }
      }
      sets.push("--set", `${field}=${text}`)
    }
    return own("except", [args.id, ...sets, "--json"])
  }
  return { ok: false, message: `Unknown tool: ${name}` }
}

/**
 * @param {unknown} run - The JSON a contract run wrote: `{ evidence, verdict }`, as `renderReport` writes it.
 * @returns {{ passed: boolean, checks: object[] } | undefined} The verdict with each check's
 *   outcome, rationale, fix and how its process ended, or `undefined` when the shape is not a run.
 *   Never throws.
 */
export function summarizeRun(run) {
  if (!isObject(run) || !isObject(run.verdict) || !isObject(run.verdict.checks)) return undefined
  const evidence =
    isObject(run.evidence) && isObject(run.evidence.checks) ? run.evidence.checks : {}
  const checks = Object.entries(run.verdict.checks).map(([id, result]) => {
    const ran = isObject(evidence[id]) ? evidence[id] : {}
    return {
      id,
      ...(isObject(result) ? result : {}),
      ...(ran.status === undefined ? {} : { status: ran.status }),
      ...(ran.exitCode === undefined ? {} : { exitCode: ran.exitCode }),
      ...(ran.durationMs === undefined ? {} : { durationMs: ran.durationMs }),
    }
  })
  return { passed: run.verdict.passed === true, checks }
}

/**
 * @param {{ passed: boolean, checks: { id: string, outcome?: unknown, skipped?: unknown, rationale?: unknown }[] }} summary - A run's summary.
 * @returns {string} One line per check, each outcome a word, then the overall outcome. Never throws.
 */
function runText(summary) {
  const lines = summary.checks.map(
    (check) =>
      `[${check.skipped === true ? "SKIP" : String(check.outcome ?? "unknown").toUpperCase()}] ${check.id}${typeof check.rationale === "string" ? `: ${check.rationale}` : ""}`,
  )
  return [...lines, summary.passed ? "The contract passed." : "The contract failed."].join("\n")
}

/**
 * Runs one tool call.
 * @param {string} name - The tool's name.
 * @param {Record<string, unknown>} args - Its arguments.
 * @param {object} context - What the call may use.
 * @param {(program: string, args: readonly string[], options: { cwd: string, timeoutMs: number, shell: boolean, signal: AbortSignal }) => Promise<{ exitCode: number | null, timedOut: boolean, stdout: string, stderr: string }>} context.exec - Starts a child process.
 * @param {(file: string) => Promise<string | undefined>} context.readFile - Reads a file in the project, or `undefined` when it is missing.
 * @param {(file: string) => Promise<void>} context.removeFile - Removes a file, if present.
 * @param {(dir: string) => Promise<void>} context.mkdir - Creates a folder and its parents.
 * @param {string} context.cwd - The project folder.
 * @param {boolean} context.windows - Whether this is Windows, where npm needs a shell.
 * @param {{ execPath: string, cli: string }} context.self - How to start this CLI again.
 * @param {AbortSignal} context.signal - Aborts the call when the client cancels it or stdin closes.
 * @param {() => string} [context.createRunId] - Names this call's run output; a random id by default.
 * @returns {Promise<{ content: { type: "text", text: string }[], structuredContent?: unknown, isError: boolean }>}
 *   The tool result. A refused argument, a failed run or a command that could not start is a
 *   result with `isError: true`, never a thrown error.
 */
export async function callTool(name, args, context) {
  const command = commandFor(name, args, context.self, context.createRunId?.())
  const failure = (text) => ({ content: [{ type: "text", text }], isError: true })
  if (!command.ok) return failure(command.message)
  const shell = command.shell === "windows" ? context.windows : command.shell
  if (command.output !== undefined) {
    const folder = command.output.slice(0, command.output.lastIndexOf("/"))
    await context.mkdir(`${context.cwd}/${folder}`)
    await context.removeFile(`${context.cwd}/${command.output}`)
  }
  const outputFile = command.output === undefined ? undefined : `${context.cwd}/${command.output}`
  let ran
  let written
  try {
    ran = await context.exec(command.program, command.args, {
      cwd: context.cwd,
      timeoutMs: command.timeoutMs,
      shell,
      signal: context.signal,
    })
    if (outputFile !== undefined && !ran.timedOut) written = await context.readFile(outputFile)
  } finally {
    // Each run has its own file, so one left behind would never be overwritten: remove it however the run ended.
    if (outputFile !== undefined) await context.removeFile(outputFile)
  }
  if (ran.timedOut)
    return failure(`${name} was stopped after ${String(command.timeoutMs / 60_000)} minutes.`)
  if (command.output !== undefined) {
    let parsed
    try {
      parsed = written === undefined ? undefined : JSON.parse(written)
    } catch {
      parsed = undefined
    }
    const summary = summarizeRun(parsed)
    if (summary === undefined) {
      return failure(
        `The contract script wrote no run (exit ${String(ran.exitCode)}). Check that package.json has a "contract" script that runs scripts/contract.mjs, as repo-contract init writes.\n${ran.stderr.trim()}`.trim(),
      )
    }
    return {
      content: [{ type: "text", text: runText(summary) }],
      structuredContent: summary,
      isError: false,
    }
  }
  let parsed
  try {
    parsed = JSON.parse(ran.stdout)
  } catch {
    parsed = undefined
  }
  const text = parsed === undefined ? `${ran.stdout}${ran.stderr}`.trim() : JSON.stringify(parsed)
  // `except` exits 1 for a record that is still incomplete: that is its answer, not a failure.
  const answered =
    ran.exitCode === 0 || (name === "except" && ran.exitCode === 1 && parsed !== undefined)
  return {
    content: [
      { type: "text", text: text === "" ? `${name} exited ${String(ran.exitCode)}.` : text },
    ],
    ...(parsed === undefined ? {} : { structuredContent: parsed }),
    isError: !answered,
  }
}

/**
 * Serves the protocol until the input ends.
 * @param {object} input - Everything the server touches, injected.
 * @param {readonly string[]} input.argv - The arguments after `mcp`.
 * @param {string} input.cwd - The working directory.
 * @param {string} input.version - This package's version.
 * @param {() => AsyncIterable<string>} input.openLines - Opens the client's messages, one per line; called once the server starts.
 * @param {(text: string) => void} input.stdout - Writes protocol messages.
 * @param {(text: string) => void} input.stderr - Writes logs and usage errors.
 * @param {(dir: string) => Promise<string | undefined>} [input.checkDirectory] - Why a folder cannot be used, or `undefined`; defaults to the shared check.
 * @param {Omit<Parameters<typeof callTool>[2], "cwd" | "signal">} input.tools - What tool calls use.
 * @returns {Promise<number>} The exit status: 0 when the input ended, 1 for an unusable folder, 2 for a usage error.
 */
export async function runMcp(input) {
  const parsed = parseMcpArgs(input.argv)
  if (parsed.kind === "help") {
    input.stdout(MCP_USAGE)
    return 0
  }
  if (parsed.kind === "version") {
    input.stdout(`${input.version}\n`)
    return 0
  }
  if (parsed.kind === "error") {
    input.stderr(
      `repo-contract mcp: ${parsed.message}\nTry 'repo-contract mcp --help' for more information.\n`,
    )
    return 2
  }
  const cwd = parsed.cwd === undefined ? input.cwd : resolveFrom(input.cwd, parsed.cwd)
  const directoryProblem = await (input.checkDirectory ?? checkDirectory)(cwd)
  if (directoryProblem !== undefined) {
    input.stderr(`repo-contract mcp: ${directoryProblem}\n`)
    return 1
  }

  const serverInfo = { name: "repo-contract", version: input.version }
  /** The legacy revision an `initialize` chose, or `undefined` before one. */
  let legacy
  /** Each request still running, by its id, so a cancellation can stop it. */
  const running = new Map()
  const pending = new Set()
  const send = (message) => input.stdout(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`)
  const fail = (id, code, message, data) =>
    send({ id, error: { code, message, ...(data === undefined ? {} : { data }) } })

  const handle = async (message) => {
    const { id, method } = message
    const params = isObject(message.params) ? message.params : {}
    const notification = !("id" in message)
    if (notification) {
      if (method === "notifications/cancelled" && isObject(message.params)) {
        running.get(message.params.requestId)?.abort()
      }
      return
    }
    if (method === "ping") {
      send({ id, result: {} })
      return
    }
    if (method === "initialize") {
      const asked = params.protocolVersion
      legacy = LEGACY_VERSIONS.includes(asked) ? asked : LEGACY_VERSIONS[0]
      send({
        id,
        result: {
          protocolVersion: legacy,
          capabilities: { tools: {} },
          serverInfo,
          instructions: INSTRUCTIONS,
        },
      })
      return
    }
    const meta = isObject(params._meta) ? params._meta : undefined
    const modern = meta !== undefined && META_VERSION in meta
    if (modern) {
      if (typeof meta[META_VERSION] !== "string" || !isObject(meta[META_CAPABILITIES])) {
        fail(id, ERRORS.invalidParams, `_meta needs ${META_VERSION} and ${META_CAPABILITIES}.`)
        return
      }
      if (!MODERN_VERSIONS.includes(meta[META_VERSION])) {
        fail(id, ERRORS.unsupportedVersion, "Unsupported protocol version", {
          supported: [...MODERN_VERSIONS, ...LEGACY_VERSIONS],
          requested: meta[META_VERSION],
        })
        return
      }
    } else if (legacy === undefined) {
      fail(
        id,
        ERRORS.invalidParams,
        `Send ${META_VERSION} in _meta (protocol ${MODERN_VERSIONS.join(", ")}), or initialize first (protocol ${LEGACY_VERSIONS.join(", ")}).`,
      )
      return
    }
    const complete = (result) =>
      send({
        id,
        result: modern
          ? { resultType: "complete", ...result, _meta: { [META_SERVER]: serverInfo } }
          : result,
      })

    if (method === "server/discover" && modern) {
      complete({
        supportedVersions: [...MODERN_VERSIONS, ...LEGACY_VERSIONS],
        capabilities: { tools: {} },
        instructions: INSTRUCTIONS,
      })
      return
    }
    if (method === "tools/list") {
      complete({ tools: TOOLS })
      return
    }
    if (method === "tools/call") {
      const name = params.name
      if (typeof name !== "string" || !TOOLS.some((tool) => tool.name === name)) {
        fail(id, ERRORS.invalidParams, `Unknown tool: ${String(name)}`)
        return
      }
      const args = params.arguments ?? {}
      if (!isObject(args)) {
        fail(id, ERRORS.invalidParams, "arguments must be an object.")
        return
      }
      const controller = new AbortController()
      running.set(id, controller)
      try {
        const result = await callTool(name, args, {
          ...input.tools,
          cwd,
          signal: controller.signal,
        })
        // A cancelled request gets no further message.
        if (!controller.signal.aborted) complete(result)
      } catch (error) {
        if (!controller.signal.aborted) {
          fail(
            id,
            ERRORS.internal,
            `${name} failed: ${error instanceof Error ? error.message : String(error)}`,
          )
        }
      } finally {
        running.delete(id)
      }
      return
    }
    fail(id, ERRORS.methodNotFound, `Method not found: ${String(method)}`)
  }

  for await (const line of input.openLines()) {
    if (line.trim() === "") continue
    if (line.length > MAX_LINE_CHARS) {
      fail(
        null,
        ERRORS.invalidRequest,
        `A message may be at most ${String(MAX_LINE_CHARS)} characters.`,
      )
      continue
    }
    let message
    try {
      message = JSON.parse(line)
    } catch {
      fail(null, ERRORS.parse, "Parse error")
      continue
    }
    // A response from the client, or anything that is not a request object, is not ours to answer.
    if (isObject(message) && !("method" in message) && ("result" in message || "error" in message))
      continue
    if (!isObject(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
      fail(
        isObject(message) && "id" in message ? message.id : null,
        ERRORS.invalidRequest,
        "Invalid Request",
      )
      continue
    }
    const work = handle(message).catch((error) => {
      input.stderr(`repo-contract mcp: ${error instanceof Error ? error.message : String(error)}\n`)
    })
    pending.add(work)
    void work.finally(() => pending.delete(work))
  }
  // The client closed stdin: stop every running tool, and let each settle before exiting.
  for (const controller of running.values()) controller.abort()
  await Promise.all(pending)
  return 0
}

/**
 * @param {string} base - An absolute folder.
 * @param {string} dir - A folder, absolute or relative to `base`.
 * @returns {string} `dir` resolved against `base`. Never throws.
 */
function resolveFrom(base, dir) {
  if (dir.startsWith("/") || /^[A-Za-z]:[\\/]/.test(dir)) return dir
  return `${base.replace(/[\\/]+$/, "")}/${dir}`
}
