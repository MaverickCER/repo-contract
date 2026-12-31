import { describe, expect, it } from "vitest"
import {
  callTool,
  commandFor,
  DEFAULT_RUN_MINUTES,
  ERRORS,
  LEGACY_VERSIONS,
  MAX_LINE_CHARS,
  MODERN_VERSIONS,
  getRunOutput,
  parseMcpArgs,
  RUN_OUTPUT_FOLDER,
  runMcp,
  summarizeRun,
  TOOLS,
  type ExecResult,
  type ToolContext,
} from "../../../bin/mcp-cli.mjs"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"

const SELF = { execPath: "/node", cli: "/pkg/bin/repo-contract.mjs" }
const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {},
}

interface Call {
  program: string
  args: readonly string[]
  options: { cwd: string; timeoutMs: number; shell: boolean; signal: AbortSignal }
}

/** Tool capabilities that record each call and answer with `result`, or hold until aborted. */
function fakeTools(result: Partial<ExecResult> = {}, files: Record<string, string> = {}) {
  const calls: Call[] = []
  const removed: string[] = []
  const made: string[] = []
  const tools: Omit<ToolContext, "cwd" | "signal"> = {
    exec: (program, args, options) => {
      calls.push({ program, args, options })
      if (result.exitCode === undefined && result.stdout === "hold") {
        return new Promise((resolve) => {
          options.signal.addEventListener("abort", () => {
            resolve({ exitCode: null, timedOut: false, stdout: "", stderr: "" })
          })
        })
      }
      return Promise.resolve({ exitCode: 0, timedOut: false, stdout: "", stderr: "", ...result })
    },
    readFile: (file) => Promise.resolve(files[file]),
    removeFile: (file) => {
      removed.push(file)
      return Promise.resolve()
    },
    mkdir: (dir) => {
      made.push(dir)
      return Promise.resolve()
    },
    windows: false,
    self: SELF,
  }
  return { tools, calls, removed, made }
}

/** Runs the server over `messages` and returns every message it wrote, parsed. */
async function serve(
  messages: readonly unknown[],
  tools = fakeTools().tools,
  hold?: Promise<void>,
): Promise<{ code: number; out: Record<string, unknown>[]; err: string }> {
  const out: string[] = []
  const err: string[] = []
  async function* lines(): AsyncIterable<string> {
    for (const message of messages)
      yield typeof message === "string" ? message : JSON.stringify(message)
    await hold
  }
  const code = await runMcp({
    argv: [],
    cwd: "/repo",
    version: "9.9.9",
    openLines: lines,
    stdout: (text: string) => out.push(text),
    stderr: (text: string) => err.push(text),
    checkDirectory: () => Promise.resolve(undefined),
    tools,
  })
  const written = out.join("")
  for (const line of written.split("\n").slice(0, -1)) expect(line).not.toContain("\n")
  return {
    code,
    out: written
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => JSON.parse(line) as Record<string, unknown>),
    err: err.join(""),
  }
}

const request = (id: number, method: string, params: Record<string, unknown> = {}) => ({
  jsonrpc: "2.0",
  id,
  method,
  params: { _meta: META, ...params },
})

describe("parseMcpArgs", () => {
  it.each([
    [[], { kind: "run" }],
    [["-C", "dir"], { kind: "run", cwd: "dir" }],
    [["--help"], { kind: "help" }],
    [["-V"], { kind: "version" }],
    [["-C"], { kind: "error", message: "-C needs a directory" }],
    [["--json"], { kind: "error", message: "unknown option '--json'" }],
  ])("%j", (argv, expected) => {
    expect(parseMcpArgs(argv)).toEqual(expected)
  })
})

describe("the protocol, modern requests", () => {
  it("answers server/discover with the versions, the tools capability and serverInfo", async () => {
    const { out, code } = await serve([request(1, "server/discover")])
    expect(code).toBe(0)
    expect(out).toEqual([
      {
        jsonrpc: "2.0",
        id: 1,
        result: expect.objectContaining({
          resultType: "complete",
          supportedVersions: [...MODERN_VERSIONS, ...LEGACY_VERSIONS],
          capabilities: { tools: {} },
          _meta: {
            "io.modelcontextprotocol/serverInfo": { name: "repo-contract", version: "9.9.9" },
          },
        }) as unknown,
      },
    ])
  })

  it("lists every tool, each with an object input schema and a valid name", async () => {
    const { out } = await serve([request(1, "tools/list")])
    const tools = (out[0]?.result as { tools: { name: string; inputSchema: { type: string } }[] })
      .tools
    expect(tools.map((tool) => tool.name)).toEqual([
      "run_contract",
      "explain",
      "affected",
      "except",
      "exceptions",
    ])
    for (const tool of tools) {
      expect(tool.name).toMatch(/^[A-Za-z0-9_.-]{1,128}$/)
      expect(tool.inputSchema.type).toBe("object")
    }
  })

  it("rejects an unsupported version with the supported list", async () => {
    const { out } = await serve([
      {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/list",
        params: { _meta: { ...META, "io.modelcontextprotocol/protocolVersion": "1900-01-01" } },
      },
    ])
    expect(out[0]).toEqual({
      jsonrpc: "2.0",
      id: 7,
      error: {
        code: ERRORS.unsupportedVersion,
        message: "Unsupported protocol version",
        data: { supported: [...MODERN_VERSIONS, ...LEGACY_VERSIONS], requested: "1900-01-01" },
      },
    })
  })

  it("rejects a modern request without client capabilities as invalid params", async () => {
    const { out } = await serve([
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
        params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } },
      },
    ])
    expect((out[0]?.error as { code: number }).code).toBe(ERRORS.invalidParams)
  })

  it("rejects a request with no _meta before any initialize", async () => {
    const { out } = await serve([{ jsonrpc: "2.0", id: 3, method: "tools/list" }])
    expect((out[0]?.error as { code: number }).code).toBe(ERRORS.invalidParams)
  })

  it.each([
    ["an unknown method", request(4, "resources/list"), ERRORS.methodNotFound],
    ["an unknown tool", request(5, "tools/call", { name: "rm" }), ERRORS.invalidParams],
    [
      "arguments that are not an object",
      request(6, "tools/call", { name: "explain", arguments: [] }),
      ERRORS.invalidParams,
    ],
  ])("answers %s with its JSON-RPC error", async (_name, message, code) => {
    const { out } = await serve([message])
    expect((out[0]?.error as { code: number }).code).toBe(code)
  })
})

describe("the protocol, legacy clients", () => {
  it("answers initialize with the version asked for when it is supported", async () => {
    const { out } = await serve([
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
    ])
    expect(out[0]).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: expect.objectContaining({
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "repo-contract", version: "9.9.9" },
      }) as unknown,
    })
    // A legacy result carries no modern fields.
    expect(out[1]?.id).toBe(2)
    expect(out[1]?.result).not.toHaveProperty("resultType")
    expect(out).toHaveLength(2)
  })

  it("offers its newest legacy version for one it does not know", async () => {
    const { out } = await serve([
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05" } },
    ])
    expect((out[0]?.result as { protocolVersion: string }).protocolVersion).toBe(LEGACY_VERSIONS[0])
  })
})

describe("the framing", () => {
  it("answers a line that is not JSON with a parse error, and keeps serving", async () => {
    const { out } = await serve(["{not json", request(1, "ping")])
    expect(out).toEqual([
      { jsonrpc: "2.0", id: null, error: { code: ERRORS.parse, message: "Parse error" } },
      { jsonrpc: "2.0", id: 1, result: {} },
    ])
  })

  it.each([
    ["a batch", [request(1, "ping")]],
    ["a wrong jsonrpc", { jsonrpc: "1.0", id: 1, method: "ping" }],
    ["a missing method", { jsonrpc: "2.0", id: 1 }],
  ])("refuses %s as an invalid request", async (_name, message) => {
    const { out } = await serve([message])
    expect((out[0]?.error as { code: number }).code).toBe(ERRORS.invalidRequest)
  })

  it("refuses a line longer than the limit", async () => {
    const { out } = await serve(["x".repeat(MAX_LINE_CHARS + 1)])
    expect((out[0]?.error as { code: number }).code).toBe(ERRORS.invalidRequest)
  })

  it("ignores a response from the client and a blank line", async () => {
    const { out } = await serve([{ jsonrpc: "2.0", id: 9, result: {} }, "   "])
    expect(out).toEqual([])
  })
})

describe("tool calls through the server", () => {
  it("returns a command's JSON as structured content and text", async () => {
    const { tools, calls } = fakeTools({ stdout: '{"schemaVersion":1,"registries":[]}' })
    const { out } = await serve([request(1, "tools/call", { name: "exceptions" })], tools)
    expect(calls[0]).toMatchObject({
      program: SELF.execPath,
      args: [SELF.cli, "exceptions", "--json"],
      options: { cwd: "/repo", shell: false },
    })
    expect(out[0]?.result).toEqual({
      resultType: "complete",
      content: [{ type: "text", text: '{"schemaVersion":1,"registries":[]}' }],
      structuredContent: { schemaVersion: 1, registries: [] },
      isError: false,
      _meta: { "io.modelcontextprotocol/serverInfo": { name: "repo-contract", version: "9.9.9" } },
    })
  })

  it("stops a cancelled call and sends nothing more for it", async () => {
    const { tools, calls } = fakeTools({ stdout: "hold" })
    let release = (): void => undefined
    const hold = new Promise<void>((resolve) => {
      release = resolve
    })
    const served = serve(
      [
        request(1, "tools/call", { name: "explain" }),
        { jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } },
        request(2, "ping"),
      ],
      tools,
      hold,
    )
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(calls[0]?.options.signal.aborted).toBe(true)
    release()
    const { out } = await served
    expect(out.map((message) => message.id)).toEqual([2])
  })

  it("stops every running call when the input ends", async () => {
    const { tools, calls } = fakeTools({ stdout: "hold" })
    const { out, code } = await serve([request(1, "tools/call", { name: "explain" })], tools)
    expect(code).toBe(0)
    expect(calls[0]?.options.signal.aborted).toBe(true)
    expect(out).toEqual([])
  })
})

describe("commandFor", () => {
  it("runs the project's contract script with a fixed argv and a shell only on Windows", () => {
    const output = getRunOutput("t1")
    expect(commandFor("run_contract", {}, SELF, "t1")).toEqual({
      ok: true,
      program: "npm",
      args: ["run", "--silent", "contract", "--", "--format=json", `--output=${output}`],
      shell: "windows",
      timeoutMs: DEFAULT_RUN_MINUTES * 60_000,
      output,
    })
    expect(commandFor("run_contract", { timeoutMinutes: 5 }, SELF)).toMatchObject({
      timeoutMs: 300_000,
    })
  })

  it("gives each run its own output file, so two runs at once never share one", () => {
    const first = commandFor("run_contract", {}, SELF)
    const second = commandFor("run_contract", {}, SELF)
    const pattern = new RegExp(
      `^${RUN_OUTPUT_FOLDER.replaceAll(".", "\\.")}/mcp-run\\.\\d+\\.[0-9a-f]{12}\\.json$`,
    )
    expect(first.ok && first.output).toMatch(pattern)
    expect(second.ok && second.output).toMatch(pattern)
    expect(first.ok && first.output).not.toBe(second.ok && second.output)
  })

  it.each(["../x", "a/b", "", "A B"])("refuses run id %j", (runId) => {
    expect(commandFor("run_contract", {}, SELF, runId)).toEqual({
      ok: false,
      message: "A run id is letters, digits and dots only.",
    })
  })

  it.each([0, 121, 1.5, "5"])("refuses timeoutMinutes %j", (minutes) => {
    expect(commandFor("run_contract", { timeoutMinutes: minutes }, SELF)).toMatchObject({
      ok: false,
    })
  })

  it("passes a base revision to affected after --base", () => {
    expect(commandFor("affected", { base: "origin/main" }, SELF)).toMatchObject({
      args: [SELF.cli, "affected", "--json", "--base", "origin/main"],
    })
    expect(commandFor("affected", {}, SELF)).toMatchObject({
      args: [SELF.cli, "affected", "--json"],
    })
  })

  // Each would read as an option, or is no revision at all.
  it.each(["--output=x", "-C", "", "a b", 5, "x".repeat(300)])("refuses base %j", (base) => {
    expect(commandFor("affected", { base }, SELF)).toMatchObject({ ok: false })
  })

  it("sets each field on an except call, in order", () => {
    expect(
      commandFor(
        "except",
        { id: "dead-code:unused-file:src/a.ts", set: { justification: "Loaded by name." } },
        SELF,
      ),
    ).toMatchObject({
      args: [
        SELF.cli,
        "except",
        "dead-code:unused-file:src/a.ts",
        "--set",
        "justification=Loaded by name.",
        "--json",
      ],
    })
  })

  it.each([
    [{ id: "--dir=/etc" }],
    [{ id: "a b" }],
    [{}],
    [{ id: "x", set: { "--dir": "y" } }],
    [{ id: "x", set: { justification: 5 } }],
    [{ id: "x", set: [] }],
  ])("refuses except arguments %j", (args) => {
    expect(commandFor("except", args, SELF)).toMatchObject({ ok: false })
  })

  it("refuses an argument a tool does not take", () => {
    expect(commandFor("explain", { config: "x.mts" }, SELF)).toEqual({
      ok: false,
      message: "explain takes no argument config.",
    })
  })

  it("names every tool in TOOLS", () => {
    for (const tool of expectNonEmpty(TOOLS, "TOOLS")) {
      const args = tool.name === "except" ? { id: "x" } : {}
      expect(commandFor(tool.name, args, SELF).ok).toBe(true)
    }
    expect(commandFor("nope", {}, SELF)).toEqual({ ok: false, message: "Unknown tool: nope" })
  })
})

describe("callTool", () => {
  const signal = new AbortController().signal
  const context = (tools: Omit<ToolContext, "cwd" | "signal">): ToolContext => ({
    createRunId: () => "t1",
    ...tools,
    cwd: "/repo",
    signal,
  })
  const RUN = {
    evidence: {
      checks: { lint: { status: "completed", exitCode: 1, durationMs: 12, stdout: "long" } },
    },
    verdict: {
      version: 2,
      passed: false,
      checks: {
        lint: {
          outcome: "fail",
          rationale: "2 errors.",
          fix: { command: "npm run lint -- --fix" },
        },
      },
    },
  }

  it("runs the contract, reads its file, removes it, and returns the verdict", async () => {
    const file = `/repo/${getRunOutput("t1")}`
    const { tools, calls, removed, made } = fakeTools(
      { exitCode: 1 },
      { [file]: JSON.stringify(RUN) },
    )
    const result = await callTool("run_contract", {}, context(tools))
    expect(calls[0]?.program).toBe("npm")
    expect(calls[0]?.options.shell).toBe(false)
    expect(made).toEqual(["/repo/node_modules/.cache/repo-contract"])
    expect(removed).toEqual([file, file])
    expect(result).toEqual({
      content: [{ type: "text", text: "[FAIL] lint: 2 errors.\nThe contract failed." }],
      structuredContent: {
        passed: false,
        checks: [
          {
            id: "lint",
            outcome: "fail",
            rationale: "2 errors.",
            fix: { command: "npm run lint -- --fix" },
            status: "completed",
            exitCode: 1,
            durationMs: 12,
          },
        ],
      },
      isError: false,
    })
  })

  it("returns each run its own verdict when two run at once", async () => {
    const files: Record<string, string> = {}
    let ids = 0
    const tools: Omit<ToolContext, "cwd" | "signal"> = {
      ...fakeTools().tools,
      createRunId: () => `r${String((ids += 1))}`,
      readFile: (file) => Promise.resolve(files[file]),
      exec: async (_program, args) => {
        const output = args.find((arg) => arg.startsWith("--output="))?.slice("--output=".length)
        const passed = output?.includes("r1") === true
        // Both runs write before either reads, as two contract scripts at once would.
        files[`/repo/${String(output)}`] = JSON.stringify({
          evidence: { checks: {} },
          verdict: { version: 2, passed, checks: {} },
        })
        await new Promise((resolve) => setTimeout(resolve, 10))
        return { exitCode: passed ? 0 : 1, timedOut: false, stdout: "", stderr: "" }
      },
    }
    const [first, second] = await Promise.all([
      callTool("run_contract", {}, { ...tools, cwd: "/repo", signal }),
      callTool("run_contract", {}, { ...tools, cwd: "/repo", signal }),
    ])
    expect(first.structuredContent).toEqual({ passed: true, checks: [] })
    expect(second.structuredContent).toEqual({ passed: false, checks: [] })
  })

  it("starts npm through a shell on Windows", async () => {
    const { tools, calls } = fakeTools()
    await callTool("run_contract", {}, context({ ...tools, windows: true }))
    expect(calls[0]?.options.shell).toBe(true)
  })

  it.each([
    ["no file", undefined],
    ["a file that is not JSON", "{"],
    ["JSON that is not a run", "{}"],
  ])("reports a contract script that wrote %s as an error result", async (_name, text) => {
    const files: Record<string, string> =
      text === undefined ? {} : { [`/repo/${getRunOutput("t1")}`]: text }
    const { tools } = fakeTools(
      { exitCode: 127, stderr: "npm ERR! missing script: contract\n" },
      files,
    )
    const result = await callTool("run_contract", {}, context(tools))
    expect(result.isError).toBe(true)
    expect(result.content[0]?.text).toContain('a "contract" script')
    expect(result.content[0]?.text).toContain("missing script: contract")
  })

  it("removes the output file of a run stopped at its time limit", async () => {
    const { tools, removed } = fakeTools({ timedOut: true, exitCode: null })
    await callTool("run_contract", { timeoutMinutes: 2 }, context(tools))
    const file = `/repo/${getRunOutput("t1")}`
    expect(removed).toEqual([file, file])
  })

  it("reports a run stopped at its time limit", async () => {
    const { tools } = fakeTools({ timedOut: true, exitCode: null })
    const result = await callTool("run_contract", { timeoutMinutes: 2 }, context(tools))
    expect(result).toEqual({
      content: [{ type: "text", text: "run_contract was stopped after 2 minutes." }],
      isError: true,
    })
  })

  it("returns a refused argument as an error result without running anything", async () => {
    const { tools, calls } = fakeTools()
    const result = await callTool("affected", { base: "-x" }, context(tools))
    expect(result.isError).toBe(true)
    expect(calls).toEqual([])
  })

  it("treats except's exit 1 with JSON as its answer, not a failure", async () => {
    const { tools } = fakeTools({
      exitCode: 1,
      stdout: '{"complete":false,"missing":["ruleBroken"]}',
    })
    const result = await callTool("except", { id: "x" }, context(tools))
    expect(result.isError).toBe(false)
    expect(result.structuredContent).toEqual({ complete: false, missing: ["ruleBroken"] })
  })

  it("reports a command that failed with its output", async () => {
    const { tools } = fakeTools({ exitCode: 1, stdout: "", stderr: "cannot load the config\n" })
    const result = await callTool("explain", {}, context(tools))
    expect(result).toEqual({
      content: [{ type: "text", text: "cannot load the config" }],
      isError: true,
    })
  })

  it("names the exit code when a command printed nothing", async () => {
    const { tools } = fakeTools({ exitCode: 2 })
    const result = await callTool("explain", {}, context(tools))
    expect(result.content[0]?.text).toBe("explain exited 2.")
  })
})

describe("summarizeRun", () => {
  it.each([null, {}, { verdict: {} }, { verdict: { checks: [] } }])(
    "returns undefined for %j",
    (value) => {
      expect(summarizeRun(value)).toBeUndefined()
    },
  )

  it("keeps a check that has no evidence", () => {
    expect(summarizeRun({ verdict: { passed: true, checks: { a: { outcome: "pass" } } } })).toEqual(
      {
        passed: true,
        checks: [{ id: "a", outcome: "pass" }],
      },
    )
  })
})

describe("runMcp's own options", () => {
  const run = (argv: string[]) => {
    const out: string[] = []
    const err: string[] = []
    return runMcp({
      argv,
      cwd: "/repo",
      version: "9.9.9",
      openLines: () => {
        throw new Error("input opened")
      },
      stdout: (text: string) => out.push(text),
      stderr: (text: string) => err.push(text),
      checkDirectory: () => Promise.resolve("the directory /nope does not exist"),
      tools: fakeTools().tools,
    }).then((code) => ({ code, out: out.join(""), err: err.join("") }))
  }

  it("prints its usage and its version without opening the input", async () => {
    expect((await run(["--help"])).out).toContain("Usage: repo-contract mcp")
    expect(await run(["-V"])).toEqual({ code: 0, out: "9.9.9\n", err: "" })
  })

  it("exits 2 for a usage error and 1 for a folder it cannot use", async () => {
    expect((await run(["--nope"])).code).toBe(2)
    expect(await run(["-C", "nope"])).toEqual({
      code: 1,
      out: "",
      err: "repo-contract mcp: the directory /nope does not exist\n",
    })
  })
})
