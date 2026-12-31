// Every npm manifest and lockfile in the package, examples included, admits no version an OSV advisory affects:
// each dependency, devDependency, peer and optional range, and every resolved version in each lockfile, transitive
// included. Malware runs at install time, so dev and transitive packages count as much as runtime ones.
// test/support/peer-floors.cjs is the fleet tool from handoffs/peer-floors-v2, copied with one name in its self-test changed, and held to its sha.
// It reads the pinned OSV snapshot named in REPO; refresh the snapshot at every dependency refresh, after reviewing
// what --names prints:
//   node test/support/peer-floors.cjs --snapshot . <new snapshot path> [--exclude-scope ...] [--exclude-name ...]
// then pin its sha below. The tool never sends the fleet's scope or its unscoped project names. Only the REPO block
// differs between packages. Each title starts with a stable id, so a judge can match it whole.
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { expectNoProblems } from "../support/expect-no-problems.js"

const ROOT = path.resolve(import.meta.dirname, "../..")
const TOOL = "test/support/peer-floors.cjs"
/** sha256 of this copy: peer-floors.v2.cjs from the fleet handoff, with one name in its self-test changed. */
const TOOL_SHA = "840fcbe9a9fdb23314a22963736549cc0c223f44d42b75b43187deee0e22cef8"
const FIXTURES = "test/fixtures/peer-floors"
/** sha256 of OSV's GHSA-g7cv-rxg3-hmpx record as the handoff ships it (read 2026-12-26, /v1/vulns). */
const CAMPAIGN_SHA = "a410b6c86e26d032c598590d84081dfe45fb7c1568fc605ae73de96bc958ab06"

// ---------------------------------------------------------------- REPO: each package sets its own
const REPO = {
  /** The pinned snapshot, made by the tool's --snapshot mode, and its sha256 and read date. */
  snapshot: "test/fixtures/peer-floors/osv-snapshot.json",
  snapshotSha: "e5bad4864bee4c9a76360e85db673513d3386183e6368a2762454ef25a5c49fe",
  snapshotRead: "2026-12-31",
  /** Scopes never sent to OSV, added to the tool's built-in list; each name in them is printed as not checked. */
  excludeScopes: [] as readonly string[],
  /** Names never sent to OSV, added to the tool's built-in list; each is printed as not checked. */
  excludeNames: [] as readonly string[],
  /** Folders the walk skips, each printed; for fixtures that hold bad manifests on purpose. */
  skips: [] as readonly string[],
  /**
   * Unfixable advisories (no fixed version) the package keeps: package, advisory id, why it is kept, and why the
   * affected code path is not reachable. Each is printed on every run; a record that matches nothing fails.
   */
  accept: [] as readonly { package: string; id: string; reason: string; unreachable: string }[],
  /** Every spec the tool cannot check, exactly as it prints them. A new one fails until it is listed here. */
  unchecked: [
    'not checked: examples/affected-scope/package.json dependencies repo-contract "file:../.." (file: spec)',
    'not checked: examples/boilerplate/package.json devDependencies internal-boilerplate-contract "file:../internal-boilerplate-contract" (file: spec)',
    'not checked: examples/day-one-walkthrough/package.json dependencies repo-contract "file:../.." (file: spec)',
    'not checked: examples/demo/package.json dependencies repo-contract "file:../.." (file: spec)',
    'not checked: examples/exceptions-walkthrough/package.json dependencies repo-contract "file:../.." (file: spec)',
    'not checked: examples/internal-boilerplate-contract/package.json dependencies repo-contract "file:../.." (file: spec)',
    'not checked: examples/monorepo/package.json dependencies repo-contract "file:../.." (file: spec)',
    'not checked: examples/monorepo/repo/apps/web/package.json dependencies @mono/ui "*" (no registry resolution)',
    'not checked: examples/monorepo/repo/packages/ui/package.json dependencies @mono/core "*" (no registry resolution)',
    "not checked: examples/package-lock.json lock .. (local folder)",
    "not checked: examples/package-lock.json lock affected-scope (local folder)",
    "not checked: examples/package-lock.json lock boilerplate (local folder)",
    "not checked: examples/package-lock.json lock day-one-walkthrough (local folder)",
    "not checked: examples/package-lock.json lock demo (local folder)",
    "not checked: examples/package-lock.json lock exceptions-walkthrough (local folder)",
    "not checked: examples/package-lock.json lock internal-boilerplate-contract (local folder)",
    "not checked: examples/package-lock.json lock monorepo (local folder)",
    "not checked: examples/package-lock.json lock node_modules/affected-scope (linked)",
    "not checked: examples/package-lock.json lock node_modules/boilerplate (linked)",
    "not checked: examples/package-lock.json lock node_modules/day-one-walkthrough (linked)",
    "not checked: examples/package-lock.json lock node_modules/exceptions-walkthrough (linked)",
    "not checked: examples/package-lock.json lock node_modules/internal-boilerplate-contract (linked)",
    "not checked: examples/package-lock.json lock node_modules/monorepo-example (linked)",
    "not checked: examples/package-lock.json lock node_modules/repo-contract (linked)",
    "not checked: examples/package-lock.json lock node_modules/repo-contract-demo (linked)",
    "not checked: examples/package-lock.json lock node_modules/repo-contract-release-gate (linked)",
    "not checked: examples/package-lock.json lock release-gate (local folder)",
    'not checked: examples/release-gate/package.json dependencies repo-contract "file:../.." (file: spec)',
    "not checked: package-lock.json lock node_modules/@maverickcer/internal-package-contract @maverickcer/internal-package-contract@0.22.0 (excluded scope)",
    "not checked: package-lock.json lock node_modules/@maverickcer/internal-package-contract/node_modules/@maverickcer/env-cap @maverickcer/env-cap@0.8.0 (excluded scope)",
    "not checked: package-lock.json lock node_modules/@maverickcer/internal-package-contract/node_modules/@maverickcer/env-cap/node_modules/@typescript/typescript6 @typescript/typescript6@6.0.2 (no registry resolution)",
    "not checked: package-lock.json lock node_modules/@maverickcer/internal-package-contract/node_modules/data-cap data-cap@0.10.2 (excluded name)",
    "not checked: package-lock.json lock node_modules/@maverickcer/internal-package-contract/node_modules/data-cap/node_modules/@typescript/typescript6 @typescript/typescript6@6.0.2 (no registry resolution)",
    "not checked: package-lock.json lock node_modules/@maverickcer/internal-package-contract/node_modules/repo-contract repo-contract@0.16.0 (excluded name)",
    'not checked: package.json devDependencies @maverickcer/internal-package-contract "github:MaverickCER/internal-package-contract#v0.22.0" (git or URL spec)',
  ] as readonly string[],
} as const
// ---------------------------------------------------------------- end of REPO

const work = mkdtempSync(path.join(tmpdir(), "peer-floors-"))
afterAll(() => {
  rmSync(work, { recursive: true, force: true })
})

const sha256 = (file: string): string =>
  createHash("sha256")
    .update(readFileSync(path.join(ROOT, file)))
    .digest("hex")

function runTool(args: readonly string[]): { status: number | null; lines: string[] } {
  const result = spawnSync(process.execPath, [path.join(ROOT, TOOL), ...args], { encoding: "utf8" })
  return {
    status: result.status,
    lines: `${result.stdout}${result.stderr}`.split("\n").filter((line) => line !== ""),
  }
}

function excludeArgs(): string[] {
  return [
    ...(REPO.excludeScopes.length > 0 ? ["--exclude-scope", REPO.excludeScopes.join(",")] : []),
    ...(REPO.excludeNames.length > 0 ? ["--exclude-name", REPO.excludeNames.join(",")] : []),
  ]
}

/**
 * Runs --snapshot offline: a preload replaces fetch, records each querybatch body and answers no advisories.
 * Returns the names the tool would have sent to OSV.
 */
function sentNames(dir: string, extra: readonly string[] = []): string[] {
  const log = path.join(dir, "sent.jsonl")
  const preload = path.join(dir, "fetch-stub.cjs")
  rmSync(log, { force: true })
  rmSync(path.join(dir, "out.json"), { force: true })
  writeFileSync(
    preload,
    [
      'const fs = require("fs")',
      "globalThis.fetch = async (url, init) => {",
      "  const body = init && init.body ? JSON.parse(init.body) : undefined",
      "  fs.appendFileSync(process.env.PEER_FLOORS_LOG, JSON.stringify({ url, body }) + '\\n')",
      "  const results = body ? body.queries.map(() => ({})) : []",
      "  return { ok: true, status: 200, json: async () => ({ results }) }",
      "}",
    ].join("\n"),
  )
  const result = spawnSync(
    process.execPath,
    [
      "--require",
      preload,
      path.join(ROOT, TOOL),
      "--snapshot",
      dir,
      path.join(dir, "out.json"),
      ...extra,
    ],
    { encoding: "utf8", env: { ...process.env, PEER_FLOORS_LOG: log } },
  )
  expect([result.status, result.stderr]).toEqual([0, ""])
  if (!existsSync(log)) return []
  return readFileSync(log, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .flatMap((line) => {
      const call = JSON.parse(line) as { body?: { queries: { package: { name: string } }[] } }
      return (call.body?.queries ?? []).map((query) => query.package.name)
    })
    .sort()
}

/** A one-advisory snapshot from the campaign fixture, for the planted cases. */
function plantSnapshot(
  dir: string,
  names: Record<string, readonly string[]>,
  extra: Record<string, unknown> = {},
): string {
  const campaign: unknown = JSON.parse(
    readFileSync(path.join(ROOT, FIXTURES, "GHSA-g7cv-rxg3-hmpx.json"), "utf8"),
  )
  const file = path.join(dir, "snapshot.json")
  writeFileSync(
    file,
    JSON.stringify({
      tool: "osv-snapshot.v1",
      read: "2026-12-26",
      byName: names,
      vulns: { "GHSA-g7cv-rxg3-hmpx": campaign, ...extra },
    }),
  )
  return file
}

/** A folder holding one package.json and, when given, one package-lock.json. */
function plantRepo(
  name: string,
  manifest: Record<string, unknown>,
  lock?: Record<string, unknown>,
): string {
  const dir = path.join(work, name)
  mkdirSync(dir)
  writeFileSync(path.join(dir, "package.json"), JSON.stringify(manifest))
  if (lock !== undefined) writeFileSync(path.join(dir, "package-lock.json"), JSON.stringify(lock))
  return dir
}

const ROUTER = "@tanstack/react-router"

describe("peer floors", () => {
  it("pf-01 keeps test/support/peer-floors.cjs byte for byte as pinned here", () => {
    expect(sha256(TOOL)).toBe(TOOL_SHA)
  })

  it("pf-02 keeps the campaign record and the snapshot it reads byte for byte", () => {
    expect(sha256(`${FIXTURES}/GHSA-g7cv-rxg3-hmpx.json`)).toBe(CAMPAIGN_SHA)
    expect(sha256(REPO.snapshot)).toBe(REPO.snapshotSha)
    const snapshot = JSON.parse(readFileSync(path.join(ROOT, REPO.snapshot), "utf8")) as {
      tool: string
      read: string
    }
    expect([snapshot.tool, snapshot.read]).toEqual(["osv-snapshot.v1", REPO.snapshotRead])
  })

  it("pf-03 passes its own selftest, the 84 campaign versions among it", () => {
    const { status, lines } = runTool(["--selftest", path.join(ROOT, FIXTURES)])
    expect([status, lines.at(-1)]).toEqual([
      0,
      expect.stringMatching(/, 84 campaign versions, 0 failures$/),
    ])
  })

  it("pf-04 finds no advisory any manifest or lockfile admits, and names every spec it cannot check", () => {
    const accept = path.join(work, "accept.json")
    writeFileSync(accept, JSON.stringify(REPO.accept))
    const skips = REPO.skips.length > 0 ? ["--skip", REPO.skips.join(",")] : []
    const { status, lines } = runTool([
      ROOT,
      path.join(ROOT, REPO.snapshot),
      "--accept",
      accept,
      ...skips,
      ...excludeArgs(),
    ])
    expectNoProblems(
      lines.filter((line) => line.startsWith("finding: ") || line.startsWith("peer-floors: ")),
      "peer-floors findings",
    )
    const unchecked = lines.filter((line) => line.startsWith("not checked: "))
    expectNoProblems(
      [
        ...unchecked
          .filter((line) => !REPO.unchecked.includes(line))
          .map((line) => `not listed in REPO.unchecked: ${line}`),
        ...REPO.unchecked
          .filter((line) => !unchecked.includes(line))
          .map((line) => `stale in REPO.unchecked: ${line}`),
      ],
      "peer-floors specs not checked",
    )
    expect([status, lines.at(-1)]).toEqual([0, expect.stringMatching(/, 0 findings$/)])
  })

  it("pf-05 names a planted range floor that admits a campaign version, with its advisory id", () => {
    const dir = plantRepo("range", { devDependencies: { [ROUTER]: ">=1.169.0 <2.0.0" } })
    const { status, lines } = runTool([
      dir,
      plantSnapshot(work + "/range", { [ROUTER]: ["GHSA-g7cv-rxg3-hmpx"] }),
    ])
    expect(status).toBe(1)
    expect(lines).toContain(
      `finding: package.json devDependencies ${ROUTER} ">=1.169.0 <2.0.0" admits GHSA-g7cv-rxg3-hmpx: Malware in @tanstack/* packages exfiltrates cloud credentials, GitHub tokens, and SSH keys`,
    )
  })

  it("pf-06 names a planted lockfile entry at a campaign version, transitive included, with its advisory id", () => {
    const key = `node_modules/some-tool/node_modules/${ROUTER}`
    const dir = plantRepo(
      "lock",
      { devDependencies: { [ROUTER]: ">=1.170.0 <2.0.0" } },
      { lockfileVersion: 3, packages: { "": {}, [key]: { version: "1.169.5" } } },
    )
    const { status, lines } = runTool([
      dir,
      plantSnapshot(work + "/lock", { [ROUTER]: ["GHSA-g7cv-rxg3-hmpx"] }),
    ])
    expect(status).toBe(1)
    expect(lines.filter((line) => line.startsWith("finding: "))).toEqual([
      `finding: package-lock.json lock ${key} ${ROUTER}@1.169.5 admits GHSA-g7cv-rxg3-hmpx: Malware in @tanstack/* packages exfiltrates cloud credentials, GitHub tokens, and SSH keys`,
    ])
  })

  it("pf-07 passes a floor above every campaign version, and fails a registry name the snapshot does not cover", () => {
    const clean = plantRepo("clean", { peerDependencies: { [ROUTER]: ">=1.170.0 <2.0.0" } })
    expect(
      runTool([clean, plantSnapshot(work + "/clean", { [ROUTER]: ["GHSA-g7cv-rxg3-hmpx"] })])
        .status,
    ).toBe(0)
    const missing = plantRepo(
      "missing",
      { dependencies: { "left-pad": "1.3.0" } },
      {
        lockfileVersion: 3,
        packages: {
          "": {},
          "node_modules/left-pad": {
            version: "1.3.0",
            resolved: "https://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz",
          },
        },
      },
    )
    const { status, lines } = runTool([missing, plantSnapshot(work + "/missing", {})])
    expect([status, lines]).toEqual([
      1,
      expect.arrayContaining([
        "finding: package.json dependencies left-pad: missing from the snapshot",
      ]),
    ])
    const unproven = plantRepo("unproven", { dependencies: { "left-pad": "1.3.0" } })
    const quiet = runTool([unproven, plantSnapshot(work + "/unproven", {})])
    expect([quiet.status, quiet.lines]).toEqual([
      0,
      expect.arrayContaining([
        'not checked: package.json dependencies left-pad "1.3.0" (no registry resolution)',
      ]),
    ])
  })

  it("pf-08 fails an advisory with no fixed version until a record accepts it, prints the record, and fails a stale one", () => {
    const open = {
      id: "GHSA-open",
      summary: "no fix",
      affected: [
        {
          package: { name: "p", ecosystem: "npm" },
          ranges: [{ type: "SEMVER", events: [{ introduced: "0" }] }],
        },
      ],
    }
    const dir = plantRepo("open", { dependencies: { p: "^1.0.0" } })
    const snapshot = plantSnapshot(work + "/open", { p: ["GHSA-open"] }, { "GHSA-open": open })
    const unaccepted = runTool([dir, snapshot])
    expect([unaccepted.status, unaccepted.lines]).toEqual([
      1,
      expect.arrayContaining([
        expect.stringMatching(
          /^finding: unfixable: package\.json dependencies p "\^1\.0\.0" GHSA-open /,
        ),
      ]),
    ])
    const accept = path.join(work, "open", "accept.json")
    writeFileSync(
      accept,
      JSON.stringify([
        { package: "p", id: "GHSA-open", reason: "planted", unreachable: "planted" },
      ]),
    )
    const accepted = runTool([dir, snapshot, "--accept", accept])
    expect([accepted.status, accepted.lines]).toEqual([
      0,
      expect.arrayContaining(["accepted: p GHSA-open: planted; unreachable: planted (1 sites)"]),
    ])
    const stale = path.join(work, "open", "stale.json")
    writeFileSync(
      stale,
      JSON.stringify([
        { package: "q", id: "GHSA-none", reason: "planted", unreachable: "planted" },
      ]),
    )
    expect(runTool([dir, snapshot, "--accept", stale]).lines).toContain(
      "finding: accept record matches no unfixable hit: q GHSA-none (fixable or stale; remove it)",
    )
  })

  it("pf-09 refuses a malformed snapshot with status 2", () => {
    const dir = plantRepo("malformed", { dependencies: {} })
    const bad = path.join(work, "malformed", "snapshot.json")
    writeFileSync(bad, "{")
    expect(runTool([dir, bad]).status).toBe(2)
  })

  it("pf-10 sends no fleet name to OSV when --snapshot runs with no flags", () => {
    const registry = (name: string, version: string) => ({
      version,
      resolved: `https://registry.npmjs.org/${name}/-/${name.split("/").pop() ?? name}-${version}.tgz`,
    })
    const dir = plantRepo(
      "fleet",
      {
        dependencies: {
          "left-pad": "^1.3.0",
          "data-cap": "^0.10.0",
          "repo-contract": "^0.16.0",
          "@maverickcer/example": "^0.1.0",
        },
      },
      {
        lockfileVersion: 3,
        packages: {
          "": {},
          "node_modules/left-pad": registry("left-pad", "1.3.0"),
          "node_modules/data-cap": registry("data-cap", "0.10.2"),
          "node_modules/x/node_modules/repo-contract": registry("repo-contract", "0.16.0"),
          "node_modules/@maverickcer/example": registry("@maverickcer/example", "0.1.0"),
        },
      },
    )
    expect(sentNames(dir)).toEqual(["left-pad"])
  })

  it("pf-11 lists names with no registry resolution apart and sends them only with --include-unproven", () => {
    const dir = plantRepo(
      "unresolved",
      { dependencies: { "expo-audio": "^1.0.0" } },
      {
        lockfileVersion: 3,
        packages: { "": {}, "node_modules/@typescript/typescript6": { version: "6.0.0" } },
      },
    )
    const names = runTool(["--names", dir])
    expect([names.status, names.lines]).toEqual([
      0,
      [
        "# no registry resolution: not sent unless --include-unproven; review each name before sending",
        "unproven: @typescript/typescript6",
        "unproven: expo-audio",
      ],
    ])
    expect(sentNames(dir)).toEqual([])
    expect(sentNames(dir, ["--include-unproven"])).toEqual([
      "@typescript/typescript6",
      "expo-audio",
    ])
  })
})
