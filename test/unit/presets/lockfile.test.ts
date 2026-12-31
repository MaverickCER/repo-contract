import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { createLockfileCheck } from "../../../src/presets/lockfile.js"
import { fakeCheckEvidence, fakeContext } from "./fixtures.js"

const root = mkdtempSync(path.join(tmpdir(), "lockfile-"))
afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

let counter = 0
/** Runs the preset's own script in a fresh directory holding the given files. */
function scan(
  files: Record<string, unknown>,
  options: Parameters<typeof createLockfileCheck>[0] = {},
): { findings: string[]; summary: string } {
  const cwd = path.join(root, `case-${String(counter++)}`)
  mkdirSync(cwd)
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(
      path.join(cwd, name),
      typeof content === "string" ? content : JSON.stringify(content),
    )
  }
  const argv = createLockfileCheck(options).run as readonly string[]
  const run = spawnSync(argv[0]!, argv.slice(1), { cwd, encoding: "utf8" })
  expect(run.stderr).toBe("")
  expect(run.status).toBe(0)
  return JSON.parse(run.stdout) as { findings: string[]; summary: string }
}

const REG = "https://registry.npmjs.org/a/-/a-1.0.0.tgz"
const pkg = (extra: Record<string, unknown> = {}) => ({
  name: "app",
  dependencies: { a: "^1" },
  devDependencies: { b: "^1" },
  optionalDependencies: { c: "^1" },
  ...extra,
})
const lock = (packages: Record<string, unknown>, lockfileVersion = 3) => ({
  lockfileVersion,
  packages: {
    "": { name: "app", dependencies: { a: "^1", c: "^1" }, devDependencies: { b: "^1" } },
    ...packages,
  },
})
const bare = { name: "app" }

describe("lockfile preset: options", () => {
  it("runs node -e with the allowed hosts as JSON, registry.npmjs.org by default", () => {
    const [command, flag, source, json] = createLockfileCheck().run as readonly string[]
    expect([command, flag, typeof source]).toEqual(["node", "-e", "string"])
    expect(JSON.parse(json!)).toEqual({
      allowedHosts: ["registry.npmjs.org"],
      allowUnresolved: false,
    })
    const custom = createLockfileCheck({ allowedHosts: ["npm.corp.test"], allowUnresolved: true })
      .run as readonly string[]
    expect(JSON.parse(custom[3]!)).toEqual({
      allowedHosts: ["npm.corp.test"],
      allowUnresolved: true,
    })
  })

  it("asks for JSON output", () => {
    expect(createLockfileCheck().output).toEqual({ format: "json" })
  })

  it.each([null, [], "x", 3])("rejects options that are not an object: %j", (bad) => {
    expect(() => createLockfileCheck(bad as never)).toThrow(TypeError)
    expect(() => createLockfileCheck(bad as never)).toThrow(
      /createLockfileCheck: options must be an object/,
    )
  })

  it.each([["yes"], [1], [null]])("rejects allowUnresolved %j", (bad) => {
    expect(() => createLockfileCheck({ allowUnresolved: bad as never })).toThrow(RangeError)
    expect(() => createLockfileCheck({ allowUnresolved: bad as never })).toThrow(
      /createLockfileCheck: allowUnresolved must be true or false/,
    )
  })

  it.each([[[]], ["a"], [[""]], [[1]], [["a", " "]]])("rejects allowedHosts %j", (bad) => {
    expect(() => createLockfileCheck({ allowedHosts: bad as never })).toThrow(RangeError)
    expect(() => createLockfileCheck({ allowedHosts: bad as never })).toThrow(
      /createLockfileCheck: allowedHosts must be a non-empty list of host names/,
    )
  })
})

describe("lockfile preset: the real script", () => {
  it("passes a clean lockfile and counts the packages it read", () => {
    const report = scan({
      "package.json": pkg(),
      "package-lock.json": lock({
        "node_modules/a": { version: "1.0.0", resolved: REG },
        "node_modules/b": { version: "1.0.0", resolved: REG },
        "node_modules/c": { version: "1.0.0", resolved: REG },
      }),
    })
    expect(report).toEqual({
      findings: [],
      summary:
        "package-lock.json lists 3 package(s), all from allowed https hosts, and covers every root dependency.",
    })
  })

  it("skips workspace links, workspace folders and bundled packages", () => {
    const report = scan({
      "package.json": bare,
      "package-lock.json": lock({
        "node_modules/w": { resolved: "packages/w", link: true },
        "packages/w": { version: "1.0.0" },
        "node_modules/a/node_modules/inner": { version: "1.0.0", inBundle: true },
      }),
    })
    expect(report.findings).toEqual([])
  })

  // npm fetches an installed package with no `resolved` URL from whatever registry its config names
  // (`omit-lockfile-registry-resolved`), so the host cannot be checked.
  it("flags an installed package with no resolved URL, unless allowUnresolved is set", () => {
    const files = {
      "package.json": bare,
      "package-lock.json": lock({ "node_modules/a": { version: "1.0.0" } }),
    }
    expect(scan(files).findings).toEqual([
      "node_modules/a: has no resolved URL, so npm fetches it from whichever registry its config names. Add the URL (npm install without omit-lockfile-registry-resolved), or set allowUnresolved.",
    ])
    expect(scan(files, { allowUnresolved: true })).toEqual({
      findings: [],
      summary:
        "package-lock.json lists 1 package(s) and covers every root dependency. 1 have no resolved URL and come from the registry npm's config names; the rest are from allowed https hosts.",
    })
  })

  it("flags a resolved URL that is not https", () => {
    const report = scan({
      "package.json": bare,
      "package-lock.json": lock({
        "node_modules/a": { resolved: "http://registry.npmjs.org/a/-/a-1.0.0.tgz" },
        "node_modules/b": { resolved: "git+ssh://git@github.com/o/b.git#abc" },
        "node_modules/c": { resolved: "file:../c" },
      }),
    })
    expect(report.findings).toEqual([
      "node_modules/a: resolved http://registry.npmjs.org/a/-/a-1.0.0.tgz is not https.",
      "node_modules/b: resolved git+ssh://github.com/o/b.git#abc is not https.",
      "node_modules/c: resolved file:///c is not https.",
    ])
  })

  it("flags a host outside allowedHosts, for tarballs and git+https URLs alike", () => {
    const report = scan({
      "package.json": bare,
      "package-lock.json": lock({
        "node_modules/a": { resolved: "https://evil.test/a.tgz" },
        "node_modules/b": { resolved: "git+https://github.com/o/b.git#abc" },
        "node_modules/c": { resolved: REG },
      }),
    })
    expect(report.findings).toEqual([
      "node_modules/a: resolved https://evil.test/a.tgz is a tarball URL on evil.test, which is not in allowedHosts.",
      "node_modules/b: resolved git+https://github.com/o/b.git#abc is a git URL on github.com, which is not in allowedHosts.",
    ])
  })

  it("accepts a git+https URL once its host is allowed", () => {
    const report = scan(
      {
        "package.json": bare,
        "package-lock.json": lock({
          "node_modules/b": { resolved: "git+https://github.com/o/b.git#abc" },
          "node_modules/c": { resolved: REG },
        }),
      },
      { allowedHosts: ["github.com", "registry.npmjs.org"] },
    )
    expect(report.findings).toEqual([])
  })

  // A placeholder password, which the secret scanner knows is not real; the assertion is the same for any value.
  it("never prints credentials embedded in a URL", () => {
    const report = scan({
      "package.json": bare,
      "package-lock.json": lock({
        "node_modules/a": { resolved: "https://user:password@evil.test/a.tgz" },
      }),
    })
    expect(report.findings).toHaveLength(1)
    expect(JSON.stringify(report)).not.toContain("password")
    expect(report.findings[0]).toContain("https://evil.test/a.tgz")
  })

  it("flags a resolved value that is not a URL", () => {
    const report = scan({
      "package.json": bare,
      "package-lock.json": lock({ "node_modules/a": { resolved: "not a url" } }),
    })
    expect(report.findings).toEqual(['node_modules/a: resolved "not a url" is not a valid URL.'])
  })

  it("flags root dependencies missing from the lockfile's root entry, by section", () => {
    const report = scan({
      "package.json": pkg({
        dependencies: { a: "^1", x: "^1" },
        devDependencies: { y: "^1" },
        optionalDependencies: { z: "^1" },
      }),
      "package-lock.json": lock({}),
    })
    expect(report.findings).toEqual([
      'package.json dependencies lists "x", which the lockfile root entry does not.',
      'package.json devDependencies lists "y", which the lockfile root entry does not.',
      'package.json optionalDependencies lists "z", which the lockfile root entry does not.',
    ])
  })

  it("accepts a root dependency the lockfile lists in any root section", () => {
    const report = scan({
      "package.json": { name: "app", dependencies: { a: "^1" } },
      "package-lock.json": {
        lockfileVersion: 3,
        packages: { "": { peerDependencies: { a: "^1" } } },
      },
    })
    expect(report.findings).toEqual([])
  })

  it("reads a lockfileVersion 2 file", () => {
    const report = scan({
      "package.json": bare,
      "package-lock.json": lock({ "node_modules/a": { resolved: "http://x.test/a.tgz" } }, 2),
    })
    expect(report.findings).toHaveLength(1)
  })

  it.each([1, undefined, "3"])("rejects lockfileVersion %j", (version) => {
    const report = scan({
      "package.json": bare,
      "package-lock.json": { lockfileVersion: version, packages: {} },
    })
    expect(report.findings).toEqual([
      `package-lock.json has lockfileVersion ${String(version)}. Only npm 7+ lockfiles (version 2 or 3) are read.`,
    ])
  })

  it("reports a lockfile without a packages map", () => {
    const report = scan({ "package.json": bare, "package-lock.json": { lockfileVersion: 3 } })
    expect(report.findings).toEqual(["package-lock.json has no packages map."])
  })

  it("reports a missing or unreadable lockfile and package.json", () => {
    const lockMessage = "package-lock.json is missing or is not valid JSON."
    expect(scan({ "package.json": bare }).findings).toEqual([lockMessage])
    expect(scan({ "package.json": bare, "package-lock.json": "[" }).findings).toEqual([lockMessage])
    expect(scan({ "package.json": bare, "package-lock.json": "null" }).findings).toEqual([
      lockMessage,
    ])
    expect(scan({ "package.json": "{", "package-lock.json": lock({}) }).findings).toEqual([
      "package.json is missing or is not valid JSON.",
    ])
  })
})

describe("lockfile preset: policy", () => {
  const evidence = (value: unknown) =>
    fakeContext(fakeCheckEvidence({ output: { format: "json", success: true, value } }))

  it("passes with the script's summary", async () => {
    expect(await createLockfileCheck().policy(evidence({ findings: [], summary: "fine" }))).toEqual(
      {
        outcome: "pass",
        rationale: "fine",
      },
    )
  })

  it("fails listing findings, with a fix that rewrites the lockfile", async () => {
    const result = await createLockfileCheck().policy(
      evidence({ findings: ["a", "b"], summary: "s" }),
    )
    expect(result).toEqual({
      outcome: "fail",
      rationale: "2 lockfile problem(s) in package-lock.json:\n- a\n- b",
      fix: { command: "npm install --package-lock-only" },
    })
  })
})
