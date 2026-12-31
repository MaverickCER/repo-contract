import { spawn } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { requireBuilt } from "../../helpers/dist-built.js"

// The real `repo-contract mcp` over stdio, driven as a client would: one JSON message per line.
const root = path.resolve(__dirname, "../../..")
const bin = path.join(root, "bin", "repo-contract.mjs")
const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {},
}

let dir: string | undefined
afterEach(() => {
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
})

/**
 * Sends each request, waits for an answer to every id, then closes stdin.
 * @param cwd - the project the server serves.
 * @param requests - the requests, each with an id.
 * @returns each answer by id, and the server's exit code.
 */
function exchange(
  cwd: string,
  requests: readonly { id: number; method: string; params?: object }[],
): Promise<{ answers: Map<number, Record<string, unknown>>; code: number | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [bin, "mcp"], { cwd, stdio: ["pipe", "pipe", "pipe"] })
    const answers = new Map<number, Record<string, unknown>>()
    let buffer = ""
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      buffer += chunk
      for (let end = buffer.indexOf("\n"); end !== -1; end = buffer.indexOf("\n")) {
        const message = JSON.parse(buffer.slice(0, end)) as Record<string, unknown>
        buffer = buffer.slice(end + 1)
        answers.set(message.id as number, message)
        if (answers.size === requests.length) child.stdin.end()
      }
    })
    child.on("error", reject)
    child.on("close", (code) => {
      resolve({ answers, code })
    })
    for (const request of requests) {
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...request })}\n`)
    }
  })
}

describe("repo-contract mcp over stdio", () => {
  requireBuilt(["helpers.js"])
  it("discovers, lists its tools, and runs a read-only tool", async () => {
    dir = mkdtempSync(path.join(tmpdir(), "rc-mcp-"))
    const { answers, code } = await exchange(dir, [
      { id: 1, method: "server/discover", params: { _meta: META } },
      { id: 2, method: "tools/list", params: { _meta: META } },
      { id: 3, method: "tools/call", params: { _meta: META, name: "exceptions", arguments: {} } },
    ])
    expect(code).toBe(0)
    expect(answers.get(1)?.result).toMatchObject({
      resultType: "complete",
      capabilities: { tools: {} },
    })
    expect((answers.get(2)?.result as { tools: unknown[] }).tools).toHaveLength(5)
    expect(answers.get(3)?.result).toMatchObject({
      isError: false,
      structuredContent: { schemaVersion: 1 },
    })
  })

  it("runs the project's contract script and returns its verdict", async () => {
    dir = mkdtempSync(path.join(tmpdir(), "rc-mcp-run-"))
    // A stand-in runner: writes a run to the --output path it is given, as scripts/contract.mjs does.
    writeFileSync(
      path.join(dir, "contract.mjs"),
      [
        'import { writeFileSync } from "node:fs"',
        'const output = process.argv.find((arg) => arg.startsWith("--output="))?.slice(9)',
        'const run = { evidence: { checks: { lint: { status: "completed", exitCode: 0 } } }, verdict: { version: 2, passed: true, checks: { lint: { outcome: "pass", rationale: "Clean." }, commits: { outcome: "pass", skipped: true, rationale: "Off." } } } }',
        "writeFileSync(output, JSON.stringify(run))",
      ].join("\n"),
    )
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "p", private: true, scripts: { contract: "node contract.mjs" } }),
    )
    const { answers } = await exchange(dir, [
      { id: 1, method: "tools/call", params: { _meta: META, name: "run_contract", arguments: {} } },
    ])
    expect(answers.get(1)?.result).toMatchObject({
      isError: false,
      content: [
        { type: "text", text: "[PASS] lint: Clean.\n[SKIP] commits: Off.\nThe contract passed." },
      ],
      structuredContent: {
        passed: true,
        checks: [
          { id: "lint", outcome: "pass", exitCode: 0 },
          { id: "commits", outcome: "pass", skipped: true },
        ],
      },
    })
  }, 60_000)
})
