// Every place shipped code fails is listed in .repo-contract/error-inventory.json with a code from
// errors/catalog.json.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it } from "vitest"
import { INVENTORY, refreshInventory, scanSites } from "../../../scripts/error-inventory.mjs"

const root = fileURLToPath(new URL("../../..", import.meta.url))

interface Site {
  readonly file: string
  readonly line: number
  readonly function: string
  readonly form: string
  readonly raises: string
  readonly message: string
  readonly code: string | readonly string[] | null
  readonly note?: string
}

interface Entry {
  readonly category: string
  readonly audience?: string
  readonly publicMessage?: string
  readonly troubleshooting: { readonly text: string; readonly action: string } | null
  readonly developerFix: string
  readonly alias?: string
  readonly surfaces?: readonly string[]
  readonly retry?: { readonly retryable: boolean | "unknown" }
}

const sites = (JSON.parse(readFileSync(path.join(root, INVENTORY), "utf8")) as { sites: Site[] })
  .sites
const catalog = JSON.parse(readFileSync(path.join(root, "errors/catalog.json"), "utf8")) as {
  namespace: string
  docsBase: string
  owner: string
  groups: string[]
  errors: Record<string, Entry>
}

// The categories and troubleshooting actions an entry may use.
const CATEGORIES = [
  "validation",
  "authentication",
  "authorization",
  "payment",
  "network",
  "database",
  "timeout",
  "cancellation",
  "configuration",
  "conflict",
  "not-found",
  "rate-limit",
  "resource-exhausted",
  "unavailable",
  "integrity",
  "serialization",
  "runtime",
  "unknown",
]
const ACTIONS = [
  "retry",
  "retry-later",
  "wait",
  "fix-input",
  "check-connection",
  "sign-in",
  "use-another-method",
  "contact-support",
]
// The entry fields this catalog uses.
const FIELDS = [
  "category",
  "audience",
  "publicMessage",
  "troubleshooting",
  "developerFix",
  "alias",
  "surfaces",
  "retry",
]
/** Sites that raise no catalog error of their own; each says why in its note. */
const DISPOSITIONS = ["verdict", "internal", "passthrough"]

const codesOf = (site: Site): readonly string[] =>
  site.code === null ? [] : typeof site.code === "string" ? [site.code] : site.code

describe("the error inventory", () => {
  it("is current with the failure sites in src", () => {
    const { text } = refreshInventory(root) as { text: string }
    expect(readFileSync(path.join(root, INVENTORY), "utf8")).toBe(text)
  })

  it("gives every site a code", () => {
    expect(sites.filter((site) => codesOf(site).length === 0).map((site) => site.file)).toEqual([])
  })

  it("uses only codes the catalog defines, or a disposition with a note", () => {
    const wrong = sites.flatMap((site) =>
      codesOf(site)
        .filter((code) =>
          DISPOSITIONS.includes(code) ? site.note === undefined : !(code in catalog.errors),
        )
        .map((code) => `${site.file}:${String(site.line)} ${code}`),
    )
    expect(wrong).toEqual([])
  })

  it("leaves no catalog code without a site", () => {
    const used = new Set(sites.flatMap(codesOf))
    expect(Object.keys(catalog.errors).filter((code) => !used.has(code))).toEqual([])
  })
})

describe("the error catalog", () => {
  it("has exactly the expected fields, for the REPO_CONTRACT namespace", () => {
    expect(Object.keys(catalog).sort()).toEqual([
      "docsBase",
      "errors",
      "groups",
      "namespace",
      "owner",
    ])
    expect(catalog.namespace).toBe("REPO_CONTRACT")
  })

  it.each(Object.entries(catalog.errors))("%s is a valid entry", (code, entry) => {
    expect(code).toMatch(/^[A-Z][A-Z0-9_]*$/)
    expect(Object.keys(entry).filter((key) => !FIELDS.includes(key))).toEqual([])
    expect(CATEGORIES).toContain(entry.category)
    expect(entry.developerFix.trim()).not.toBe("")
    if (entry.audience !== "maintainer") expect(entry.publicMessage?.trim()).toBeTruthy()
    if (entry.troubleshooting !== null) {
      expect(entry.troubleshooting.text.trim()).not.toBe("")
      expect(ACTIONS).toContain(entry.troubleshooting.action)
    }
  })

  it("keeps each error class's code as the alias of its entry", () => {
    const source = readFileSync(path.join(root, "src/errors.ts"), "utf8")
    const classCodes = [...source.matchAll(/readonly code = "(REPO_CONTRACT_[A-Z_]+)"/g)].map(
      (match) => match[1],
    )
    expect(classCodes).toHaveLength(9)
    const aliases = Object.entries(catalog.errors).map(([code, entry]) => [entry.alias, code])
    for (const classCode of classCodes) {
      expect(aliases).toContainEqual([classCode, classCode?.replace(/^REPO_CONTRACT_/, "")])
    }
  })
})

describe("scanSites", () => {
  let dir: string | undefined
  afterEach(() => {
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  })

  const project = (text: string): string => {
    dir = mkdtempSync(path.join(os.tmpdir(), "rc-inventory-"))
    mkdirSync(path.join(dir, "src"))
    writeFileSync(path.join(dir, "src", "a.ts"), text)
    return dir
  }

  it("finds throws, rejections and result failures, with their function and message", () => {
    const at = project(
      [
        "export function f(n: number) {",
        "  if (n < 0) throw new RangeError(`n must be at least 0, not ${n}.`)",
        '  return Promise.reject(new Error("no"))',
        "}",
        'export const g = () => ({ ok: false, error: "bad input" })',
      ].join("\n"),
    )
    expect(scanSites(at)).toEqual([
      {
        file: "src/a.ts",
        line: 2,
        function: "f",
        form: "throw",
        raises: "RangeError",
        message: "n must be at least 0, not ${}.",
      },
      {
        file: "src/a.ts",
        line: 3,
        function: "f",
        form: "Promise.reject",
        raises: "Error",
        message: "no",
      },
      {
        file: "src/a.ts",
        line: 5,
        function: "g",
        form: "result",
        raises: "{ ok: false }",
        message: "bad input",
      },
    ])
  })

  it("keeps a site's code when its line moves, and leaves a new site without one", () => {
    const at = project('export function f() {\n  throw new TypeError("x")\n}\n')
    mkdirSync(path.join(at, ".repo-contract"))
    const first = refreshInventory(at) as { sites: Site[] }
    const coded = { sites: first.sites.map((site) => ({ ...site, code: "INVALID_ARGUMENT" })) }
    writeFileSync(path.join(at, INVENTORY), JSON.stringify(coded))
    writeFileSync(
      path.join(at, "src", "a.ts"),
      '\n\nexport function f() {\n  throw new TypeError("x")\n}\nexport function h() {\n  throw new Error("y")\n}\n',
    )
    const { sites: moved, uncoded } = refreshInventory(at) as { sites: Site[]; uncoded: Site[] }
    expect(moved.map((site) => [site.line, site.code])).toEqual([
      [4, "INVALID_ARGUMENT"],
      [7, null],
    ])
    expect(uncoded).toHaveLength(1)
  })
})
