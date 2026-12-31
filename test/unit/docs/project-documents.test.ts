// typedoc.json's projectDocuments is the set of pages the API site publishes beside the API. It names
// every page: a glob such as "docs/*.md" would also publish a TODO.md or BACKLOG.md, which stay local.
// Every relative link from a published page must reach another published page, or TypeDoc copies
// the target to media/ and the link leaves the site.
// A page that links into the API reference uses its absolute URL on the site. scripts/api-site-links.mjs
// maps each such URL to the page TypeDoc builds in docs/api, and the `docs` check runs it once
// `npm run docs:api` has built that folder; the cases below pin the mapping on a small built site.
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, describe, expect, it } from "vitest"
import { API_SITE, checkApiSiteLinks } from "../../../scripts/api-site-links.mjs"
import { globMatch } from "../../../src/helpers/glob-match.js"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
const { projectDocuments } = JSON.parse(readFileSync(path.join(ROOT, "typedoc.json"), "utf8")) as {
  projectDocuments: string[]
}
// An entry with no glob character names one page, so it is compared as text: globMatch costs the pattern's length
// times the square of the path's, and this file asks about every tracked page and link.
const GLOB_CHARACTER = /[*?[{\\]/
const isProjectDocument = (file: string) =>
  projectDocuments.some((entry) =>
    GLOB_CHARACTER.test(entry) ? globMatch(file, entry) : file === entry,
  )
const markdown = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "*.md"],
  {
    cwd: ROOT,
    encoding: "utf8",
  },
)
  .split("\n")
  .filter((file) => file !== "")
const published = markdown.filter(isProjectDocument)
const tracked = new Set(
  execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    cwd: ROOT,
    encoding: "utf8",
  })
    .split("\n")
    .filter((file) => file !== ""),
)
const isTrackedFile = (target: string) => tracked.has(target)

// The rule internal-package-contract's TypeDocConfig applies: a link that is not a URL, a root path or an
// anchor, and that names a file which exists, must name a project document.
const LINK = /\]\(([^)\s]+)\)/g
const isRelative = (target: string) => !/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(target)
/**
 * @param files - Published pages, as paths from the root.
 * @returns The relative links that name a tracked file but leave the published set, and how many relative links to
 *   a tracked file were checked, so a scan that reaches nothing cannot pass.
 */
const leavingLinks = (files: readonly string[]) => {
  const leaving: string[] = []
  let checked = 0
  for (const file of files) {
    for (const match of readFileSync(path.join(ROOT, file), "utf8").matchAll(LINK)) {
      const href = match[1] ?? ""
      if (!isRelative(href)) continue
      const target = path.posix.normalize(
        path.posix.join(path.posix.dirname(file), href.replace(/[?#].*$/, "")),
      )
      if (!isTrackedFile(target)) continue
      checked++
      if (!isProjectDocument(target)) leaving.push(`${file} -> ${target}`)
    }
  }
  return { leaving, checked }
}
describe("typedoc.json projectDocuments", () => {
  it("never publishes TODO.md or BACKLOG.md, wherever they sit", () => {
    for (const file of [
      "TODO.md",
      "BACKLOG.md",
      "docs/TODO.md",
      "specs/BACKLOG.md",
      "examples/demo/TODO.md",
    ]) {
      expect(isProjectDocument(file), file).toBe(false)
    }
  })

  it("names each page, never a glob, so a local note dropped into a folder is never published", () => {
    expect(projectDocuments.filter((entry) => /[*?[{]/.test(entry))).toEqual([])
  })

  it("publishes every page in the documentation folders, so a new page cannot be left off the site", () => {
    const DOCUMENTATION = [
      /^docs\/[^/]+\.md$/,
      /^docs\/(compare|migrations|recipes)\/[^/]+\.md$/,
      /^examples\/([^/]+\/)?README\.md$/,
      /^specs\/(decisions\/)?[^/]+\.md$/,
    ]
    const LOCAL_ONLY = /(^|\/)(TODO|BACKLOG)\.md$/
    const unpublished = markdown.filter(
      (file) =>
        DOCUMENTATION.some((folder) => folder.test(file)) &&
        !LOCAL_ONLY.test(file) &&
        !isProjectDocument(file),
    )
    expect(unpublished).toEqual([])
  })

  it("publishes the root pages a reader starts from", () => {
    for (const file of ["README.md", "GUIDE.md", "SECURITY.md", "CONTRIBUTING.md"]) {
      expect(published, file).toContain(file)
    }
  })

  it("links every relative target of a published page that is a file to another published page", () => {
    const { leaving, checked } = leavingLinks(published)
    expect(checked).toBeGreaterThan(0)
    expect(leaving).toEqual([])
  })
})

describe("links to the API reference site", () => {
  const site = mkdtempSync(path.join(tmpdir(), "rc-api-site-"))
  mkdirSync(path.join(site, "interfaces"))
  writeFileSync(path.join(site, "index.html"), "<h1>repo-contract</h1>")
  writeFileSync(
    path.join(site, "interfaces", "index.Evidence.html"),
    '<h1>Evidence</h1><section id="checks"></section>',
  )
  afterAll(() => {
    rmSync(site, { recursive: true, force: true })
  })
  const brokenOf = (text: string) =>
    checkApiSiteLinks([{ file: "GUIDE.md", text }], site)
      .filter((link) => link.state === "BROKEN")
      .map((link) => link.url)

  it("accepts a link to the site's root, a built page, and an anchor that page holds", () => {
    const text = `[API](${API_SITE}) [Evidence](${API_SITE}interfaces/index.Evidence.html) [checks](${API_SITE}interfaces/index.Evidence.html#checks)`
    expect(checkApiSiteLinks([{ file: "GUIDE.md", text }], site)).toEqual([
      { url: API_SITE, status: 200, state: "OK", parent: "GUIDE.md" },
      {
        url: `${API_SITE}interfaces/index.Evidence.html`,
        status: 200,
        state: "OK",
        parent: "GUIDE.md",
      },
      {
        url: `${API_SITE}interfaces/index.Evidence.html#checks`,
        status: 200,
        state: "OK",
        parent: "GUIDE.md",
      },
    ])
  })

  it("reports a misspelled symbol page as broken, with the page that links it", () => {
    const url = `${API_SITE}interfaces/index.Evidense.html`
    expect(checkApiSiteLinks([{ file: "GUIDE.md", text: `[Evidence](${url})` }], site)).toEqual([
      { url, status: 404, state: "BROKEN", parent: "GUIDE.md" },
    ])
  })

  it("reports an anchor the built page does not hold as broken", () => {
    expect(brokenOf(`[gone](${API_SITE}interfaces/index.Evidence.html#gone)`)).toEqual([
      `${API_SITE}interfaces/index.Evidence.html#gone`,
    ])
  })

  it("reports a path that climbs out of the site as broken instead of reading outside it", () => {
    expect(brokenOf(`[out](${API_SITE}../../etc/passwd)`)).toEqual([`${API_SITE}../../etc/passwd`])
  })

  it("ignores links to anywhere else, the site's landing page included", () => {
    expect(
      checkApiSiteLinks(
        [
          {
            file: "README.md",
            text: "[home](https://maverickcer.github.io/repo-contract/) [gh](https://github.com/)",
          },
        ],
        site,
      ),
    ).toEqual([])
  })
})
