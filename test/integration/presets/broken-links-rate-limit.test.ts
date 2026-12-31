import { spawn } from "node:child_process"
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { defineRepoContract, runRepoContract } from "../../../src/index.js"
import { createBrokenLinksCheck } from "../../../src/presets/broken-links.js"
import type { CheckDefinitionConfig, PolicyResult } from "../../../src/types.js"

/**
 * The real linkinator against a local server that rate-limits. `/flaky` answers HTTP 429 twice and then 200;
 * `/always` answers 429 every time. linkinator 8.1.0 retries a 429 under `--retry-errors`
 * (build/src/index.js:420-422), which `maxRateLimited` turns on: if an upgrade drops that, the flaky link fails.
 */
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
const PATH = `${path.join(repo, "node_modules", ".bin")}${path.delimiter}${process.env.PATH ?? ""}`
const root = mkdtempSync(path.join(tmpdir(), "rc-429-"))
const hits = new Map<string, number>()
let server: Server
let origin = ""

beforeAll(async () => {
  server = createServer((request, response) => {
    const url = request.url ?? "/"
    const count = (hits.get(url) ?? 0) + 1
    hits.set(url, count)
    const limited = url === "/always" || (url === "/flaky" && count <= 2)
    response.writeHead(limited ? 429 : 200, { "content-type": "text/html" })
    response.end(limited ? "slow down" : "<!doctype html><title>ok</title>")
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`
})

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve))
  rmSync(root, { recursive: true, force: true })
})

/** Writes a README linking to `target` on the local server and judges it with the real linkinator. */
async function judge(target: string, check: CheckDefinitionConfig): Promise<PolicyResult> {
  hits.clear()
  const dir = mkdtempSync(path.join(root, "p-"))
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "x" }))
  writeFileSync(path.join(dir, "README.md"), `# x\n\n[page](${origin}${target})\n`)
  symlinkSync(path.join(repo, "node_modules"), path.join(dir, "node_modules"), "junction")
  const result = await runRepoContract(
    defineRepoContract({ spawn, env: { PATH }, checks: { check: { ...check, cwd: dir } } }),
  )
  return result.verdict.checks.check
}

describe("createBrokenLinksCheck and HTTP 429, with the real linkinator", () => {
  it("retries a 429 under maxRateLimited 0, so a limit that clears passes", async () => {
    const verdict = await judge(
      "/flaky",
      createBrokenLinksCheck({ start: "README.md", maxRateLimited: 0 }),
    )
    expect(verdict.outcome).toBe("pass")
    expect(verdict.counts).toMatchObject({ rateLimited: 0, broken: 0 })
  }, 120_000)

  it("warns, never passes, on a link that stays rate-limited, and does not retry by default", async () => {
    const verdict = await judge("/always", createBrokenLinksCheck({ start: "README.md" }))
    expect(verdict.outcome).toBe("warn")
    expect(verdict.counts).toMatchObject({ rateLimited: 1, broken: 0 })
    expect(verdict.rationale).toContain("1 not verified (rate-limited)")
  }, 120_000)

  it("fails a link that stays rate-limited under maxRateLimited 0, after three retries", async () => {
    // linkinator may try HEAD before GET, so the requests of one attempt are measured, not assumed.
    await judge("/always", createBrokenLinksCheck({ start: "README.md" }))
    const requestsPerAttempt = hits.get("/always") ?? 0
    expect(requestsPerAttempt).toBeGreaterThan(0)
    const verdict = await judge(
      "/always",
      createBrokenLinksCheck({ start: "README.md", maxRateLimited: 0 }),
    )
    expect(verdict.outcome).toBe("fail")
    expect(verdict.counts).toMatchObject({ rateLimited: 1 })
    // One attempt and three retries.
    expect(hits.get("/always")).toBe(4 * requestsPerAttempt)
  }, 120_000)
})
