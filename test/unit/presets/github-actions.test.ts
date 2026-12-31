import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { checkCommand } from "../../helpers/check-command.js"
import { createGithubActionsCheck } from "../../../src/presets/github-actions.js"
import type { GitHubActionsOptions } from "../../../src/presets/github-actions.js"
import { HARDENING_DOCS } from "../../../src/presets/rules/github-actions-evidence.js"
import type { CheckEvidence } from "../../../src/types.js"
import { fakeCheckEvidence, fakeContext } from "./fixtures.js"

const SHA = "a".repeat(40)
const root = mkdtempSync(path.join(tmpdir(), "gha-preset-"))
afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})
let counter = 0

/** Writes the workflows into a fresh folder and runs the scanner there, with no PATH so no tool is found. */
function scan(
  workflows: Record<string, string>,
  options: GitHubActionsOptions = {},
  env: NodeJS.ProcessEnv = { PATH: "" },
): { ok: boolean; findings: Record<string, unknown>[]; [key: string]: unknown } {
  counter += 1
  const cwd = path.join(root, `case-${String(counter)}`)
  mkdirSync(path.join(cwd, ".github/workflows"), { recursive: true })
  for (const [name, text] of Object.entries(workflows)) {
    writeFileSync(path.join(cwd, ".github/workflows", name), text)
  }
  const args = createGithubActionsCheck({ actionlint: "off", zizmor: "off", ...options })
    .run as string[]
  const spawned = spawnSync(...checkCommand(args), { cwd, encoding: "utf8", env })
  expect(spawned.status).toBe(0)
  return JSON.parse(spawned.stdout) as {
    ok: boolean
    findings: Record<string, unknown>[]
    [key: string]: unknown
  }
}

const CLEAN = `name: ci
on:
  pull_request:
permissions:
  contents: read
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@${SHA} # v4
      - uses: ./.github/actions/local
      - uses: docker://alpine@sha256:${"b".repeat(64)}
      - run: echo hi
`

const kinds = (report: { findings: Record<string, unknown>[] }): unknown[] =>
  report.findings.map((finding) => finding.kind)

describe("createGithubActionsCheck scanner: pinning", () => {
  it("passes pinned, local and digest-pinned actions", () => {
    expect(scan({ "ci.yml": CLEAN })).toEqual({
      ok: true,
      filesScanned: 1,
      findings: [],
      skipped: [],
    })
  })

  it("flags a tag, a branch, a short SHA and an unpinned docker image, at their line", () => {
    const report = scan({
      "ci.yml": `permissions: read-all
jobs:
  a:
    steps:
      - uses: actions/checkout@v4
      - uses: owner/repo@main
      - uses: owner/repo@${"c".repeat(39)}
      - uses: docker://alpine:3
      - uses: "owner/quoted@v1"
        with:
          x: 1
`,
    })
    expect(report.findings.map((f) => [f.kind, f.line, f.uses])).toEqual([
      ["unpinned-action", 5, "actions/checkout@v4"],
      ["unpinned-action", 6, "owner/repo@main"],
      ["unpinned-action", 7, `owner/repo@${"c".repeat(39)}`],
      ["unpinned-action", 8, "docker://alpine:3"],
      ["unpinned-action", 9, "owner/quoted@v1"],
    ])
  })

  it("flags a SHA followed by more than 40 hex characters", () => {
    const report = scan({
      "ci.yml": `permissions: read-all\njobs:\n  a:\n    steps:\n      - uses: o/r@${"d".repeat(41)}\n`,
    })
    expect(kinds(report)).toEqual(["unpinned-action"])
  })

  it("skips the rule when pinned is false", () => {
    const text = "permissions: read-all\njobs:\n  a:\n    steps:\n      - uses: o/r@v1\n"
    expect(scan({ "ci.yml": text }, { pinned: false }).findings).toEqual([])
  })

  it("scans .yaml files and ignores other files", () => {
    const text = "permissions: read-all\njobs:\n  a:\n    steps:\n      - uses: o/r@v1\n"
    const report = scan({ "a.yaml": text, "b.txt": text })
    expect(report.filesScanned).toBe(1)
    expect(report.findings).toHaveLength(1)
  })

  it("reports no files for a missing folder", () => {
    const args = createGithubActionsCheck({ dirs: ["nowhere"], actionlint: "off", zizmor: "off" })
      .run as string[]
    const spawned = spawnSync(...checkCommand(args), { cwd: root, encoding: "utf8" })
    expect(JSON.parse(spawned.stdout)).toEqual({
      ok: true,
      filesScanned: 0,
      findings: [],
      skipped: [],
    })
  })
})

describe("createGithubActionsCheck scanner: permissions", () => {
  const job = (extra: string): string =>
    `on: push\njobs:\n  build:\n    runs-on: x\n${extra}  other:\n    runs-on: y\n    permissions:\n      contents: read\n`

  it("flags a job with no permissions when the workflow sets none, naming the job", () => {
    const report = scan({ "ci.yml": job("") })
    expect(report.findings).toHaveLength(1)
    expect(report.findings[0]).toMatchObject({ kind: "missing-permissions", line: 3 })
    expect(report.findings[0]?.message).toContain("Job build has no permissions")
  })

  it("accepts a job-level block on every job", () => {
    expect(scan({ "ci.yml": job("    permissions:\n      contents: read\n") }).findings).toEqual([])
  })

  it("accepts a top-level block and does not look at jobs", () => {
    expect(
      scan({ "ci.yml": `permissions:\n  contents: read\njobs:\n  a:\n    runs-on: x\n` }).findings,
    ).toEqual([])
  })

  it("does not count a deeper permissions key as the job's", () => {
    const text = "on: push\njobs:\n  a:\n    steps:\n      - with:\n          permissions: x\n"
    expect(kinds(scan({ "ci.yml": text }))).toEqual(["missing-permissions"])
  })

  it("flags write-all wherever it is", () => {
    const report = scan({ "ci.yml": "permissions: write-all\njobs:\n  a:\n    runs-on: x\n" })
    expect(report.findings).toMatchObject([{ kind: "write-all-permissions", line: 1 }])
  })

  it("skips both rules when permissions is false", () => {
    const text = "permissions: write-all\njobs:\n  a:\n    runs-on: x\n"
    expect(scan({ "ci.yml": text }, { permissions: false }).findings).toEqual([])
  })

  it("ignores a workflow with no jobs block", () => {
    expect(scan({ "ci.yml": "on: push\n" }).findings).toEqual([])
  })

  it("ends the jobs block at the next top-level key", () => {
    const text =
      "on: push\njobs:\n  a:\n    permissions: read-all\n    runs-on: x\nenv:\n  b:\n    c: 1\n"
    expect(scan({ "ci.yml": text }).findings).toEqual([])
  })
})

describe("createGithubActionsCheck scanner: pull_request_target", () => {
  const workflow = (
    trigger: string,
    ref: string,
    order: "uses-first" | "ref-first" = "uses-first",
  ): string =>
    `${trigger}\npermissions: read-all\njobs:\n  a:\n    steps:\n      - name: x\n${order === "uses-first" ? `        uses: actions/checkout@${SHA}\n        with:\n${ref}` : `        with:\n${ref}        uses: actions/checkout@${SHA}\n`}      - run: echo done\n`

  it("flags a head checkout in each trigger spelling", () => {
    const ref = "          ref: ${{ github.event.pull_request.head.sha }}\n"
    for (const trigger of [
      "on:\n  pull_request_target:\n    types: [opened]",
      "on: pull_request_target",
      "on: [push, pull_request_target]",
      "on:\n  - pull_request_target",
    ]) {
      expect(kinds(scan({ "ci.yml": workflow(trigger, ref) }))).toEqual([
        "pull-request-target-checkout",
      ])
    }
  })

  it("flags head_ref and refs/pull refs, and a ref written before uses", () => {
    for (const ref of [
      "          ref: ${{ github.head_ref }}\n",
      "          ref: refs/pull/1/merge\n",
    ]) {
      expect(kinds(scan({ "ci.yml": workflow("on: pull_request_target", ref) }))).toEqual([
        "pull-request-target-checkout",
      ])
    }
    const before = workflow(
      "on: pull_request_target",
      "          ref: ${{ github.head_ref }}\n",
      "ref-first",
    )
    expect(scan({ "ci.yml": before }).findings).toMatchObject([
      { kind: "pull-request-target-checkout", line: 8 },
    ])
  })

  it("does not flag a base checkout, a plain pull_request, or a ref in another step", () => {
    const head = "          ref: ${{ github.head_ref }}\n"
    expect(
      scan({ "ci.yml": workflow("on: pull_request_target", "          ref: main\n") }).findings,
    ).toEqual([])
    expect(scan({ "ci.yml": workflow("on: pull_request", head) }).findings).toEqual([])
    const other = `on: pull_request_target\npermissions: read-all\njobs:\n  a:\n    steps:\n      - uses: actions/checkout@${SHA}\n      - uses: o/r@${SHA}\n        with:\n          ref: \${{ github.head_ref }}\n`
    expect(scan({ "ci.yml": other }).findings).toEqual([])
  })

  it("skips the rule when pullRequestTarget is false", () => {
    const text = workflow("on: pull_request_target", "          ref: ${{ github.head_ref }}\n")
    expect(scan({ "ci.yml": text }, { pullRequestTarget: false }).findings).toEqual([])
  })
})

describe("createGithubActionsCheck scanner: companion tools", () => {
  const fake = (body: string): string => {
    counter += 1
    const file = path.join(root, `fake-${String(counter)}.mjs`)
    writeFileSync(file, body)
    return file
  }

  it("reads actionlint findings, normalised, and passes the workflow files", () => {
    const tool = fake(
      `process.stdout.write(JSON.stringify([{message:"bad",filepath:process.argv.at(-1),line:4,column:2,kind:"expression"},{}]));process.stdout.write("");process.exit(1)`,
    )
    const report = scan(
      { "ci.yml": CLEAN },
      { actionlint: "auto", actionlintCommand: [process.execPath, tool] },
    )
    expect(report.findings).toEqual([
      { message: "bad", file: ".github/workflows/ci.yml", line: 4, column: 2, kind: "expression" },
      { message: "(no message)", file: "(unknown file)", line: 0, column: 0, kind: "unknown" },
    ])
  })

  it("fails when actionlint exits with another status or prints no JSON array", () => {
    const crash = fake(`process.stderr.write("boom");process.exit(3)`)
    const failed = scan(
      { "ci.yml": CLEAN },
      { actionlintCommand: [process.execPath, crash], actionlint: "auto" },
    )
    expect(failed).toEqual({ ok: false, error: "actionlint exited with status 3: boom" })
    const text = fake(`process.stdout.write("{}")`)
    expect(
      scan(
        { "ci.yml": CLEAN },
        { actionlintCommand: [process.execPath, text], actionlint: "auto" },
      ),
    ).toEqual({
      ok: false,
      error: "actionlint did not print a JSON array.",
    })
    const two = fake(`process.stdout.write("[]");process.exit(2)`)
    expect(
      scan({ "ci.yml": CLEAN }, { actionlintCommand: [process.execPath, two], actionlint: "auto" })
        .ok,
    ).toBe(false)
    const empty = fake(`process.exit(0)`)
    expect(
      scan(
        { "ci.yml": CLEAN },
        { actionlintCommand: [process.execPath, empty], actionlint: "auto" },
      ).ok,
    ).toBe(false)
  })

  it("skips a missing tool in auto mode, naming it, and fails in require mode", () => {
    const auto = scan({ "ci.yml": CLEAN }, { actionlint: "auto", zizmor: "auto" })
    expect(auto).toEqual({
      ok: true,
      filesScanned: 1,
      findings: [],
      skipped: ["actionlint", "zizmor"],
    })
    const required = scan({ "ci.yml": CLEAN }, { actionlint: "require" })
    expect(required.ok).toBe(false)
    expect(String(required.error)).toContain("actionlint could not be started")
    expect(String(required.error)).toContain('set actionlint: "off"')
  })

  it("fails, not skips, when a tool exists but cannot start", () => {
    const file = fake("")
    const report = scan({ "ci.yml": CLEAN }, { actionlint: "auto", actionlintCommand: [file] })
    expect(report.ok).toBe(false)
    expect(String(report.error)).toContain("actionlint could not be started")
  })

  it("never starts a tool in off mode, and runs none when there are no workflow files", () => {
    expect(scan({ "ci.yml": CLEAN }, { actionlint: "off", zizmor: "off" }).skipped).toEqual([])
    const args = createGithubActionsCheck({
      dirs: ["nowhere"],
      actionlint: "require",
      zizmor: "require",
    }).run as string[]
    const spawned = spawnSync(...checkCommand(args), {
      cwd: root,
      encoding: "utf8",
      env: { PATH: "" },
    })
    expect((JSON.parse(spawned.stdout) as { ok: boolean }).ok).toBe(true)
  })

  // The stand-in is a shell script on PATH, which Windows cannot start by that name.
  it.skipIf(process.platform === "win32")("reads zizmor findings when it is on the path", () => {
    counter += 1
    const bin = path.join(root, `bin-${String(counter)}`)
    mkdirSync(bin)
    writeFileSync(
      path.join(bin, "zizmor"),
      `#!/bin/sh\necho '[{"ident":"template-injection","desc":"injectable","locations":[{"symbolic":{"key":{"Local":{"given_path":".github/workflows/ci.yml"}}},"concrete":{"location":{"start_point":{"row":2,"column":4}}}}]},{}]'\nexit 11\n`,
      { mode: 0o755 },
    )
    const report = scan({ "ci.yml": CLEAN }, { zizmor: "auto" }, { PATH: bin })
    expect(report.findings).toEqual([
      {
        message: "injectable",
        file: ".github/workflows/ci.yml",
        line: 3,
        column: 5,
        kind: "zizmor/template-injection",
      },
      {
        message: "(no description)",
        file: "(unknown file)",
        line: 0,
        column: 0,
        kind: "zizmor/unknown",
      },
    ])
  })

  it.skipIf(process.platform === "win32")(
    "fails when zizmor exits with an unexpected status",
    () => {
      counter += 1
      const bin = path.join(root, `bin-${String(counter)}`)
      mkdirSync(bin)
      writeFileSync(path.join(bin, "zizmor"), "#!/bin/sh\nexit 1\n", { mode: 0o755 })
      const report = scan({ "ci.yml": CLEAN }, { zizmor: "auto" }, { PATH: bin })
      expect(report).toEqual({ ok: false, error: "zizmor exited with status 1: (no output)" })
    },
  )
})

describe("createGithubActionsCheck preset: options", () => {
  it("rejects malformed options with a message that says what to do", () => {
    expect(() => createGithubActionsCheck(null as never)).toThrow(TypeError)
    expect(() => createGithubActionsCheck({ dirs: [] })).toThrow("dirs must be a list of folders")
    expect(() => createGithubActionsCheck({ dirs: "x" as never })).toThrow(
      "dirs must be a list of folders",
    )
    expect(() => createGithubActionsCheck({ dirs: [""] })).toThrow("dirs[0]")
    expect(() => createGithubActionsCheck({ pinned: "no" as never })).toThrow(
      "pinned must be true or false",
    )
    expect(() => createGithubActionsCheck({ permissions: 1 as never })).toThrow(
      "permissions must be",
    )
    expect(() => createGithubActionsCheck({ pullRequestTarget: 1 as never })).toThrow(
      "pullRequestTarget must be",
    )
    expect(() => createGithubActionsCheck({ actionlint: "on" as never })).toThrow(
      'actionlint must be "auto"',
    )
    expect(() => createGithubActionsCheck({ zizmor: 1 as never })).toThrow('zizmor must be "auto"')
    expect(() => createGithubActionsCheck({ actionlintCommand: [] })).toThrow("actionlintCommand")
    expect(() => createGithubActionsCheck({ actionlintCommand: [""] })).toThrow("actionlintCommand")
    expect(() => createGithubActionsCheck({ actionlintCommand: [1 as never] })).toThrow(
      "actionlintCommand",
    )
    expect(() => createGithubActionsCheck({ allowUnpinned: {} as never })).toThrow(
      "allowUnpinned must be a list",
    )
    expect(() => createGithubActionsCheck({ allowUnpinned: [{ uses: "", reason: "r" }] })).toThrow(
      "allowUnpinned[0].uses",
    )
    expect(() =>
      createGithubActionsCheck({ allowUnpinned: [{ uses: "a/*", reason: " " }] }),
    ).toThrow("allowUnpinned[0].reason")
  })

  it("passes the options to the scanner as JSON, with documented defaults", () => {
    const run = createGithubActionsCheck().run as string[]
    expect(JSON.parse(run[2]!)).toEqual({
      dirs: [".github/workflows"],
      pinned: true,
      permissions: true,
      pullRequestTarget: true,
      actionlint: "auto",
      actionlintCommand: ["actionlint"],
      zizmor: "auto",
    })
  })
})

describe("createGithubActionsCheck preset: policy", () => {
  const evidence = (value: unknown, overrides: Partial<CheckEvidence> = {}): CheckEvidence =>
    fakeCheckEvidence({ output: { format: "json", success: true, value }, ...overrides })
  const finding = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    message: "m",
    file: "f.yml",
    line: 2,
    column: 3,
    kind: "k",
    ...extra,
  })
  const run = (
    value: unknown,
    options: GitHubActionsOptions = {},
    overrides: Partial<CheckEvidence> = {},
  ) => createGithubActionsCheck(options).policy(fakeContext(evidence(value, overrides)))

  it("passes with the file count, and names skipped tools", async () => {
    expect(await run({ ok: true, filesScanned: 3, findings: [] })).toEqual({
      outcome: "pass",
      rationale: "github-actions found 0 issue(s) across 3 workflow file(s).",
    })
    const skipped = await run({
      ok: true,
      filesScanned: 1,
      findings: [],
      skipped: ["actionlint", "zizmor"],
    })
    expect(skipped.rationale).toContain("Skipped, not installed: actionlint, zizmor.")
    const none = await run({ ok: true, filesScanned: 1, findings: [], skipped: [] })
    expect(none.rationale).not.toContain("Skipped")
  })

  it("passes with a plain note when there are no workflow files", async () => {
    expect(await run({ ok: true, filesScanned: 0, findings: [] }, { dirs: ["a", "b"] })).toEqual({
      outcome: "pass",
      rationale: "No a, b files to check.",
    })
  })

  it("fails listing each finding, with the docs as the fix", async () => {
    const result = await run({
      ok: true,
      filesScanned: 2,
      findings: [finding(), finding({ line: 9, kind: "j" })],
    })
    expect(result).toEqual({
      outcome: "fail",
      rationale:
        "github-actions found 2 issue(s) across 2 workflow file(s):\n- f.yml:2:3 [k] m\n- f.yml:9:3 [j] m",
      fix: { docs: HARDENING_DOCS },
    })
  })

  it("caps the list at 25 and says how many more", async () => {
    const findings = Array.from({ length: 26 }, (_, i) => finding({ line: i + 1 }))
    const result = await run({ ok: true, filesScanned: 1, findings })
    expect(result.rationale).toContain("26 issue(s)")
    expect(result.rationale).toContain("- f.yml:25:3")
    expect(result.rationale).not.toContain("- f.yml:26:3")
    expect(result.rationale).toContain("- ...and 1 more")
    const exact = await run({ ok: true, filesScanned: 1, findings: findings.slice(0, 25) })
    expect(exact.rationale).not.toContain("more")
  })

  it("lets an allow entry (exact or glob) keep an unpinned action, and only that kind", async () => {
    const findings = [
      finding({ kind: "unpinned-action", uses: "acme/tool@v1", line: 1 }),
      finding({ kind: "unpinned-action", uses: "acme2/tool@v1", line: 2 }),
      finding({ kind: "missing-permissions", uses: "acme/tool@v1", line: 3 }),
      finding({ kind: "unpinned-action", line: 4 }),
      finding({ kind: "unpinned-action", uses: "exact@v1", line: 5 }),
    ]
    const result = await run(
      { ok: true, filesScanned: 1, findings },
      {
        allowUnpinned: [
          { uses: "acme/*", reason: "first-party" },
          { uses: "exact@v1", reason: "first-party" },
        ],
      },
    )
    expect(result.rationale).toContain("3 issue(s)")
    expect(Array.from(result.rationale.matchAll(/:(\d+):\d+ \[/g), ([, line]) => line)).toEqual([
      "2",
      "3",
      "4",
    ])
  })

  it("fails when a tool could not run", async () => {
    const result = await run({ ok: false, error: "actionlint exited with status 3" })
    expect(result).toEqual({
      outcome: "fail",
      rationale: "github-actions could not be evaluated: actionlint exited with status 3",
      fix: { docs: "https://github.com/rhysd/actionlint/blob/main/docs/install.md" },
    })
  })

  it("fails on a report of the wrong shape, an unparsed one, or an unclean exit", async () => {
    for (const value of [
      undefined,
      3,
      {},
      { ok: true },
      { ok: true, filesScanned: "1", findings: [] },
      { ok: true, filesScanned: 1, findings: {} },
      { ok: false },
      // Each finding and the skipped list are checked too, so a bad one fails rather than throws.
      { ok: true, filesScanned: 1, findings: [null] },
      { ok: true, filesScanned: 1, findings: ["a.yml:1"] },
      {
        ok: true,
        filesScanned: 1,
        findings: [{ message: "m", file: "a.yml", line: 1, column: 1 }],
      },
      {
        ok: true,
        filesScanned: 1,
        findings: [{ message: "m", file: "a.yml", line: "1", column: 1, kind: "k" }],
      },
      {
        ok: true,
        filesScanned: 1,
        findings: [
          { message: "m", file: "a.yml", line: 1, column: 1, kind: "unpinned-action", uses: 7 },
        ],
      },
      { ok: true, filesScanned: 1, findings: [], skipped: "zizmor" },
      { ok: true, filesScanned: 1, findings: [], skipped: [3] },
    ]) {
      const result = await run(value)
      expect(result.outcome).toBe("fail")
      expect(result.rationale).toContain("did not print a valid JSON report")
      expect(result.fix).toEqual({ docs: HARDENING_DOCS })
    }
    expect(
      (await run({ ok: true, filesScanned: 1, findings: [] }, {}, { exitCode: 2 })).outcome,
    ).toBe("fail")
    const killed = await run(
      { ok: true, filesScanned: 1, findings: [] },
      {},
      { exitCode: null, status: "timed_out" },
    )
    expect(killed.outcome).toBe("fail")
  })
})
