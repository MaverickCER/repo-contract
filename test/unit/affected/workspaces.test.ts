import { describe, expect, it } from "vitest"
import {
  getAffectedWorkspaces,
  readWorkspaces,
  renderWorkspaceSummary,
  runWorkspaceContracts,
} from "../../../src/affected/workspaces.js"
import type { WorkspaceLayout, WorkspaceVerdict } from "../../../src/affected/workspaces.js"

const pkg = (name: string, deps: Record<string, string> = {}): string =>
  JSON.stringify({ name, dependencies: deps })

const members = {
  "packages/core/package.json": pkg("@acme/core"),
  "packages/ui/package.json": pkg("@acme/ui", { "@acme/core": "*", react: "19" }),
  "apps/web/package.json": pkg("@acme/web", { "@acme/ui": "*" }),
  "tools/scripts/package.json": pkg("@acme/scripts"),
  "packages/core/node_modules/dep/package.json": pkg("dep"),
}

const NONE_IN_ROOT = 'The root package.json declares no workspaces. Add a "workspaces" array.'

function layoutOf(files: Record<string, string>): WorkspaceLayout {
  const read = readWorkspaces(files)
  if (!read.ok) throw new Error(read.error)
  return read.layout
}

describe("readWorkspaces", () => {
  it("reads an npm layout: a workspaces array and a package-lock.json", () => {
    const layout = layoutOf({
      "package.json": JSON.stringify({ name: "root", workspaces: ["packages/*", "apps/*"] }),
      "package-lock.json": "{}",
      ...members,
    })
    expect(layout.manager).toBe("npm")
    expect(layout.patterns).toEqual(["packages/*", "apps/*"])
    expect(layout.workspaces).toEqual([
      { name: "@acme/web", dir: "apps/web", dependsOn: ["@acme/ui"] },
      { name: "@acme/core", dir: "packages/core", dependsOn: [] },
      { name: "@acme/ui", dir: "packages/ui", dependsOn: ["@acme/core"] },
    ])
  })

  it("reads a Yarn layout: workspaces.packages and a yarn.lock", () => {
    const layout = layoutOf({
      "package.json": JSON.stringify({
        name: "root",
        workspaces: { packages: ["packages/*", "!packages/ui"] },
      }),
      "yarn.lock": "",
      ...members,
    })
    expect(layout.manager).toBe("yarn")
    expect(layout.patterns).toEqual(["packages/*", "!packages/ui"])
    expect(layout.workspaces.map((workspace) => workspace.name)).toEqual(["@acme/core"])
  })

  it("reads a pnpm layout: pnpm-workspace.yaml, with quotes, comments and an exclusion", () => {
    const layout = layoutOf({
      "package.json": JSON.stringify({ name: "root" }),
      "pnpm-workspace.yaml": [
        "# the workspaces",
        "packages:",
        "  - 'packages/*'",
        '  - "apps/**" # the apps',
        "  - '!**/scripts'",
        "",
        "catalog:",
        "  react: 19",
      ].join("\n"),
      ...members,
    })
    expect(layout.manager).toBe("pnpm")
    expect(layout.patterns).toEqual(["packages/*", "apps/**", "!**/scripts"])
    expect(layout.workspaces.map((workspace) => workspace.dir)).toEqual([
      "apps/web",
      "packages/core",
      "packages/ui",
    ])
  })

  it("lets the packageManager field decide when no lock file does", () => {
    const base = { "package.json": "", ...members }
    const withManager = (packageManager: string): string =>
      JSON.stringify({ workspaces: ["packages/*"], packageManager })
    expect(layoutOf({ ...base, "package.json": withManager("yarn@4.1.0") }).manager).toBe("yarn")
    expect(layoutOf({ ...base, "package.json": withManager("pnpm@9.0.0") }).manager).toBe("pnpm")
    expect(layoutOf({ ...base, "package.json": withManager("npm@10.0.0") }).manager).toBe("npm")
  })

  it("picks pnpm from pnpm-lock.yaml and defaults to npm", () => {
    const root = JSON.stringify({ workspaces: ["packages/*"] })
    expect(layoutOf({ "package.json": root, "pnpm-lock.yaml": "", ...members }).manager).toBe(
      "pnpm",
    )
    expect(layoutOf({ "package.json": root, ...members }).manager).toBe("npm")
  })

  it("counts dev, peer and optional dependencies as edges", () => {
    const layout = layoutOf({
      "package.json": JSON.stringify({ workspaces: ["packages/*"] }),
      "packages/a/package.json": pkg("a"),
      "packages/b/package.json": JSON.stringify({ name: "b", devDependencies: { a: "*" } }),
      "packages/c/package.json": JSON.stringify({ name: "c", peerDependencies: { a: "*" } }),
      "packages/d/package.json": JSON.stringify({ name: "d", optionalDependencies: { a: "*" } }),
    })
    expect(layout.workspaces.map((workspace) => workspace.dependsOn)).toEqual([
      [],
      ["a"],
      ["a"],
      ["a"],
    ])
  })

  it("does not take the root package.json for a workspace", () => {
    const layout = layoutOf({
      "package.json": JSON.stringify({ name: "root", workspaces: ["*"] }),
      "a/package.json": pkg("a"),
    })
    expect(layout.workspaces.map((workspace) => workspace.name)).toEqual(["a"])
  })

  it.each([
    [
      "no root package.json",
      {},
      "No package.json at the repository root. Pass its text as the key package.json.",
    ],
    [
      "a root that is not JSON",
      { "package.json": "{" },
      "The root package.json is not valid JSON. Fix it, then read again.",
    ],
    [
      "a root that is null",
      { "package.json": "null" },
      "The root package.json is not valid JSON. Fix it, then read again.",
    ],
    [
      "a root that is a list",
      { "package.json": "[]" },
      "The root package.json is not valid JSON. Fix it, then read again.",
    ],
    ["no workspaces declared", { "package.json": "{}" }, NONE_IN_ROOT],
    ["workspaces that are null", { "package.json": '{"workspaces":null}' }, NONE_IN_ROOT],
    ["workspaces that are text", { "package.json": '{"workspaces":"a"}' }, NONE_IN_ROOT],
    [
      "workspaces.packages that is text",
      { "package.json": '{"workspaces":{"packages":"a"}}' },
      NONE_IN_ROOT,
    ],
    [
      "an empty pnpm list",
      { "package.json": "{}", "pnpm-workspace.yaml": "packages:\n" },
      "pnpm-workspace.yaml declares no workspaces. List them under packages:.",
    ],
    [
      "a workspace without a name",
      {
        "package.json": JSON.stringify({ workspaces: ["a"] }),
        "a/package.json": "{}",
      },
      'a/package.json has no "name". Give every workspace a unique name.',
    ],
    [
      "a workspace whose name is empty",
      { "package.json": '{"workspaces":["a"]}', "a/package.json": '{"name":""}' },
      'a/package.json has no "name". Give every workspace a unique name.',
    ],
    [
      "a workspace whose name is no text",
      { "package.json": '{"workspaces":["a"]}', "a/package.json": '{"name":7}' },
      'a/package.json has no "name". Give every workspace a unique name.',
    ],
    [
      "a workspace that is not JSON",
      {
        "package.json": JSON.stringify({ workspaces: ["a"] }),
        "a/package.json": "nope",
      },
      "a/package.json is not valid JSON. Fix it, then read again.",
    ],
    [
      "two workspaces with one name",
      {
        "package.json": JSON.stringify({ workspaces: ["*"] }),
        "a/package.json": pkg("x"),
        "b/package.json": pkg("x"),
      },
      'The name "x" is used by both a and b. Rename one of them.',
    ],
  ])("refuses %s, saying what to fix", (_label, files, message) => {
    expect(readWorkspaces(files)).toEqual({ ok: false, error: message })
  })

  it("reads only the list under packages:, whatever comes around it", () => {
    const { patterns } = layoutOf({
      "package.json": "{}",
      "a/package.json": pkg("a"),
      "pnpm-workspace.yaml": [
        "- under no key",
        "onlyBuiltDependencies:",
        "  - before",
        "packages: # the workspaces",
        "- a",
        "# a note",
        "",
        "  -   b/*  ",
        '  - "c"  # why c',
        "  - d#e",
        "  - 'f'g",
        "  - h'i'",
        "  note - j",
        "  - k - l",
        "ignoredBuiltDependencies:",
        "  - after",
      ].join("\r\n"),
    })
    expect(patterns).toEqual(["a", "b/*", "c", "d#e", "'f'g", "h'i'", "k - l"])
  })

  it("skips a workspaces entry that is no text", () => {
    expect(
      layoutOf({ "package.json": '{"workspaces":["a",7,null]}', "a/package.json": pkg("a") }),
    ).toEqual({
      manager: "npm",
      patterns: ["a"],
      workspaces: [{ name: "a", dir: "a", dependsOn: [] }],
    })
  })

  it.each([
    ["a leading ! only as an exclusion", ["b", "!a"], ["b"]],
    ["a trailing ! as part of the name", ["a!"], ["a!"]],
    ["an exclusion with ./ and slashes", ["*", "!./b//", "!./a!"], ["!a", "a", "dot./x", "xa"]],
    ["no first letter off an inclusion", ["xa", "a"], ["a", "xa"]],
    ["./ only at the start", ["dot./x"], ["dot./x"]],
    ["any number of trailing slashes", ["./a//"], ["a"]],
  ])("reads %s", (_label, workspaces, dirs) => {
    const files = Object.fromEntries(
      ["!a", "a", "a!", "b", "xa", "dot./x"].map((dir) => [`${dir}/package.json`, pkg(dir)]),
    )
    const layout = layoutOf({ ...files, "package.json": JSON.stringify({ workspaces }) })
    expect(layout.workspaces.map((workspace) => workspace.dir)).toEqual(
      dirs.filter((dir) => !(workspaces[0] === "*" && dir.includes("/"))),
    )
  })

  it("never takes an installed package for a workspace, and none depends on itself", () => {
    expect(
      layoutOf({
        "package.json": '{"workspaces":["packages/**"]}',
        "packages/a/package.json": pkg("a", { a: "*", b: "*", dep: "*" }),
        "packages/b/package.json": '{"name":"b","dependencies":null,"devDependencies":["a"]}',
        "packages/a/node_modules/dep/package.json": pkg("dep"),
      }).workspaces,
    ).toEqual([
      { name: "a", dir: "packages/a", dependsOn: ["b"] },
      { name: "b", dir: "packages/b", dependsOn: [] },
    ])
  })

  it("matches a pattern written with ./ and a trailing slash", () => {
    const layout = layoutOf({
      "package.json": JSON.stringify({ workspaces: ["./packages/*/"] }),
      ...members,
    })
    expect(layout.workspaces.map((workspace) => workspace.name)).toEqual(["@acme/core", "@acme/ui"])
  })
})

describe("getAffectedWorkspaces", () => {
  const layout = layoutOf({
    "package.json": JSON.stringify({ workspaces: ["packages/*", "apps/*", "tools/*"] }),
    ...members,
  })

  it("lists a workspace with a changed file and every workspace that depends on it", () => {
    expect(getAffectedWorkspaces(layout, ["packages/core/src/a.ts"])).toEqual({
      all: false,
      names: ["@acme/web", "@acme/core", "@acme/ui"],
    })
  })

  it("leaves out a workspace nothing changed reaches", () => {
    expect(getAffectedWorkspaces(layout, ["apps/web/index.ts"])).toEqual({
      all: false,
      names: ["@acme/web"],
    })
  })

  it("does not take a sibling directory with a shared prefix for the workspace", () => {
    expect(getAffectedWorkspaces(layout, ["packages/core-extra/a.ts"])).toEqual({
      all: true,
      names: ["@acme/web", "@acme/core", "@acme/ui", "@acme/scripts"],
    })
  })

  it("widens to every workspace when a file outside all of them changes", () => {
    const result = getAffectedWorkspaces(layout, ["package-lock.json"])
    expect(result.all).toBe(true)
    expect(result.names).toHaveLength(4)
  })

  it("lists none when nothing changed", () => {
    expect(getAffectedWorkspaces(layout, [])).toEqual({ all: false, names: [] })
  })

  it("follows a dependency chain more than one step", () => {
    expect(getAffectedWorkspaces(layout, ["packages/core/a.ts"]).names).toContain("@acme/web")
  })

  it("reaches both workspaces when one sits inside the other", () => {
    const nested = layoutOf({
      "package.json": '{"workspaces":["**"]}',
      "a/package.json": pkg("outer"),
      "a/inner/package.json": pkg("inner"),
      "b/package.json": pkg("user", { inner: "*" }),
      "c/package.json": pkg("other"),
    })
    expect(getAffectedWorkspaces(nested, ["a/inner/x.ts"])).toEqual({
      all: false,
      names: ["inner", "outer", "user"],
    })
  })

  it("stops on a dependency cycle", () => {
    const cyclic = layoutOf({
      "package.json": JSON.stringify({ workspaces: ["*"] }),
      "a/package.json": pkg("a", { b: "*" }),
      "b/package.json": pkg("b", { a: "*" }),
    })
    expect(getAffectedWorkspaces(cyclic, ["a/x.ts"]).names).toEqual(["a", "b"])
  })
})

describe("runWorkspaceContracts", () => {
  const layout = layoutOf({
    "package.json": JSON.stringify({ workspaces: ["packages/*", "apps/*", "tools/*"] }),
    ...members,
  })
  const pass: WorkspaceVerdict = { passed: true, checks: { lint: { outcome: "pass" } } }
  const fail: WorkspaceVerdict = {
    passed: false,
    checks: { lint: { outcome: "pass" }, test: { outcome: "fail" } },
  }

  it("runs every workspace in layout order when no changes are given", async () => {
    const ran: string[] = []
    const result = await runWorkspaceContracts({
      layout,
      run: (workspace) => {
        ran.push(workspace.name)
        return Promise.resolve(pass)
      },
    })
    expect(ran).toEqual(["@acme/web", "@acme/core", "@acme/ui", "@acme/scripts"])
    expect(result.passed).toBe(true)
    expect(result.skipped).toEqual([])
  })

  it("runs only the affected workspaces when changes are given", async () => {
    const ran: string[] = []
    const result = await runWorkspaceContracts({
      layout,
      changedFiles: ["tools/scripts/a.ts"],
      run: (workspace) => {
        ran.push(workspace.name)
        return Promise.resolve(pass)
      },
    })
    expect(ran).toEqual(["@acme/scripts"])
    expect(result.skipped).toEqual(["@acme/web", "@acme/core", "@acme/ui"])
  })

  it("fails the summary and names the failed checks of a workspace", async () => {
    const result = await runWorkspaceContracts({
      layout,
      run: (workspace) => Promise.resolve(workspace.name === "@acme/ui" ? fail : pass),
    })
    expect(result.passed).toBe(false)
    expect(result.workspaces["@acme/ui"]).toStrictEqual({
      passed: false,
      failedChecks: ["test"],
    })
    expect(result.workspaces["@acme/core"]).toEqual({ passed: true, failedChecks: [] })
  })

  it("carries the unfinished checks of an interrupted workspace", async () => {
    const result = await runWorkspaceContracts({
      layout,
      run: () => Promise.resolve({ ...fail, unfinished: ["test"] }),
    })
    expect(result.workspaces["@acme/ui"]?.unfinished).toEqual(["test"])
  })

  it("records a workspace whose contract throws as failed and keeps going", async () => {
    const result = await runWorkspaceContracts({
      layout,
      run: (workspace) =>
        workspace.name === "@acme/core"
          ? Promise.reject(new Error("bad config"))
          : Promise.resolve(pass),
    })
    expect(result.passed).toBe(false)
    expect(result.workspaces["@acme/core"]).toEqual({
      passed: false,
      failedChecks: [],
      error: "bad config",
    })
    expect(result.workspaces["@acme/web"]?.passed).toBe(true)
  })

  it.each([
    ["a string", "bad config", "bad config"],
    ["null", null, "null"],
  ])("records a workspace whose contract rejects with %s as failed", async (_, thrown, error) => {
    const result = await runWorkspaceContracts({
      layout,
      run: (workspace) =>
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a consumer's run may reject with anything.
        workspace.name === "@acme/core" ? Promise.reject(thrown) : Promise.resolve(pass),
    })
    expect(result.workspaces["@acme/core"]).toEqual({ passed: false, failedChecks: [], error })
    expect(result.workspaces["@acme/web"]?.passed).toBe(true)
  })

  it("passes when nothing needed to run", async () => {
    const result = await runWorkspaceContracts({
      layout,
      changedFiles: [],
      run: () => Promise.reject(new Error("must not run")),
    })
    expect(result.passed).toBe(true)
    expect(result.skipped).toHaveLength(4)
  })
})

describe("renderWorkspaceSummary", () => {
  it("prints one line per workspace and a total", () => {
    const text = renderWorkspaceSummary({
      passed: false,
      skipped: ["s"],
      workspaces: {
        a: { passed: true, failedChecks: [] },
        b: { passed: false, failedChecks: ["lint", "test"] },
        c: { passed: false, failedChecks: [], unfinished: ["test", "docs"] },
        d: { passed: false, failedChecks: [], error: "bad config" },
      },
    })
    expect(text).toBe(
      [
        "[PASS] a",
        "[FAIL] b: failed lint, test",
        "[FAIL] c: did not finish test, docs",
        "[FAIL] d: bad config",
        "[SKIP] s: nothing it depends on changed",
        "1 of 4 workspaces passed; 1 skipped.",
      ].join("\n"),
    )
  })
})

describe("readWorkspaces on a hostile pattern", () => {
  it("reads a pattern with a long run of slashes in linear time", () => {
    // The bound is far above the milliseconds this takes. A quadratic scan of the run takes over a minute.
    const started = performance.now()
    const workspaces = [`${"/".repeat(200_000)}a`]
    expect(layoutOf({ "package.json": JSON.stringify({ workspaces }) }).workspaces).toEqual([])
    expect(performance.now() - started).toBeLessThan(5000)
  })
})
