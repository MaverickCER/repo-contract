import path from "node:path"
import { describe, expect, it } from "vitest"
import * as ts from "typescript"
import { parseScanArgs, runScanCommand } from "../../../bin/scan-command.mjs"
import {
  SECURITY_NETWORK_USAGE,
  parseSecurityNetworkArgs,
  runSecurityNetwork,
} from "../../../bin/security-network-cli.mjs"
import {
  SUPPRESSION_GOVERNANCE_USAGE,
  parseSuppressionGovernanceArgs,
  runSuppressionGovernance,
} from "../../../bin/suppression-governance-cli.mjs"
import * as helpers from "../../../src/helpers/index.js"
import type { ExceptionScanCapabilities } from "../../../src/helpers/index.js"

type Files = Record<string, string>

/** In-memory file and registry access: a map of path to text, with a registry that is a plain record list. */
function memory(files: Files, registry: { written: unknown[] | undefined; failWith?: string }) {
  const capabilities: ExceptionScanCapabilities = {
    readDirectory: (directory) => {
      const prefix = directory === "." ? "" : `${directory}/`
      const names = new Map<string, "file" | "directory">()
      for (const file of Object.keys(files)) {
        if (!file.startsWith(prefix)) continue
        const [head, ...rest] = file.slice(prefix.length).split("/")
        names.set(head ?? "", rest.length === 0 ? "file" : "directory")
      }
      return Promise.resolve([...names].map(([name, kind]) => ({ name, kind })))
    },
    readFile: (file) => Promise.resolve(files[file] ?? ""),
    loadRegistry: (_path, schema) => {
      const validated = schema["~standard"].validate([])
      return Promise.resolve({ ok: true, records: (validated as { value: never[] }).value })
    },
    writeRegistry: (_path, records) => {
      registry.written = [...records]
      return Promise.resolve(
        registry.failWith === undefined ? { ok: true } : { ok: false, error: registry.failWith },
      )
    },
  }
  return capabilities
}

async function invoke(
  run: (input: Record<string, unknown>) => Promise<number>,
  argv: string[],
  extra: Record<string, unknown> = {},
  files: Files = {},
  registry: { written: unknown[] | undefined; failWith?: string } = { written: undefined },
) {
  const out: string[] = []
  const err: string[] = []
  const created: string[] = []
  const code = await run({
    argv,
    cwd: "/work",
    version: "9.9.9",
    stdout: (text: string) => out.push(text),
    stderr: (text: string) => err.push(text),
    engine: helpers,
    checkDirectory: () => undefined,
    loadTypeScript: () => Promise.resolve(ts),
    createCapabilities: (dir: string) => {
      created.push(dir)
      return memory(files, registry)
    },
    ...extra,
  })
  return { code, stdout: out.join(""), stderr: err.join(""), created, registry }
}

describe("parseScanArgs", () => {
  const defaults = { sources: ["src"], registry: "r.json" }

  it("uses the defaults when no option is given", () => {
    expect(parseScanArgs([], defaults)).toEqual({
      kind: "run",
      options: { sources: ["src"], registry: "r.json" },
    })
  })

  it("copies the default sources, so a caller cannot change them", () => {
    const parsed = parseScanArgs([], defaults)
    if (parsed.kind !== "run") throw new Error("expected run")
    parsed.options.sources.push("x")
    expect(defaults.sources).toEqual(["src"])
  })

  it("takes -C as the same option as --cwd, like every other repo-contract command", () => {
    expect(parseScanArgs(["-C", "sub"], defaults)).toEqual({
      kind: "run",
      options: { sources: ["src"], registry: defaults.registry, cwd: "sub" },
    })
  })

  it("accepts --json, which changes nothing because the evidence is always JSON", () => {
    expect(parseScanArgs(["--json"], defaults)).toEqual(parseScanArgs([], defaults))
  })

  it("collects every --source, takes --registry and --cwd, and accepts the --name=value form", () => {
    expect(
      parseScanArgs(["--source", "a", "--source=b", "--registry", "x.json", "--cwd=sub"], defaults),
    ).toEqual({
      kind: "run",
      options: { sources: ["a", "b"], registry: "x.json", cwd: "sub" },
    })
  })

  it.each([
    ["--help", "help"],
    ["-h", "help"],
    ["--version", "version"],
    ["-V", "version"],
  ])("%s asks for %s", (flag, kind) => {
    expect(parseScanArgs([flag], defaults)).toEqual({ kind })
  })

  it("rejects an unknown option, a missing value and a stray argument", () => {
    expect(parseScanArgs(["--nope"], defaults)).toEqual({
      kind: "error",
      message: "unknown option '--nope'",
    })
    expect(parseScanArgs(["--source"], defaults)).toEqual({
      kind: "error",
      message: "option '--source' needs a value",
    })
    expect(parseScanArgs(["stray"], defaults)).toEqual({
      kind: "error",
      message: "unexpected argument 'stray'",
    })
  })

  it.each([
    ["--source", "../outside"],
    ["--source", "/etc"],
    ["--source", "C:\\x"],
    ["--source", "a/../../b"],
    ["--registry", "../r.json"],
    ["--registry", "/abs.json"],
  ])("rejects %s %s as a path outside the repository", (option, value) => {
    expect(parseScanArgs([`${option}=${value}`], defaults)).toEqual({
      kind: "error",
      message: `option '${option}' needs a path inside the repository, not '${value}'`,
    })
  })

  it("accepts a path that only contains dots in a name", () => {
    expect(parseScanArgs(["--source", "a..b", "--source", "."], defaults)).toMatchObject({
      kind: "run",
      options: { sources: ["a..b", "."] },
    })
  })
})

describe("the command parsers", () => {
  it("default security-network to src and its registry", () => {
    expect(parseSecurityNetworkArgs([])).toEqual({
      kind: "run",
      options: { sources: ["src"], registry: ".repo-contract/exceptions/security-network.json" },
    })
  })

  it("default suppression-governance to the whole project and its registry", () => {
    expect(parseSuppressionGovernanceArgs([])).toEqual({
      kind: "run",
      options: { sources: ["."], registry: ".repo-contract/exceptions/disable-comments.json" },
    })
  })

  it("list in --help only the options their parsers accept", () => {
    for (const [usage, parse] of [
      [SECURITY_NETWORK_USAGE, parseSecurityNetworkArgs],
      [SUPPRESSION_GOVERNANCE_USAGE, parseSuppressionGovernanceArgs],
    ] as const) {
      for (const flag of ["--source", "--registry", "--cwd", "-C"]) {
        // `-C` and `--cwd` share one line: `  -C, --cwd <dir>`.
        expect(usage).toMatch(new RegExp(`^ {2}(?:-C, )?${flag}[ ,]`, "m"))
        expect(parse([flag])).toEqual({ kind: "error", message: `option '${flag}' needs a value` })
      }
    }
  })
})

describe("runScanCommand", () => {
  const spec = (overrides: Record<string, unknown> = {}) => ({
    name: "demo",
    usage: "USAGE TEXT",
    defaults: { sources: ["src"], registry: "r.json" },
    scan: () => Promise.resolve({}),
    failed: () => false,
    notice: () => undefined,
    ...overrides,
  })
  const base = (extra: Record<string, unknown> = {}) => ({
    argv: [] as string[],
    cwd: "/work",
    version: "9.9.9",
    stdout: () => undefined,
    stderr: () => undefined,
    checkDirectory: () => undefined,
    loadTypeScript: () => Promise.resolve(ts),
    createCapabilities: () => ({ marker: true }),
    ...extra,
  })

  it("prints its help on stdout and exits 0", async () => {
    const out: string[] = []
    const code = await runScanCommand(
      base({ argv: ["--help"], stdout: (text: string) => out.push(text) }),
      spec(),
    )
    expect([code, out]).toEqual([0, ["USAGE TEXT\n"]])
  })

  it("prints its version on stdout and exits 0", async () => {
    const out: string[] = []
    const code = await runScanCommand(
      base({ argv: ["-V"], stdout: (text: string) => out.push(text) }),
      spec(),
    )
    expect([code, out]).toEqual([0, ["9.9.9\n"]])
  })

  it("reports a usage error on stderr, with a pointer, and exits 2", async () => {
    const err: string[] = []
    const code = await runScanCommand(
      base({ argv: ["--nope"], stderr: (text: string) => err.push(text) }),
      spec(),
    )
    expect([code, err]).toEqual([
      2,
      [
        "repo-contract demo: unknown option '--nope'\nTry 'repo-contract demo --help' for more information.\n",
      ],
    ])
  })

  it("--dry-run scans and prints the evidence but writes no registry, and says so", async () => {
    const out: string[] = []
    const err: string[] = []
    const written: unknown[] = []
    const code = await runScanCommand(
      base({
        argv: ["--dry-run"],
        stdout: (text: string) => out.push(text),
        stderr: (text: string) => err.push(text),
        createCapabilities: () => ({
          readFile: () => "kept",
          writeRegistry: (records: unknown) => {
            written.push(records)
            return Promise.resolve({ ok: true })
          },
          holdRegistry: () => {
            written.push("a hold")
            return Promise.resolve({ ok: true, release: () => Promise.resolve() })
          },
        }),
      }),
      spec({
        scan: async (input: {
          capabilities: {
            readFile: () => unknown
            writeRegistry: (records: unknown) => unknown
            holdRegistry?: () => unknown
          }
        }) => {
          // A dry run holds nothing: a hold creates the registry folder and a lock file.
          expect(input.capabilities.holdRegistry).toBeUndefined()
          const write = await input.capabilities.writeRegistry(["stub"])
          return { read: input.capabilities.readFile(), write, scaffoldedIds: ["a"] }
        },
        notice: (evidence: { scaffoldedIds: string[] }) =>
          `Scaffolded ${evidence.scaffoldedIds.length}`,
      }),
    )
    expect(code).toBe(0)
    expect(written).toEqual([])
    expect(JSON.parse(out.join(""))).toEqual({
      read: "kept",
      write: { ok: true },
      scaffoldedIds: ["a"],
    })
    expect(err.join("")).toBe(
      "repo-contract demo: --dry-run: the registry was not written. Without --dry-run: Scaffolded 1\n",
    )
  })

  it("parses --dry-run and documents it in both commands", () => {
    expect(parseScanArgs(["--dry-run"], { sources: ["src"], registry: "r.json" })).toMatchObject({
      kind: "run",
      options: { dryRun: true },
    })
    expect(SECURITY_NETWORK_USAGE).toContain("  --dry-run ")
    expect(SUPPRESSION_GOVERNANCE_USAGE).toContain("  --dry-run ")
  })

  it("hands the engine the loaded compiler, the folders, the registry and the capabilities for --cwd", async () => {
    const out: string[] = []
    const dirs: string[] = []
    const code = await runScanCommand(
      base({
        argv: ["--cwd", "sub", "--source", "lib"],
        stdout: (text: string) => out.push(text),
        createCapabilities: (dir: string) => {
          dirs.push(dir)
          return { marker: true }
        },
      }),
      spec({
        scan: (input: Record<string, unknown>) =>
          Promise.resolve({
            usedTs: input.ts === ts,
            sources: input.sources,
            registryPath: input.registryPath,
            capabilities: input.capabilities,
          }),
      }),
    )
    expect(code).toBe(0)
    expect(dirs).toEqual([path.resolve("/work/sub")])
    expect(JSON.parse(out.join(""))).toEqual({
      usedTs: true,
      sources: ["lib"],
      registryPath: "r.json",
      capabilities: { marker: true },
    })
    expect(out.join("").endsWith("\n")).toBe(true)
  })

  it("prints the evidence even when it says the scan failed, and exits 1", async () => {
    const out: string[] = []
    const code = await runScanCommand(
      base({ stdout: (text: string) => out.push(text) }),
      spec({ scan: () => Promise.resolve({ bad: true }), failed: (e: { bad: boolean }) => e.bad }),
    )
    expect([code, out.join("")]).toEqual([1, '{"bad":true}\n'])
  })

  it("writes the notice to stderr and nothing else there", async () => {
    const err: string[] = []
    await runScanCommand(
      base({ stderr: (text: string) => err.push(text) }),
      spec({ scan: () => Promise.resolve({}), notice: () => "note" }),
    )
    expect(err).toEqual(["note\n"])
  })

  it("exits 1 with the problem when the directory is not usable", async () => {
    const err: string[] = []
    const code = await runScanCommand(
      base({
        stderr: (text: string) => err.push(text),
        checkDirectory: () => "the directory x does not exist",
      }),
      spec(),
    )
    expect([code, err]).toEqual([1, ["repo-contract demo: the directory x does not exist\n"]])
  })

  it("exits 1 when the directory check throws", async () => {
    const err: string[] = []
    const code = await runScanCommand(
      base({
        stderr: (text: string) => err.push(text),
        checkDirectory: () => {
          throw new Error("boom")
        },
      }),
      spec(),
    )
    expect([code, err]).toEqual([1, ["repo-contract demo: failed: boom\n"]])
  })

  it("checks the resolved directory", async () => {
    const seen: string[] = []
    await runScanCommand(
      base({ argv: ["--cwd", "sub"], checkDirectory: (dir: string) => void seen.push(dir) }),
      spec({ scan: () => Promise.resolve({}) }),
    )
    expect(seen).toEqual([path.resolve("/work/sub")])
  })

  it("exits 1 with an install hint when the project's TypeScript cannot be loaded", async () => {
    const err: string[] = []
    const code = await runScanCommand(
      base({
        stderr: (text: string) => err.push(text),
        loadTypeScript: () => Promise.reject(new Error("Cannot find module 'typescript'")),
      }),
      spec(),
    )
    expect(code).toBe(1)
    expect(err.join("")).toBe(
      `repo-contract demo: could not load TypeScript from ${path.resolve("/work")}: Cannot find module 'typescript'\nInstall it with: npm install --save-dev typescript\n`,
    )
  })

  it("exits 1 when the loaded TypeScript has no compiler API", async () => {
    const err: string[] = []
    const code = await runScanCommand(
      base({ stderr: (text: string) => err.push(text), loadTypeScript: () => Promise.resolve({}) }),
      spec(),
    )
    expect(code).toBe(1)
    expect(err.join("")).toBe(
      "repo-contract demo: the installed TypeScript has no compiler API (TypeScript 7 does not); install typescript@6 or earlier\n",
    )
  })

  it("exits 1 when the engine throws", async () => {
    const err: string[] = []
    const code = await runScanCommand(
      base({ stderr: (text: string) => err.push(text) }),
      spec({ scan: () => Promise.reject(new Error("disk full")) }),
    )
    expect([code, err]).toEqual([1, ["repo-contract demo: failed: disk full\n"]])
  })
})

describe("repo-contract security-network", () => {
  const clean = { "src/a.ts": "export const a = 1\n" }
  const dirty = { "src/a.ts": 'import http from "node:http"\nexport const a = http\n' }

  it("prints the evidence of a clean scan and exits 0, writing an empty registry", async () => {
    const { code, stdout, stderr, registry } = await invoke(runSecurityNetwork, [], {}, clean)
    expect(code).toBe(0)
    expect(stderr).toBe("")
    expect(JSON.parse(stdout)).toEqual({
      registryPath: ".repo-contract/exceptions/security-network.json",
      filesScanned: 1,
      findings: [],
      activeExceptions: {},
      staleExceptions: [],
      scaffoldedIds: [],
    })
    expect(registry.written).toEqual([])
  })

  it("reports a finding, scaffolds a stub and says so on stderr", async () => {
    const { code, stdout, stderr, registry } = await invoke(runSecurityNetwork, [], {}, dirty)
    const evidence = JSON.parse(stdout) as { scaffoldedIds: string[] }
    expect(code).toBe(0)
    expect(evidence.scaffoldedIds).toEqual([
      "security-network:restricted-module-import:src/a.ts:1:1",
    ])
    expect(stderr).toBe(
      "Scaffolded 1 exception stub(s) in .repo-contract/exceptions/security-network.json. Fill in every field and add the file to git before you run it again or commit.\n",
    )
    expect(registry.written).toHaveLength(1)
  })

  it("scans the folders it is given", async () => {
    const files = { ...clean, "lib/b.ts": 'import net from "net"\n' }
    const { stdout } = await invoke(runSecurityNetwork, ["--source", "lib"], {}, files)
    expect(JSON.parse(stdout)).toMatchObject({
      filesScanned: 1,
      findings: [{ file: "lib/b.ts", capability: "restricted-module-import" }],
    })
  })

  it("exits 1 and prints the registry error when the registry cannot be written", async () => {
    const { code, stdout } = await invoke(runSecurityNetwork, [], {}, clean, {
      written: undefined,
      failWith: "disk full",
    })
    expect(code).toBe(1)
    expect(JSON.parse(stdout)).toMatchObject({ registryError: ["disk full"] })
  })

  it("prints its help", async () => {
    const { code, stdout } = await invoke(runSecurityNetwork, ["--help"])
    expect([code, stdout]).toEqual([0, `${SECURITY_NETWORK_USAGE}\n`])
  })
})

describe("repo-contract suppression-governance", () => {
  const files = {
    "a.ts": "// eslint-disable-next-line no-console -- why\nconsole.log(1)\n",
    "node_modules/x/b.ts": "// eslint-disable-next-line no-console\n",
  }

  it("lists each suppression outside the excluded folders and scaffolds a stub", async () => {
    const { code, stdout, stderr, registry } = await invoke(runSuppressionGovernance, [], {}, files)
    const evidence = JSON.parse(stdout) as {
      ok: boolean
      findings: { file: string; rule: string[] }[]
      scaffoldedIds: string[]
    }
    expect(code).toBe(0)
    expect(evidence.ok).toBe(true)
    expect(evidence.findings.map((f) => [f.file, f.rule])).toEqual([["a.ts", ["no-console"]]])
    expect(evidence.scaffoldedIds).toEqual(["suppression:eslint:no-console:a.ts:1"])
    expect(stderr).toBe(
      'Scaffolded 1 exception stub(s) in .repo-contract/exceptions/disable-comments.json. Fill in "justification", "category" and "verificationMethod", and add the file to git before you run it again or commit.\n',
    )
    expect(registry.written).toHaveLength(1)
  })

  it("says nothing on stderr when no stub was added", async () => {
    const { code, stderr } = await invoke(
      runSuppressionGovernance,
      [],
      {},
      { "a.ts": "const a = 1\n" },
    )
    expect([code, stderr]).toEqual([0, ""])
  })

  it("exits 1 and prints ok:false when the registry cannot be written", async () => {
    const { code, stdout, stderr } = await invoke(runSuppressionGovernance, [], {}, files, {
      written: undefined,
      failWith: "disk full",
    })
    expect(code).toBe(1)
    expect(JSON.parse(stdout)).toEqual({
      ok: false,
      error: "Writing the suppression registry failed: disk full",
    })
    expect(stderr).toBe("")
  })

  it("prints its help", async () => {
    const { code, stdout } = await invoke(runSuppressionGovernance, ["--help"])
    expect([code, stdout]).toEqual([0, `${SUPPRESSION_GOVERNANCE_USAGE}\n`])
  })
})
