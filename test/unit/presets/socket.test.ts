import { describe, expect, it } from "vitest"
import { createSocketCheck } from "../../../src/presets/socket.js"
import {
  createAssignedMembers,
  runWithPollutedPrototype,
} from "../../helpers/polluted-prototype.js"
import type { PolicyResult } from "../../../src/types.js"
import { enoentEvidence, fakeCheckEvidence, fakeContext } from "./fixtures.js"

// The shape @socketsecurity/cli 1.26.0 prints (dist/cli.js sha256 20f7d6f5...: toJsonReport, and
// the leaf from createLeaf): Dev/_briefs/program-v010/assurance/rc-socket-ci-report-2026-12-24.md.
const leaf = (type: string) => ({
  type,
  policy: "error",
  url: "https://socket.dev/npm/package/left-pad/overview/1.0.0",
  manifest: ["package-lock.json"],
})
const report = (healthy: unknown, alerts: unknown = {}) => ({
  ok: true,
  data: {
    includeLicensePolicy: false,
    healthy,
    orgSlug: "acme",
    scanId: "scan-1",
    options: { fold: "none", reportLevel: "error" },
    alerts,
  },
})

/**
 * @param value - what `socket ci --json` printed, parsed.
 * @param stderr - what it printed on stderr.
 * @returns the preset's verdict.
 */
async function verdict(value: unknown, stderr = ""): Promise<PolicyResult> {
  return createSocketCheck().policy(
    fakeContext(fakeCheckEvidence({ stderr, output: { format: "json", success: true, value } })),
  )
}

describe("createSocketCheck", () => {
  it("runs socket ci --json and parses stdout as JSON", () => {
    const check = createSocketCheck()
    expect(check.run).toEqual(["socket", "ci", "--json"])
    expect(check.output).toEqual({ format: "json" })
  })

  it("passes a healthy report", async () => {
    expect(await verdict(report(true))).toEqual({
      outcome: "pass",
      rationale: "Socket reported no alert that your organization's policy blocks.",
    })
  })

  it("passes a healthy report with no alerts key", async () => {
    expect((await verdict({ ok: true, data: { healthy: true } })).outcome).toBe("pass")
  })

  it("fails an unhealthy report and lists each alert with its path and page", async () => {
    // Unfolded, the last key is "<type> at <start>:<end>" (cli.js addAlert).
    const alerts = {
      npm: {
        "left-pad": { "1.0.0": { "package-lock.json": { "malware at 0:0": leaf("malware") } } },
      },
    }
    expect(await verdict(report(false, alerts))).toMatchObject({
      outcome: "fail",
      rationale: [
        "Socket reported 1 alert(s) that your organization's policy blocks:",
        "- npm > left-pad > 1.0.0 > package-lock.json > malware at 0:0 (https://socket.dev/npm/package/left-pad/overview/1.0.0)",
      ].join("\n"),
    })
  })

  it("names the type of an alert a fold cut above its own key", async () => {
    const result = await verdict(report(false, { npm: { "left-pad": leaf("criticalCVE") } }))
    expect(result.rationale).toContain("- npm > left-pad > criticalCVE (https://")
  })

  it("does not repeat the type when the last key is the type itself", async () => {
    const result = await verdict(
      report(false, { npm: { "left-pad": { malware: leaf("malware") } } }),
    )
    expect(result.rationale).toContain("- npm > left-pad > malware (https://")
    expect(result.rationale).not.toContain("malware > malware")
  })

  it("lists the first 20 alerts and counts the rest", async () => {
    const many = Object.fromEntries(
      Array.from({ length: 23 }, (_, index) => [`p${String(index)}`, leaf("malware")]),
    )
    const result = await verdict(report(false, { npm: many }))
    expect(result.rationale.split("\n")).toHaveLength(22)
    expect(result.rationale).toContain("...and 3 more.")
  })

  it("lists exactly 20 alerts without a count", async () => {
    const many = Object.fromEntries(
      Array.from({ length: 20 }, (_, index) => [`p${String(index)}`, leaf("malware")]),
    )
    const result = await verdict(report(false, { npm: many }))
    expect(result.rationale.split("\n")).toHaveLength(21)
    expect(result.rationale).not.toContain("more.")
  })

  it.each([
    ["a list inside the tree", { npm: ["not", "a", "tree"] }],
    ["text inside the tree", { npm: "x" }],
    ["a leaf without a url", { npm: { "left-pad": { type: "malware", policy: "error" } } }],
  ])("fails a tree it cannot read: %s", async (_label, alerts) => {
    expect((await verdict(report(false, alerts))).rationale).toBe(
      "socket ci --json printed an alerts tree this preset cannot read.",
    )
  })

  it.each([
    ["no data", { ok: true }],
    ["a healthy that is text", report("true")],
    ["no ok", { data: { healthy: true } }],
    ["text", "nope"],
    ["a list", [{ ok: true, data: { healthy: true } }]],
  ])("fails a report with %s", async (_label, value) => {
    expect(await verdict(value)).toMatchObject({
      outcome: "fail",
      rationale:
        'socket ci --json printed a report without "ok": true and a boolean "data.healthy".',
    })
  })

  it("takes no healthy flag from a polluted Object.prototype", async () => {
    const outcome = await runWithPollutedPrototype(
      createAssignedMembers({ healthy: true }),
      async () => await verdict({ ok: true, data: {} }),
    )
    expect(outcome).toMatchObject({ ok: true, value: { outcome: "fail" } })
  })

  it("warns, never passes, when no API token is set, naming the variable the CLI reads first", async () => {
    // The envelope setupSdk returns without a token (dist/utils.js).
    const result = await verdict({
      ok: false,
      message: "Auth Error",
      cause: "You need to provide an API token. Run `socket login` first.",
    })
    expect(result).toEqual({
      outcome: "warn",
      rationale:
        "Socket did not scan, so nothing is known: You need to provide an API token. Run `socket login` first. Set SOCKET_CLI_API_TOKEN for this check, or remove it.",
    })
  })

  it("warns on an auth error without a cause", async () => {
    expect((await verdict({ ok: false, message: "Auth Error" })).rationale).toContain(
      "nothing is known: no API token. Set SOCKET_CLI_API_TOKEN",
    )
  })

  it.each([
    [
      "a network code on stderr",
      { ok: false, message: "fetch failed" },
      "Error: getaddrinfo ENOTFOUND api.socket.dev",
    ],
    ["a network message", { ok: false, message: "Network unreachable" }, ""],
    ["a network cause", { ok: false, message: "Request failed", cause: "could not connect" }, ""],
  ])("warns when the Socket API cannot be reached: %s", async (_label, value, stderr) => {
    const result = await verdict(value, stderr)
    expect(result.outcome).toBe("warn")
    expect(result.rationale).toContain("Run the check again when the network is back.")
  })

  it("fails any other failure, with Socket's message and cause", async () => {
    expect(
      await verdict({ ok: false, message: "Quota exceeded", cause: "plan limit" }),
    ).toMatchObject({
      outcome: "fail",
      rationale: "Socket reported a failure: Quota exceeded (plan limit).",
    })
    expect(await verdict({ ok: false })).toMatchObject({
      outcome: "fail",
      rationale: "Socket reported a failure: no message.",
    })
  })

  it.each([
    ["a healthy report after exit 70", { ok: true, data: { healthy: true } }, 70],
    ["a healthy report after exit 1", { ok: true, data: { healthy: true } }, 1],
  ])("fails %s: only a finished run passes", async (_label, value, exitCode) => {
    const result = await createSocketCheck().policy(
      fakeContext(
        fakeCheckEvidence({ exitCode, output: { format: "json", success: true, value } }),
      ),
    )
    expect(result.outcome).toBe("fail")
  })

  it("keeps the auth warning whatever code the failed run exited with", async () => {
    const result = await createSocketCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          exitCode: 3,
          output: { format: "json", success: true, value: { ok: false, message: "Auth Error" } },
        }),
      ),
    )
    expect(result.outcome).toBe("warn")
  })

  it("fails with the install command when the socket CLI is missing", async () => {
    const result = await createSocketCheck().policy(fakeContext(enoentEvidence("socket")))
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("`@socketsecurity/cli`")
  })

  it("fails output that is not JSON", async () => {
    const result = fakeCheckEvidence({
      stdout: "oops",
      output: { format: "json", success: false, error: "Unexpected token" },
    })
    expect((await createSocketCheck().policy(fakeContext(result))).rationale).toBe(
      "socket ci --json printed output that is not JSON.",
    )
  })

  it("names the timeout when the scan did not finish", async () => {
    const result = await createSocketCheck().policy(
      fakeContext(fakeCheckEvidence({ status: "timed_out", exitCode: null })),
    )
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("did not finish")
  })
})
