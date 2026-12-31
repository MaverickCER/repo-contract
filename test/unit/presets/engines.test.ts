import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { createEnginesCheck } from "../../../src/presets/engines.js"
import { fakeCheckEvidence, fakeContext } from "./fixtures.js"

const root = mkdtempSync(path.join(tmpdir(), "engines-"))
afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

let counter = 0
function scan(
  files: Record<string, string>,
  options: Parameters<typeof createEnginesCheck>[0] = {},
): { findings: string[]; summary: string } {
  const cwd = path.join(root, `case-${String(counter++)}`)
  mkdirSync(cwd)
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(cwd, name), content)
  const argv = createEnginesCheck(options).run as readonly string[]
  const run = spawnSync(argv[0]!, argv.slice(1), { cwd, encoding: "utf8" })
  expect(run.stderr).toBe("")
  expect(run.status).toBe(0)
  return JSON.parse(run.stdout) as { findings: string[]; summary: string }
}
const pkg = (node: string | undefined) =>
  JSON.stringify({ name: "x", engines: node === undefined ? {} : { node } })
const NO_ENGINES = "package.json has no engines.node. Set it to the Node range you support."
const NO_PKG = "package.json is missing or is not valid JSON."

describe("engines preset: options", () => {
  it("runs node -e with the matrix as JSON, empty by default", () => {
    const [command, flag, source, json] = createEnginesCheck().run as readonly string[]
    expect([command, flag, typeof source]).toEqual(["node", "-e", "string"])
    expect(JSON.parse(json!)).toEqual({ matrix: [] })
    expect(
      JSON.parse((createEnginesCheck({ matrix: [20, 22] }).run as readonly string[])[3]!),
    ).toEqual({
      matrix: [20, 22],
    })
    expect(createEnginesCheck().output).toEqual({ format: "json" })
  })

  it.each([null, [], "x"])("rejects options that are not an object: %j", (bad) => {
    expect(() => createEnginesCheck(bad as never)).toThrow(
      /createEnginesCheck: options must be an object/,
    )
  })

  it.each([["20"], [[20.5]], [[0]], [[-1]], [["20"]], [[null]]])("rejects matrix %j", (bad) => {
    expect(() => createEnginesCheck({ matrix: bad as never })).toThrow(RangeError)
    expect(() => createEnginesCheck({ matrix: bad as never })).toThrow(
      /createEnginesCheck: matrix must be a list of Node major versions/,
    )
  })
})

describe("engines preset: the real script", () => {
  it("passes when engines.node, .nvmrc and the matrix agree", () => {
    const report = scan(
      { "package.json": pkg(">=20"), ".nvmrc": "v22.1.0\n" },
      { matrix: [20, 22] },
    )
    expect(report).toEqual({
      findings: [],
      summary: 'engines.node ">=20" admits .nvmrc (22) and the matrix (20, 22).',
    })
  })

  it("passes with only engines.node when nothing else is present", () => {
    const report = scan({ "package.json": pkg("^20.0.0") })
    expect(report).toEqual({
      findings: [],
      summary: 'engines.node "^20.0.0" has no .nvmrc, .node-version or matrix to compare with.',
    })
  })

  it("fails when package.json has no engines.node", () => {
    expect(scan({ "package.json": pkg(undefined) }).findings).toEqual([NO_ENGINES])
    expect(scan({ "package.json": JSON.stringify({ engines: { node: 20 } }) }).findings).toEqual([
      NO_ENGINES,
    ])
    expect(scan({ "package.json": "{}" }).findings).toEqual([NO_ENGINES])
  })

  it("fails when package.json is missing or invalid", () => {
    expect(scan({}).findings).toEqual([NO_PKG])
    expect(scan({ "package.json": "[" }).findings).toEqual([NO_PKG])
    expect(scan({ "package.json": "null" }).findings).toEqual([NO_PKG])
  })

  it("names both values on an .nvmrc mismatch", () => {
    const report = scan({ "package.json": pkg("^20.0.0"), ".nvmrc": "18\n" })
    expect(report.findings).toEqual([
      '.nvmrc says Node 18, but engines.node is "^20.0.0". Make them agree.',
    ])
  })

  it("reads .node-version when .nvmrc is absent, and .nvmrc first when both exist", () => {
    expect(scan({ "package.json": pkg("^20"), ".node-version": "18.1.0" }).findings).toEqual([
      '.node-version says Node 18, but engines.node is "^20". Make them agree.',
    ])
    const both = scan({ "package.json": pkg("^20"), ".nvmrc": "20", ".node-version": "18" })
    expect(both.findings).toEqual([])
    expect(both.summary).toContain(".nvmrc (20)")
  })

  it("fails on a version file with no Node major, such as an alias", () => {
    expect(scan({ "package.json": pkg("^20"), ".nvmrc": "lts/*\n" }).findings).toEqual([
      '.nvmrc says "lts/*", which has no Node major to compare. Pin a version such as 20.',
    ])
  })

  it("names both values on a matrix mismatch, one finding per major", () => {
    const report = scan({ "package.json": pkg(">=20 <23") }, { matrix: [18, 20, 24] })
    expect(report.findings).toEqual([
      'matrix lists Node 18, but engines.node is ">=20 <23". Make them agree.',
      'matrix lists Node 24, but engines.node is ">=20 <23". Make them agree.',
    ])
  })

  it.each([
    [">=20", [20, 22], []],
    [">=20", [18], [18]],
    [">20", [20, 21], [20]],
    [">20.5", [20], []],
    [">=20.5.1", [20], []],
    [">=21", [20], [20]],
    ["<20", [19, 20], [20]],
    ["<20.5", [20], []],
    ["<=20", [20], []],
    ["<=20.2.1", [20], []],
    ["<=19", [20], [20]],
    ["=20", [20, 21], [21]],
    ["20", [20, 21], [21]],
    ["20.x", [20, 21], [21]],
    ["20.5", [20, 21], [21]],
    ["20.5.1", [20, 21], [21]],
    ["*", [1, 99], []],
    ["^20.5.1", [20, 21], [21]],
    ["~20.5.1", [20, 21], [21]],
    ["~20.5", [20, 21], [21]],
    ["~20", [20, 21], [21]],
    ["^20", [20, 21], [21]],
    ["^20 || ^22", [20, 21, 22], [21]],
    ["20 - 22", [19, 20, 22, 23], [19, 23]],
    [">= 20 < 22", [20, 21, 22], [22]],
    ["v20", [20, 21], [21]],
  ])("engines.node %j with matrix %j flags %j", (range, matrix, flagged) => {
    const report = scan({ "package.json": pkg(range) }, { matrix })
    const named = report.findings.map((f) => Number(/Node (\d+)/.exec(f)![1]))
    expect(named).toEqual(flagged)
  })

  it("does not accept a range it cannot read", () => {
    const report = scan({ "package.json": pkg("latest") }, { matrix: [20] })
    expect(report.findings).toEqual([
      'matrix lists Node 20, but engines.node is "latest". Make them agree.',
    ])
  })
})

describe("engines preset: policy", () => {
  const evidence = (value: unknown) =>
    fakeContext(fakeCheckEvidence({ output: { format: "json", success: true, value } }))

  it("passes with the summary", async () => {
    expect(await createEnginesCheck().policy(evidence({ findings: [], summary: "fine" }))).toEqual({
      outcome: "pass",
      rationale: "fine",
    })
  })

  it("fails with a fix that shows the current engines.node", async () => {
    const result = await createEnginesCheck().policy(evidence({ findings: ["a"], summary: "s" }))
    expect(result).toEqual({
      outcome: "fail",
      rationale: "1 Node version mismatch(es):\n- a",
      fix: { command: "npm pkg get engines.node" },
    })
  })
})
