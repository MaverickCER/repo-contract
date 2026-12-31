import { existsSync, readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/**
 * Scans of the shipped source that back OWASP ASVS rows about what the package does not do. Each
 * title is cited by a row of specs/asvs.json, so a rename here fails test/unit/docs/asvs-map.test.ts
 * until the row follows. The network rows cite scripts/security-network, which scans more deeply.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")

/** Every source file under a folder, skipping typings. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : filesUnder(full)
    return /\.(?:ts|mts|mjs)$/.test(entry.name) && !/\.d\.m?ts$/.test(entry.name) ? [full] : []
  })
}

/** The shipped code: the library under src/ and the CLI under bin/. */
const sources = [...filesUnder(path.join(root, "src")), ...filesUnder(path.join(root, "bin"))]

/** The code lines of a file: comment lines and blank lines left out. */
function codeLines(file: string): string[] {
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => !/^\s*(?:\/\/|\/\*|\*)/.test(line) && line.trim() !== "")
}

/** The files and lines that match a pattern, as `file: line`. */
function hits(pattern: RegExp): string[] {
  return sources.flatMap((file) =>
    codeLines(file)
      .filter((line) => pattern.test(line))
      .map((line) => `${path.relative(root, file).replaceAll("\\", "/")}: ${line.trim()}`),
  )
}

describe("what the shipped source does not do", () => {
  it("has files to scan", () => {
    expect(sources.length).toBeGreaterThan(100)
  })

  it("calls no eval and builds no function from text in shipped source", () => {
    expect(
      hits(/(?<![\w.$])eval\s*\(|\bnew\s+Function\s*\(|(?<![\w.$])Function\s*\(\s*["'`]/),
    ).toEqual([])
  })

  it("parses no XML in shipped source", () => {
    expect(
      hits(/\bDOMParser\b|\bXMLParser\b|xml2js|libxmljs|fast-xml-parser|\bparseXml\b/i),
    ).toEqual([])
  })

  it("sets no TLS option and turns off no certificate check in shipped source", () => {
    expect(
      hits(/rejectUnauthorized|NODE_TLS_REJECT_UNAUTHORIZED|secureProtocol|minVersion:/),
    ).toEqual([])
  })

  it("encrypts and decrypts nothing in shipped source", () => {
    expect(
      hits(
        /createCipheriv|createDecipheriv|subtle\.(?:encrypt|decrypt)|["']AES-(?:GCM|CBC|CTR|KW)["']/,
      ),
    ).toEqual([])
  })

  it("hashes with SHA-256, and with SHA-1 only for the name-based UUID of an SBOM", () => {
    const hashing = hits(/createHash\s*\(|subtle\.digest\s*\(/)
    expect(hashing.length).toBeGreaterThan(0)
    const other = hashing.filter((line) => !line.includes('createHash("sha256")'))
    // RFC 9562 defines UUID version 5 with SHA-1; the value names a document and protects nothing.
    expect(other.map((line) => line.split(":")[0])).toEqual(["src/presets/sbom.ts"])
    expect(other[0]).toContain('createHash("sha1")')
  })

  it("writes no browser storage in shipped source", () => {
    expect(hits(/\b(?:localStorage|sessionStorage|indexedDB)\b|document\.cookie/)).toEqual([])
  })

  it("publishes no tests, fixtures, examples' installs or source control metadata", () => {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as {
      files: string[]
    }
    const included = pkg.files.filter((entry) => !entry.startsWith("!"))
    expect(
      included.filter((entry) =>
        /(?:^|\/)(?:\.git|\.svn|\.hg|test|tests|fixtures|node_modules)(?:\/|$)/.test(entry),
      ),
    ).toEqual([])
    expect(pkg.files).toContain("!examples/**/node_modules/**")
    expect(included.filter((entry) => entry.startsWith("examples"))).toEqual(["examples/**/*.md"])
  })

  it("resolves every locked dependency from the npm registry or a pinned MaverickCER commit", () => {
    const lockFile = path.join(root, "package-lock.json")
    expect(existsSync(lockFile)).toBe(true)
    const lock = JSON.parse(readFileSync(lockFile, "utf8")) as {
      packages: Record<string, { resolved?: string }>
    }
    const allowed =
      /^(?:https:\/\/registry\.npmjs\.org\/|git\+ssh:\/\/git@github\.com\/MaverickCER\/[\w.-]+\.git#[0-9a-f]{40}$)/
    const outside = Object.entries(lock.packages)
      .filter(([, entry]) => entry.resolved !== undefined)
      .filter(([, entry]) => !allowed.test(entry.resolved ?? ""))
      .map(([name, entry]) => `${name}: ${entry.resolved ?? ""}`)
    expect(outside).toEqual([])
  })
})
