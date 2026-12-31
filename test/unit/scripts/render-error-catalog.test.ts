import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import * as errors from "../../../src/errors.js"
import {
  parseErrors,
  renderCatalog,
  renderErrorCatalog,
  renderErrorPages,
  verifyErrorPages,
  writeErrorPages,
} from "../../../scripts/render-error-catalog.mjs"

const root = fileURLToPath(new URL("../../..", import.meta.url))
const source = readFileSync(path.join(root, "src/errors.ts"), "utf8")

describe("the error catalog", () => {
  it("reports a stale or missing page in check mode and writes it otherwise", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "catalog-"))
    mkdirSync(path.join(dir, "src"))
    mkdirSync(path.join(dir, "docs"))
    writeFileSync(path.join(dir, "src/errors.ts"), source)
    expect(renderErrorCatalog({ root: dir, check: true })).toEqual({ stale: true })
    expect(renderErrorCatalog({ root: dir })).toEqual({ stale: false })
    expect(renderErrorCatalog({ root: dir, check: true })).toEqual({ stale: false })
    writeFileSync(path.join(dir, "docs/errors.md"), "old\n")
    expect(renderErrorCatalog({ root: dir, check: true })).toEqual({ stale: true })
  })

  it("renders one section per code with its class, cause and fix", () => {
    const page = renderCatalog([
      { name: "AError", code: "REPO_CONTRACT_A", when: "A happens.", todo: "Do B." },
    ])
    expect(page).toBe(
      [
        "# Error codes",
        "",
        "Every error repo-contract throws carries a stable `code`. This page is generated from `src/errors.ts`; each section is one code, what causes it and what to do.",
        "",
        "## REPO_CONTRACT_A",
        "",
        "Class: `AError`.",
        "",
        "**When it is thrown.** A happens.",
        "",
        "**What to do.** Do B.",
        "",
        "Next: [Troubleshooting](../GUIDE.md#troubleshooting)",
        "",
      ].join("\n"),
    )
  })

  it("joins a wrapped summary into one line and writes emphasis with underscores", () => {
    const [entry] = parseErrors(
      [
        "/** @public */",
        "export class Base extends Error {}",
        "/**",
        " * A *bad* thing happened",
        " * on two lines.",
        " * @remarks",
        " * Fix it.",
        " * @public",
        " */",
        "export class AError extends Base {",
        '  readonly code = "REPO_CONTRACT_A"',
        "}",
        "class Hidden extends Base {",
        '  readonly code = "REPO_CONTRACT_HIDDEN"',
        "}",
        "export class NoCode extends Base {}",
        "export class NotLiteral extends Base {",
        "  readonly code = String(1)",
        "}",
      ].join("\n"),
    ).map((e) => e)
    expect(entry).toEqual({
      name: "AError",
      code: "REPO_CONTRACT_A",
      when: "A _bad_ thing happened on two lines.",
      todo: "Fix it.",
    })
  })
})

interface Catalog {
  namespace: string
  docsBase: string
  errors: Record<string, { alias?: string; publicMessage?: string; developerFix: string }>
}

const catalog = JSON.parse(readFileSync(path.join(root, "errors/catalog.json"), "utf8")) as Catalog

describe("the error pages written at deploy", () => {
  function written(): string {
    const outDir = mkdtempSync(path.join(os.tmpdir(), "error-pages-"))
    writeErrorPages({ root, outDir })
    return outDir
  }

  it("writes exactly one page per catalog code plus an index, each sound", () => {
    const outDir = written()
    const files = [...writeErrorPages({ root, outDir })].sort()
    const codes = Object.keys(catalog.errors)
    expect(codes.length).toBeGreaterThan(0)
    expect(files).toEqual(
      [
        "errors/index.html",
        ...codes.map((code) => `errors/${catalog.namespace}.${code}/index.html`),
      ]
        .map((file) => file.split("/").join(path.sep))
        .sort(),
    )
    expect(verifyErrorPages({ catalog, outDir })).toEqual([])
    rmSync(outDir, { recursive: true, force: true })
  })

  it("has a page at every error's docs link", () => {
    const outDir = written()
    const thrown = Object.values(errors).filter(
      (value): value is typeof errors.RepoContractError =>
        typeof value === "function" && value.prototype instanceof errors.RepoContractError,
    )
    expect(thrown.length).toBeGreaterThan(0)
    for (const ErrorClass of thrown) {
      const instanceDocs = (
        Reflect.construct(ErrorClass, ["id", "x", "y"]) as errors.RepoContractError
      ).docs
      expect(instanceDocs.startsWith(`${catalog.docsBase}/`)).toBe(true)
      const folder = instanceDocs.slice(catalog.docsBase.length + 1)
      expect(folder.endsWith("/")).toBe(true)
      expect(readFileSync(path.join(outDir, "errors", folder, "index.html"), "utf8")).toContain(
        `<h1>${folder.slice(0, -1)}</h1>`,
      )
    }
    rmSync(outDir, { recursive: true, force: true })
  })

  it("escapes catalog text, so a page holds no markup from it", () => {
    const html = renderErrorPages(
      {
        namespace: "NS",
        docsBase: "https://example.test/errors",
        errors: {
          BAD: { publicMessage: '<script>alert("x")</script>', developerFix: "Use `a & b`." },
        },
      },
      [],
    )
    const page = html.get("NS.BAD/index.html") ?? ""
    expect(page).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;")
    expect(page).toContain("<code>a &amp; b</code>")
    expect(page).not.toMatch(/<script\b/)
    expect(html.get("index.html")).toContain('<a href="NS.BAD/">NS.BAD</a>')
  })

  it.each([
    [
      "a removed page",
      (dir: string) => {
        rmSync(path.join(dir, "errors", `${catalog.namespace}.INVALID_CONFIG`), { recursive: true })
      },
      [`missing page: errors/${catalog.namespace}.INVALID_CONFIG/index.html`],
    ],
    [
      "an extra page",
      (dir: string) => {
        mkdirSync(path.join(dir, "errors", `${catalog.namespace}.NOT_A_CODE`))
        writeFileSync(
          path.join(dir, "errors", `${catalog.namespace}.NOT_A_CODE`, "index.html"),
          "x",
        )
      },
      [`extra entry: errors/${catalog.namespace}.NOT_A_CODE`],
    ],
    [
      "a wrong link in the index",
      (dir: string) => {
        const index = path.join(dir, "errors", "index.html")
        writeFileSync(
          index,
          readFileSync(index, "utf8").replace(
            `<a href="${catalog.namespace}.INVALID_CONFIG/">`,
            `<a href="${catalog.namespace}.INVALID_CONFG/">`,
          ),
        )
      },
      [
        `index links ${catalog.namespace}.INVALID_CONFIG/ 0 times, not once`,
        `index links an unknown page: ${catalog.namespace}.INVALID_CONFG/`,
      ],
    ],
    [
      "a script in a page",
      (dir: string) => {
        const page = path.join(dir, "errors", `${catalog.namespace}.POLICY_THREW`, "index.html")
        writeFileSync(
          page,
          readFileSync(page, "utf8").replace("</main>", "<script>1</script></main>"),
        )
      },
      [`errors/${catalog.namespace}.POLICY_THREW/index.html: has a script`],
    ],
  ])("refuses %s", (_label, plant, problems) => {
    const outDir = written()
    plant(outDir)
    expect(verifyErrorPages({ catalog, outDir })).toEqual(problems)
    rmSync(outDir, { recursive: true, force: true })
  })
})
