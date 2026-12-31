import { describe, expect, it } from "vitest"
import * as ts from "typescript"
import {
  NETWORK_CORE_MODULES,
  NETWORK_GLOBALS,
  NETWORK_THIRD_PARTY_PACKAGES,
  RESTRICTED_NAMED_IMPORTS,
} from "../../../src/helpers/network-surface.js"
import {
  NETWORK_CORE_MODULES as ESLINT_CORE_MODULES,
  NETWORK_GLOBALS as ESLINT_GLOBALS,
  NETWORK_THIRD_PARTY_PACKAGES as ESLINT_PACKAGES,
  RESTRICTED_NAMED_IMPORTS as ESLINT_NAMED,
} from "../../../scripts/security-network/network-surface.mjs"
import {
  createNetworkStub,
  scanNetworkFiles,
  scanNetworkSource,
  scanSecurityNetwork,
} from "../../../src/helpers/security-network-scan.js"
import type { ExceptionScanCapabilities } from "../../../src/helpers/index.js"
import {
  discoverSuppressionsInFile,
  scanSuppressions,
} from "../../../src/helpers/suppression-scan.js"

describe("the network surface", () => {
  it("equals the lists eslint.config.js reads, so the two layers ban the same things", () => {
    expect(NETWORK_CORE_MODULES).toEqual(ESLINT_CORE_MODULES)
    expect(NETWORK_THIRD_PARTY_PACKAGES).toEqual(ESLINT_PACKAGES)
    expect(RESTRICTED_NAMED_IMPORTS).toEqual(ESLINT_NAMED)
    expect(NETWORK_GLOBALS).toEqual(ESLINT_GLOBALS)
  })
})

interface Registry {
  records: readonly unknown[]
  errors?: readonly string[]
}

function capabilities(
  files: Record<string, string>,
  registry: Registry = { records: [] },
  overrides: Partial<ExceptionScanCapabilities> = {},
): ExceptionScanCapabilities & { written: unknown[][] } {
  const written: unknown[][] = []
  return {
    written,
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
    loadRegistry: () =>
      Promise.resolve(
        registry.errors === undefined
          ? ({ ok: true, records: registry.records } as never)
          : { ok: false, errors: registry.errors },
      ),
    writeRegistry: (_path, records) => {
      written.push([...records])
      return Promise.resolve({ ok: true })
    },
    ...overrides,
  }
}

/** Capabilities that log the order of hold, load, write and release. */
function heldCapabilities(
  files: Record<string, string>,
  order: string[],
): ExceptionScanCapabilities {
  const base = capabilities(files)
  return {
    ...base,
    holdRegistry: (registryPath) => {
      order.push(`hold ${registryPath}`)
      return Promise.resolve({
        ok: true,
        release: () => {
          order.push("release")
          return Promise.resolve()
        },
      })
    },
    loadRegistry: (registryPath, schema) => {
      order.push("load")
      return base.loadRegistry(registryPath, schema)
    },
    writeRegistry: (registryPath, records) => {
      order.push("write")
      return base.writeRegistry(registryPath, records)
    },
  }
}

/** Capabilities whose hold is refused, and that fail the test if the registry is read or written. */
function refusedCapabilities(files: Record<string, string>): ExceptionScanCapabilities {
  return capabilities(files, undefined, {
    holdRegistry: () => Promise.resolve({ ok: false, error: "reg.json.lock is held by process 7" }),
    loadRegistry: () => Promise.reject(new Error("read while not held")),
    writeRegistry: () => Promise.reject(new Error("written while not held")),
  })
}

describe("scanNetworkSource", () => {
  it("reads a .tsx and a .jsx file with JSX in it", () => {
    for (const name of ["a.tsx", "a.jsx"]) {
      const findings = scanNetworkSource(ts, name, 'const el = <a href="x" />\nimport("undici")\n')
      expect(findings.map((f) => [f.line, f.capability])).toEqual([[2, "restricted-module-import"]])
    }
  })

  it.each(["a.js", "a.mjs", "a.cjs"])("reads %s as JavaScript", (name) => {
    const findings = scanNetworkSource(ts, name, "const h = require('http')\nfetch('x')\n")
    expect(findings.map((f) => f.capability)).toEqual([
      "restricted-module-import",
      "restricted-global-usage",
    ])
  })

  it.each(["a.ts", "a.mts", "a.cts"])("reads %s as TypeScript", (name) => {
    const findings = scanNetworkSource(
      ts,
      name,
      "const x = <T,>(v: T): T => v\nnew WebSocket('x')\n",
    )
    expect(findings.map((f) => f.capability)).toEqual(["restricted-global-usage"])
  })

  it("reads <T>x as a type assertion only in TypeScript, and as JSX in every other kind", () => {
    const text = "const r = <any>fetch('x')\n"
    const found = (name: string) => scanNetworkSource(ts, name, text).map((f) => f.detail)
    expect(found("a.ts")).toEqual(['Uses global "fetch", which performs network I/O.'])
    for (const name of ["a.tsx", "a.jsx", "a.js", "a.mjs", "a.cjs", "A.JSX", "A.TSX"]) {
      expect(found(name)).toEqual([])
    }
  })

  it.each([
    ["fetch('x')", 'Uses global "fetch", which performs network I/O.'],
    ["new WebSocket('x')", 'Uses global "WebSocket", which performs network I/O.'],
    ["globalThis.fetch('x')", 'Uses global "globalThis.fetch", which performs network I/O.'],
    ["global.EventSource('x')", 'Uses global "global.EventSource", which performs network I/O.'],
    ['globalThis["fetch"]("x")', 'Uses global "globalThis.fetch", which performs network I/O.'],
    ["new global['WebSocket']('x')", 'Uses global "global.WebSocket", which performs network I/O.'],
  ])("finds %s and names the global as written", (text, detail) => {
    expect(scanNetworkSource(ts, "a.ts", text).map((f) => [f.capability, f.detail])).toEqual([
      ["restricted-global-usage", detail],
    ])
  })

  it.each([
    "window.fetch('x')",
    "a.globalThis.fetch('x')",
    "globalThis[name]('x')",
    "globalThis.other('x')",
    "globalThis['other']('x')",
    "'globalThis'['fetch']('x')",
    "fetchData('x')",
    "const fetch = 1",
  ])("leaves %s alone", (text) => {
    expect(scanNetworkSource(ts, "a.ts", text)).toEqual([])
  })

  it.each([
    ['import http from "node:http"', 'Imports "node:http", which performs network I/O.'],
    ['export * from "undici"', 'Imports "undici", which performs network I/O.'],
    [
      "const m = require(name)",
      "Module specifier is not a string literal and cannot be statically verified safe.",
    ],
    [
      "await import(`ws`)",
      "Module specifier is not a string literal and cannot be statically verified safe.",
    ],
  ])("describes %s exactly", (text, detail) => {
    expect(scanNetworkSource(ts, "a.ts", text).map((f) => f.detail)).toEqual([detail])
  })

  it("anchors a named createRequire import or re-export on the name, and a whole-module form on the statement", () => {
    const named = (from: string) =>
      `Imports "createRequire" from "${from}", which can synthesize dynamic module loading by a computed string.`
    const whole = (from: string) =>
      `Imports "${from}" in a form that exposes its whole module object (namespace, default, dynamic import, or require), including createRequire, which can synthesize dynamic module loading by a computed string.`
    const scan = (text: string) =>
      scanNetworkSource(ts, "a.ts", text).map((f) => [f.column, f.capability, f.detail])
    expect(scan('import { a, createRequire as cr } from "node:module"')).toEqual([
      [13, "restricted-named-import", named("node:module")],
    ])
    expect(scan('export { createRequire } from "module"')).toEqual([
      [10, "restricted-named-import", named("module")],
    ])
    expect(scan('export { builtinModules } from "module"')).toEqual([])
    expect(scan('import m, { builtinModules } from "module"')).toEqual([
      [1, "restricted-named-import", whole("module")],
    ])
    expect(scan('export * as m from "module"')).toEqual([
      [1, "restricted-named-import", whole("module")],
    ])
    expect(scan('import m from "node:module"')).toEqual([
      [1, "restricted-named-import", whole("node:module")],
    ])
  })

  it("labels each finding with its id, file, line and column", () => {
    const [finding] = scanNetworkSource(ts, "src/a.ts", '\n  import http from "http"\n')
    expect(finding).toMatchObject({
      id: "security-network:restricted-module-import:src/a.ts:2:3",
      file: "src/a.ts",
      line: 2,
      column: 3,
    })
  })
})

describe("scanNetworkFiles", () => {
  it("skips declaration files and reads only the folders it is given", async () => {
    const files = {
      "src/a.ts": "export const a = 1\n",
      "src/a.d.ts": 'import http from "http"\n',
      "src/b.d.mts": 'import http from "http"\n',
      "src/c.d.cts": 'import http from "http"\n',
      "src/D.D.TS": 'import http from "http"\n',
      "other/e.ts": 'import http from "http"\n',
    }
    const result = await scanNetworkFiles({
      ts,
      sources: ["src"],
      capabilities: capabilities(files),
    })
    expect(result).toEqual({ filesScanned: 1, findings: [] })
  })

  it("keeps findings in file order and then source order", async () => {
    const files = {
      "src/b.ts": 'import "undici"\nimport "ws"\n',
      "src/a.ts": 'import "got"\n',
    }
    const result = await scanNetworkFiles({
      ts,
      sources: ["src"],
      capabilities: capabilities(files),
    })
    expect(result.findings.map((f) => `${f.file}:${String(f.line)}`)).toEqual([
      "src/a.ts:1",
      "src/b.ts:1",
      "src/b.ts:2",
    ])
  })
})

describe("scanSecurityNetwork", () => {
  const input = (caps: ExceptionScanCapabilities) => ({
    ts,
    sources: ["src"],
    registryPath: "reg.json",
    capabilities: caps,
  })

  it("keeps a record whose finding is still there and adds none", async () => {
    const files = { "src/a.ts": 'import http from "http"\n' }
    const finding = scanNetworkSource(ts, "src/a.ts", files["src/a.ts"])[0]!
    const existing = { ...createNetworkStub(finding, finding.id), justification: "kept" }
    const caps = capabilities(files, { records: [existing] })
    const evidence = await scanSecurityNetwork(input(caps))
    expect(evidence.scaffoldedIds).toEqual([])
    expect(evidence.activeExceptions[finding.id]?.justification).toBe("kept")
    expect(caps.written).toEqual([[existing]])
  })

  it("reports a record whose finding is gone as stale, and keeps it in the registry", async () => {
    const gone = createNetworkStub(
      {
        id: "security-network:restricted-module-import:src/gone.ts:1:1",
        file: "src/gone.ts",
        line: 1,
        column: 1,
        capability: "restricted-module-import",
        detail: "",
      },
      "security-network:restricted-module-import:src/gone.ts:1:1",
    )
    const caps = capabilities({ "src/a.ts": "export {}\n" }, { records: [gone] })
    const evidence = await scanSecurityNetwork(input(caps))
    expect(evidence.staleExceptions).toEqual([gone])
    expect(caps.written).toEqual([[gone]])
  })

  it("collapses byte-identical findings to one", async () => {
    const files = { "src/a.ts": 'import "http"\nimport "http"\n', "src/b.ts": "" }
    const evidence = await scanSecurityNetwork(input(capabilities(files)))
    expect(evidence.findings.map((f) => f.line)).toEqual([1, 2])
  })

  it("returns the load errors, writes nothing and still lists the findings", async () => {
    const files = { "src/a.ts": 'import "http"\n' }
    const caps = capabilities(files, { records: [], errors: ["bad json"] })
    const evidence = await scanSecurityNetwork(input(caps))
    expect(evidence).toMatchObject({
      registryPath: "reg.json",
      filesScanned: 1,
      registryError: ["bad json"],
      activeExceptions: {},
      staleExceptions: [],
      scaffoldedIds: [],
    })
    expect(evidence.findings).toHaveLength(1)
    expect(caps.written).toEqual([])
  })

  it("returns the write error", async () => {
    const caps = capabilities({ "src/a.ts": "" }, undefined, {
      writeRegistry: () => Promise.resolve({ ok: false, error: "disk full" }),
    })
    expect((await scanSecurityNetwork(input(caps))).registryError).toEqual(["disk full"])
  })

  it("holds the registry from before it reads until after it writes", async () => {
    const order: string[] = []
    await scanSecurityNetwork(
      input(heldCapabilities({ "src/a.ts": 'import http from "http"\n' }, order)),
    )
    expect(order).toEqual(["hold reg.json", "load", "write", "release"])
  })

  it("reads and writes nothing when the registry cannot be held", async () => {
    const result = await scanSecurityNetwork(input(refusedCapabilities({ "src/a.ts": "" })))
    expect(result.registryError).toEqual(["reg.json.lock is held by process 7"])
  })

  const loadThroughSchema =
    (records: readonly unknown[]): ExceptionScanCapabilities["loadRegistry"] =>
    async (_path, schema) => {
      const result = await schema["~standard"].validate(records)
      return result.issues === undefined
        ? { ok: true, records: result.value }
        : { ok: false, errors: result.issues.map((issue) => issue.message) }
    }

  it("hands the loader a schema that turns each registry error into an issue", async () => {
    const caps = capabilities({ "src/a.ts": "" }, undefined, {
      loadRegistry: loadThroughSchema([{ id: "security-network:x" }]),
    })
    const { registryError } = await scanSecurityNetwork(input(caps))
    expect(registryError?.length).toBeGreaterThan(0)
    expect(registryError?.every((message) => message.startsWith("exceptions[0]"))).toBe(true)
    expect(caps.written).toEqual([])
  })

  it("hands the loader a schema that passes a valid registry through as records", async () => {
    const files = { "src/a.ts": 'import http from "http"\n' }
    const finding = scanNetworkSource(ts, "src/a.ts", files["src/a.ts"])[0]!
    const record = {
      ...createNetworkStub(finding, finding.id),
      justification: "Reviewed.",
      alternatives: "None.",
      remediation: "None needed.",
      method: "independent-human-review",
      exceptionType: "accepted-risk",
    }
    const caps = capabilities(files, undefined, { loadRegistry: loadThroughSchema([record]) })
    const evidence = await scanSecurityNetwork(input(caps))
    expect(evidence.registryError).toBeUndefined()
    expect(Object.keys(evidence.activeExceptions)).toEqual([finding.id])
  })

  it("collapses a finding reported twice into one", async () => {
    // A compiler that visits every child twice reports each finding twice, byte for byte.
    const twice: typeof ts = {
      ...ts,
      forEachChild: (node: ts.Node, visit: (child: ts.Node) => unknown) => {
        ts.forEachChild(node, (child) => {
          visit(child)
          visit(child)
        })
        return undefined
      },
    }
    const caps = capabilities({ "src/a.ts": 'import http from "http"\n' })
    const evidence = await scanSecurityNetwork({ ...input(caps), ts: twice })
    expect(evidence.findings.map((f) => f.id)).toEqual([
      "security-network:restricted-module-import:src/a.ts:1:1",
    ])
    expect(evidence.registryError).toBeUndefined()
    expect(evidence.scaffoldedIds).toEqual([
      "security-network:restricted-module-import:src/a.ts:1:1",
    ])
  })

  it("keeps two findings that share an id but differ, reports a registry error and writes nothing", async () => {
    // A compiler that places every node at line 1, column 1 gives two different imports one id.
    const onePlace: typeof ts = {
      ...ts,
      createSourceFile: (...args: Parameters<typeof ts.createSourceFile>) => {
        const file = ts.createSourceFile(...args)
        file.getLineAndCharacterOfPosition = () => ({ line: 0, character: 0 })
        return file
      },
    }
    const caps = capabilities({ "src/a.ts": 'import "http"\nimport "ws"\n' })
    const evidence = await scanSecurityNetwork({ ...input(caps), ts: onePlace })
    expect(evidence.findings.map((f) => f.detail)).toEqual([
      'Imports "http", which performs network I/O.',
      'Imports "ws", which performs network I/O.',
    ])
    expect(evidence.registryError).toEqual([
      expect.stringMatching(/^deriveId is not injective: findings at index 0 and 1 /),
    ])
    expect(evidence.scaffoldedIds).toEqual([])
    expect(caps.written).toEqual([])
  })
})

describe("discoverSuppressionsInFile", () => {
  it("scans .tsx and .jsx files with the JSX language variant", () => {
    const text = "const a = <div>{/* eslint-disable-next-line no-console */}</div>\n"
    for (const name of ["a.tsx", "a.JSX"]) {
      expect(discoverSuppressionsInFile(ts, name, text).map((s) => s.rule)).toEqual([
        ["no-console"],
      ])
    }
  })

  it("finds a comment after a template literal with a substitution", () => {
    const text = "const a = `x${1}y`\n// eslint-disable-next-line no-console\n"
    expect(discoverSuppressionsInFile(ts, "a.ts", text).map((s) => s.line)).toEqual([2])
  })
})

describe("scanSuppressions", () => {
  const input = (caps: ExceptionScanCapabilities) => ({
    ts,
    sources: ["."],
    registryPath: "reg.json",
    capabilities: caps,
  })

  it("returns ok:false naming the failure when a file cannot be read", async () => {
    const caps = capabilities({ "a.ts": "" }, undefined, {
      readFile: () => Promise.reject(new Error("EACCES")),
    })
    expect(await scanSuppressions(input(caps))).toEqual({
      ok: false,
      error: "Suppression discovery failed: EACCES",
    })
  })

  it("names a thrown value that is not an Error", async () => {
    const caps = capabilities({ "a.ts": "" }, undefined, {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the scan must name a rejection that is not an Error
      readFile: () => Promise.reject("plain"),
    })
    expect(await scanSuppressions(input(caps))).toEqual({
      ok: false,
      error: "Suppression discovery failed: plain",
    })
  })

  it("returns the registry's validation errors and writes nothing", async () => {
    const caps = capabilities({ "a.ts": "" }, { records: [], errors: ["bad"] })
    expect(await scanSuppressions(input(caps))).toEqual({
      ok: false,
      error: "reg.json failed to load and was left unchanged.",
      registryValidationErrors: ["bad"],
    })
    expect(caps.written).toEqual([])
  })

  it("hands the loader a schema that turns each registry error into an issue", async () => {
    const caps = capabilities({ "a.ts": "" }, undefined, {
      loadRegistry: async (_path, schema) => {
        const result = await schema["~standard"].validate([{ id: "suppression:x" }])
        return result.issues === undefined
          ? { ok: true, records: result.value }
          : { ok: false, errors: result.issues.map((issue) => issue.message) }
      },
    })
    const result = await scanSuppressions(input(caps))
    expect(result).toMatchObject({ ok: false })
    const errors = (result as { registryValidationErrors?: readonly string[] })
      .registryValidationErrors
    expect(errors?.length).toBeGreaterThan(0)
    expect(errors?.every((message) => message.startsWith("exceptions[0]"))).toBe(true)
  })

  it("returns an integrity failure when two different directives share an id", async () => {
    const files = { "a.ts": "/* eslint-disable a */ /* eslint-disable a -- why */\n" }
    const result = await scanSuppressions(input(capabilities(files)))
    expect(result.ok).toBe(false)
    expect(result).toMatchObject({
      error: expect.stringContaining("Suppression registry integrity failure:") as unknown,
    })
  })

  it("collapses two byte-identical directives to one finding", async () => {
    const files = { "a.ts": "/* eslint-disable a */ /* eslint-disable a */\n" }
    const result = await scanSuppressions(input(capabilities(files)))
    expect(result.ok && result.findings).toHaveLength(1)
  })

  it("returns the write error", async () => {
    const caps = capabilities({ "a.ts": "" }, undefined, {
      writeRegistry: () => Promise.resolve({ ok: false, error: "disk full" }),
    })
    expect(await scanSuppressions(input(caps))).toEqual({
      ok: false,
      error: "Writing the suppression registry failed: disk full",
    })
  })

  it("holds the registry from before it reads until after it writes", async () => {
    const order: string[] = []
    await scanSuppressions(
      input(heldCapabilities({ "a.ts": "// eslint-disable-next-line x\n" }, order)),
    )
    expect(order).toEqual(["hold reg.json", "load", "write", "release"])
  })

  it("reads and writes nothing when the registry cannot be held", async () => {
    expect(await scanSuppressions(input(refusedCapabilities({ "a.ts": "" })))).toEqual({
      ok: false,
      error: "reg.json.lock is held by process 7",
    })
  })

  it("releases the hold when the write fails", async () => {
    const order: string[] = []
    const caps = heldCapabilities({ "a.ts": "" }, order)
    await scanSuppressions(
      input({
        ...caps,
        writeRegistry: () => {
          order.push("write")
          return Promise.resolve({ ok: false, error: "disk full" })
        },
      }),
    )
    expect(order).toEqual(["hold reg.json", "load", "write", "release"])
  })

  it("returns every finding with its record, none stale, and the ids it scaffolded", async () => {
    const caps = capabilities({ "a.ts": "// @ts-expect-error: reason\nconst x: number = ''\n" })
    const result = await scanSuppressions(input(caps))
    expect(result).toMatchObject({
      ok: true,
      registryPath: "reg.json",
      staleExceptions: [],
      scaffoldedIds: ["suppression:typescript:@ts-expect-error:a.ts:1"],
    })
    expect(caps.written).toHaveLength(1)
  })
})
