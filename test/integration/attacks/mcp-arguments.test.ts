/**
 * Threat model row 7 (SECURITY.md, MCP client, elevation). The attacker drives the agent and knows each tool
 * builds one fixed command: they put an option where a value goes, so the CLI reads it as a flag. The promise:
 * each tool starts one fixed command with no shell (npm's own on Windows aside), and an argument that could read
 * as an option is refused.
 */
import { describe, expect, it } from "vitest"
import { commandFor } from "../../../bin/mcp-cli.mjs"

const self = { execPath: process.execPath, cli: "/pkg/bin/repo-contract.mjs" }

describe("attack: hostile MCP tool arguments", () => {
  it.each<[string, Record<string, unknown>]>([
    ["affected", { base: "--output=/etc/passwd" }],
    ["affected", { base: "-C/" }],
    ["affected", { base: "main; rm -rf /" }],
    ["affected", { base: "$(id)" }],
    ["affected", { base: "a b" }],
    ["except", { id: "--set" }],
    ["except", { id: "-C" }],
    ["except", { id: "a b" }],
    ["except", { id: "x", set: { "--json": "a" } }],
    ["except", { id: "x", set: { justification: 1 } }],
    ["explain", { file: "/etc/passwd" }],
    ["run_contract", { timeoutMinutes: 100_000 }],
    ["run_contract", { script: "rm -rf /" }],
    // Named after Object.prototype members: unknown arguments, not inherited methods that read as declared.
    ...["toString", "constructor", "valueOf", "hasOwnProperty", "__proto__", "then", "toJSON"].map(
      (key): [string, Record<string, unknown>] => [
        "run_contract",
        Object.fromEntries([[key, "x"]]),
      ],
    ),
  ])("refuses %s with %j", (name, args) => {
    expect(commandFor(name, args, self).ok).toBe(false)
  })

  it("passes a value with shell syntax to except as one argument, never through a shell", () => {
    const built = commandFor(
      "except",
      { id: "x", set: { justification: "a; $(id) `id` | x" } },
      self,
    )
    expect(built).toMatchObject({ ok: true, shell: false })
    expect(built.ok && built.args).toContain("justification=a; $(id) `id` | x")
  })

  it("never asks for a shell except npm's own on Windows", () => {
    for (const [name, args] of [
      ["explain", {}],
      ["exceptions", {}],
      ["affected", { base: "origin/main" }],
      ["except", { id: "x" }],
    ] as const) {
      expect(commandFor(name, args, self)).toMatchObject({ ok: true, shell: false })
    }
    expect(commandFor("run_contract", {}, self)).toMatchObject({ ok: true, shell: "windows" })
  })
})
