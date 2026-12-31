// Maps each link to repo-contract's API reference site onto the page TypeDoc builds in docs/api.
// Pages on the site link symbols by absolute URL, because a relative link from a project document
// to a generated page would leave the site. Linkinator skips those URLs (see check-docs.mjs's
// LINKINATOR_SKIP_PATTERNS): before a merge, the site still serves main's build. This module checks
// them against the local build instead, so a misspelled symbol page or a missing anchor fails the
// `docs` check before it is published.
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"

/** The API reference's root on GitHub Pages; every link under it maps to a file in the local build. */
export const API_SITE = "https://maverickcer.github.io/repo-contract/api/"

const LINK = /\]\(([^)\s]+)\)/g

function anchorOf(hash) {
  try {
    return decodeURIComponent(hash)
  } catch {
    return hash
  }
}

function getIsBuilt(url, siteDir) {
  const withoutQuery = url.slice(API_SITE.length).replace(/\?[^#]*/, "")
  const [pagePath = "", hash = ""] = withoutQuery.split("#", 2)
  const root = path.resolve(siteDir)
  const page = path.resolve(
    root,
    pagePath === "" || pagePath.endsWith("/") ? `${pagePath}index.html` : pagePath,
  )
  if (page !== root && !page.startsWith(root + path.sep)) return false
  if (!existsSync(page)) return false
  if (hash.length === 0) return true
  return readFileSync(page, "utf8").includes(`id="${anchorOf(hash)}"`)
}

/**
 * One linkinator-shaped result per link to the API site in the given pages, in the order they
 * appear: `OK` when the built page exists (and holds the anchor, if one is given), `BROKEN`
 * otherwise. The shape matches linkinator's `--format json` links, so the `docs` check judges
 * both the same way.
 * @param pages - Each page's path (reported as the link's parent) and its text.
 * @param siteDir - The folder `npm run docs:api` writes, `docs/api`.
 * @returns One result per link to the API site.
 */
export function checkApiSiteLinks(pages, siteDir) {
  return pages.flatMap(({ file, text }) =>
    [...text.matchAll(LINK)]
      .map((match) => match[1] ?? "")
      .filter((url) => url.startsWith(API_SITE))
      .map((url) =>
        getIsBuilt(url, siteDir)
          ? { url, status: 200, state: "OK", parent: file }
          : { url, status: 404, state: "BROKEN", parent: file },
      ),
  )
}
