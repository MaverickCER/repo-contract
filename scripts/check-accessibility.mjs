// Entry point for repo-contract's `accessibility` check (see
// repo-contract.config.ts). Runs pa11y (WCAG2AA, its default standard)
// against a short list of built pages. Prints a `{ ok, value | error }`
// result to stdout, matching the file-based-tool-output pattern the
// docs/markdownlint check already uses.
//
// pa11y drives a headless Chromium page via puppeteer, so it checks the
// browser's accessibility tree, not static markup. Contrast, focus order and
// ARIA issues surface as a browser would show them (see
// specs/tooling.md).
//
// Tests each page through a file:// URL, with no server. None has a build
// step (unlike dist/), so nothing needs to run first.
//
// PAGES covers the shared page shell/template mechanically, not every
// generated page individually. It holds docs/index.html (the main site) and
// docs/benchmarks/index.html (the benchmark charts). An axe pass at the WCAG 2.2 AA tags
// (scripts/check-axe.mjs) also runs over the pages this repository writes.
// Once `npm run docs:api` (TypeDoc) has run, it also holds
// docs/api/index.html, TypeDoc's generated landing page (not
// hand-authored). The docs/api/ tree is regenerated fresh on every CI run and
// never committed (see .gitignore and RELEASING.md's "GitHub Pages" section). It
// is normal for it to be absent in a bare local checkout until that script
// has run once. If it's missing here, that one entry is silently skipped
// below.
//
// TypeDoc's default theme renders symbol members as <dl>/<div> structures,
// with no <table> elements. So the landing page covers the shared
// template/theme every generated page reuses. Add a representative page here
// if a future API-doc tool or theme emits raw tables.
//
// pa11y is driven through its Node API rather than its CLI. The CLI cannot
// pass `chromeLaunchConfig`, which `--no-sandbox` below needs. The CLI also
// reports through stdout JSON, so a Chromium launch failure reads as
// "Unexpected end of JSON input". The API returns the findings as a value
// and throws an Error with a usable message when the launch fails.
//
// `pa11y`/`puppeteer` are hard `devDependencies` of this package. The
// upstream `puppeteer` package carries a Chromium-download `postinstall`
// script. This organization's public packages ship with zero install
// scripts. A Socket.dev "Install scripts" finding lowers a package's
// supply-chain score. The `overrides` field in package.json aliases
// `puppeteer` to `puppeteer-core` wherever pa11y resolves it. The
// `require("puppeteer")` inside pa11y gets puppeteer-core's identical launch
// API, with no bundled browser and no install script.
//
// `findChromeExecutable` in scripts/chrome-executable.mjs supplies the browser puppeteer-core no longer
// downloads: a system Chrome/Chromium. It auto-detects the one a developer
// machine or a CI runner already has. GitHub Actions' `ubuntu-latest`
// images ship Google Chrome preinstalled.
//
// `internal-package-contract`'s `scripts/check-accessibility.mjs` is a port
// of this script, generalized to run against whichever package installs that
// shared devDependency. That file's doc comment lists the divergences.

import pa11y from "pa11y"
import { findChromeExecutable, getHasPath } from "./chrome-executable.mjs"
import { runAxePass } from "./check-axe.mjs"
import { runKeyboardPass } from "./check-keyboard.mjs"
import { dirname, join, relative } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(__dirname, "..")
const docsApiDir = join(repoRoot, "docs", "api")

const MAIN_SITE_PAGE = join(repoRoot, "docs", "index.html")
const BENCHMARKS_PAGE = join(repoRoot, "docs", "benchmarks", "index.html")
const BRIEF_PAGE = join(repoRoot, "docs", "brief.html")
// The pages this repository writes itself: the axe pass (scripts/check-axe.mjs) runs every WCAG 2.0, 2.1 and 2.2
// A and AA rule over them. TypeDoc writes docs/api/, whose markup this repository does not control.
const OWN_PAGES = [MAIN_SITE_PAGE, BRIEF_PAGE, BENCHMARKS_PAGE]
const API_LANDING_PAGE = join(docsApiDir, "index.html")

/**
 * Resolves which pages pa11y scans. The main site and the benchmarks page are always scanned. The docs/api/ landing page is
 * scanned too, but only once docs/api/ has been generated in this working tree
 * (`npm run docs:api`). It is normal for it to be absent in a bare local checkout that hasn't
 * run that script yet.
 * @returns Absolute paths of every page to scan.
 */
async function resolvePages() {
  const pages = [MAIN_SITE_PAGE, BENCHMARKS_PAGE]
  if (!(await getHasPath(docsApiDir))) return pages

  if (!(await getHasPath(API_LANDING_PAGE))) {
    throw new Error(`docs/api/ exists but its expected landing page ${API_LANDING_PAGE} does not.`)
  }
  pages.push(API_LANDING_PAGE)
  return pages
}

try {
  const executablePath = await findChromeExecutable()
  if (executablePath === undefined) {
    process.stdout.write(
      JSON.stringify({
        ok: false,
        error:
          "no system Chrome/Chromium executable found. Install one, or set PUPPETEER_EXECUTABLE_PATH.",
      }),
    )
    process.exitCode = 0
  } else {
    const chromeLaunchConfig = {
      executablePath,
      // Chromium's sandbox needs kernel unprivileged-user-namespace
      // support. Ubuntu 23.10+ (GitHub's `ubuntu-latest` runner) restricts
      // it via AppArmor. Without these flags Chrome exits immediately on
      // launch and pa11y produces no report at all. This is safe here:
      // every page this check ever loads is this repository's static,
      // committed HTML over a file:// URL, never untrusted content.
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    }

    const existingPages = await resolvePages()

    const perPage = await Promise.all(
      existingPages.map(async (path) => {
        const result = await pa11y(pathToFileURL(path).href, { chromeLaunchConfig })
        // Attach the repo-relative page path to every issue. With more than one page scanned,
        // a finding's rationale has to say which page it is on to be actionable.
        const page = relative(repoRoot, path)
        return result.issues.map((issue) => ({ ...issue, page }))
      }),
    )

    // The landing page's keyboard pass (scripts/check-keyboard.mjs): each problem is an error, so
    // focus order, the skip link and a visible, uncovered focus are gated like pa11y's findings.
    const keyboard = await runKeyboardPass(MAIN_SITE_PAGE, executablePath)
    const keyboardFindings = keyboard.problems.map((message) => ({
      code: "keyboard",
      type: "error",
      message,
      context: null,
      selector: "",
      page: relative(repoRoot, MAIN_SITE_PAGE),
    }))

    const axeFindings = await runAxePass(OWN_PAGES, executablePath)

    process.stdout.write(
      JSON.stringify({ ok: true, value: [...perPage.flat(), ...keyboardFindings, ...axeFindings] }),
    )
    process.exitCode = 0
  }
} catch (error) {
  process.stdout.write(
    JSON.stringify({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }),
  )
  process.exitCode = 1
}
