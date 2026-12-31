import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")

/**
 * Files that may name an ADR that is not in specs/decisions/: the changelog records releases as they
 * were, and the adr-governance fixtures make up numbers to test a consumer's ADR folder. The API baselines and
 * report are generated from the doc comments in src/, which this test reads. The consumer registries are other
 * packages' files copied verbatim and pinned by hash (each folder's SOURCE.json): their ADR numbers are theirs.
 */
const EXEMPT =
  /^(?:CHANGELOG\.md|\.repo-contract\/(?:api-contract|surface-contract)\/|docs\/api-report\/|test\/unit\/adr-governance\/|test\/integration\/adr-governance\/|test\/unit\/presets\/adr-governance\.test\.ts|test\/fixtures\/consumer-registries\/)/

/** Every tracked or new text file, as a path from the root. */
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
  cwd: root,
  encoding: "utf8",
})
  .split("\n")
  .filter((file) => /\.(?:[cm]?[jt]s|md|json|ya?ml)$/.test(file) && !EXEMPT.test(file))
  .filter((file) => existsSync(path.join(root, file)))

const decisions = new Set(readdirSync(path.join(root, "specs", "decisions")))

/**
 * @param heading - A Markdown heading's text.
 * @returns The anchor GitHub gives it.
 */
function anchorOf(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[`*_]/g, "")
    .replace(/[^a-z0-9 -]/g, "")
    .replace(/ /g, "-")
}

/**
 * @param file - A spec file, as a path from the root.
 * @returns The anchors of its headings.
 */
function anchorsOf(file: string): Set<string> {
  const text = readFileSync(path.join(root, file), "utf8")
  return new Set(
    text
      .split("\n")
      .filter((line) => /^#{1,6} /.test(line))
      .map((line) => anchorOf(line.replace(/^#+ /, ""))),
  )
}

/**
 * @param pattern - What to find; it must have the global flag.
 * @returns `file:line: match` for each match in every file.
 */
function findAll(pattern: RegExp): { where: string; match: RegExpExecArray }[] {
  return files.flatMap((file) =>
    readFileSync(path.join(root, file), "utf8")
      .split("\n")
      .flatMap((line, index) =>
        // A line about another repository's ADR names that repository.
        /MaverickCER\/(?!repo-contract\b)/.test(line)
          ? []
          : [...line.matchAll(pattern)].map((match) => ({
              where: `${file}:${String(index + 1)}`,
              match,
            })),
      ),
  )
}

describe("ADR citations", () => {
  it("name only ADR files that exist", () => {
    const citations = findAll(/specs\/decisions\/(\d{4}-[\w-]+\.md)/g)
    // A scan that finds nothing would pass while checking nothing.
    expect(citations.length).toBeGreaterThan(0)
    const missing = citations
      .filter(({ match }) => !decisions.has(match[1] ?? ""))
      .map(({ where, match }) => `${where}: ${match[0]}`)
    expect(missing).toEqual([])
  })

  it("never cite an ADR by number in code: code names the spec section", () => {
    const inCode = findAll(/\bADR[ -]?\d{4}\b/g).filter(({ where }) => !where.includes(".md:"))
    const presetDoc = /^src\/presets\/(?:adr-governance|rules\/adr-governance-evidence)\.ts:/
    // The scan must reach code: it finds the commit-message form the preset documents.
    expect(inCode.some(({ where }) => presetDoc.test(where))).toBe(true)
    const cited = inCode
      // The createAdrGovernanceCheck() preset documents the commit-message form it accepts.
      .filter(({ where }) => !presetDoc.test(where))
      .map(({ where, match }) => `${where}: ${match[0]}`)
    expect(cited).toEqual([])
  })

  it("link only to spec sections that exist", () => {
    const anchors = new Map<string, Set<string>>()
    const links = findAll(/specs\/([a-z-]+\.md)#([\w-]+)/g)
    expect(links.length).toBeGreaterThan(0)
    const broken = links
      .filter(({ match }) => {
        const spec = `specs/${match[1] ?? ""}`
        if (!existsSync(path.join(root, spec))) return true
        const known = anchors.get(spec) ?? anchorsOf(spec)
        anchors.set(spec, known)
        return !known.has(match[2] ?? "")
      })
      .map(({ where, match }) => `${where}: ${match[0]}`)
    expect(broken).toEqual([])
  })
})
