// axe pass over built pages, in a real headless Chromium: injects axe-core and runs only the rules tagged for WCAG 2.0,
// 2.1 and 2.2 at levels A and AA. pa11y's own axe runner stops at WCAG 2.1 (its tags end at `wcag21aa`), so the one
// WCAG 2.2 AA rule axe-core 4.14 has, `target-size` (2.5.8 Target Size, Minimum), would never run through it.
// Each violation becomes one finding per element, in the shape scripts/check-accessibility.mjs gives pa11y's, so the
// `accessibility` check's policy gates both alike.
//
// Run: node scripts/check-axe.mjs [page.html ...]

/* global axe, document -- the function passed to page.evaluate runs in the page, where axe-core's script defined it */

import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join, relative } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { launch } from "puppeteer-core"
import { findChromeExecutable } from "./chrome-executable.mjs"
import { getIsMain } from "./is-main.mjs"

// A plain `require` binding, so knip sees `require.resolve("axe-core/...")` as a use of the axe-core devDependency.
const require = createRequire(import.meta.url)

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..")

/** The axe tags for WCAG 2.0, 2.1 and 2.2 at levels A and AA: the rules a WCAG 2.2 AA claim rests on. */
export const WCAG_22_AA_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"]

/**
 * @typedef {object} AxeViolation One entry of axe's `violations`.
 * @property {string} id - The rule id, such as `color-contrast`.
 * @property {string} help - The rule's one-line summary.
 * @property {readonly { target: readonly unknown[]; html: string }[]} nodes - Each element that breaks the rule.
 */

/**
 * @typedef {object} Finding A finding in the shape scripts/check-accessibility.mjs reports pa11y's in.
 * @property {string} code - `axe:` and the rule id.
 * @property {"error"} type - Every axe violation is an error.
 * @property {string} message - The rule's summary.
 * @property {string} context - The element's HTML.
 * @property {string} selector - The element's selector.
 * @property {string} page - The page, as a path from the repository root.
 */

/**
 * Turns axe's violations into findings, one per element.
 * @param {readonly AxeViolation[]} violations - axe's `violations` for one page.
 * @param {string} page - The page, as a path from the repository root.
 * @returns {Finding[]} One finding per element that breaks a rule.
 */
export function createAxeFindings(violations, page) {
  return violations.flatMap((violation) =>
    violation.nodes.map((node) => ({
      code: `axe:${violation.id}`,
      type: /** @type {const} */ ("error"),
      message: violation.help,
      context: node.html,
      selector: node.target.map(String).join(" "),
      page,
    })),
  )
}

/**
 * Runs axe over each page in one browser.
 * @param {readonly string[]} files - Absolute paths of the pages.
 * @param {string} executablePath - The Chrome or Chromium to launch.
 * @returns {Promise<Finding[]>} Every violation on every page.
 */
export async function runAxePass(files, executablePath) {
  const source = await readFile(require.resolve("axe-core/axe.min.js"), "utf8")
  const browser = await launch({
    executablePath,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  })
  try {
    const findings = []
    for (const file of files) {
      const page = await browser.newPage()
      await page.setViewport({ width: 1280, height: 800 })
      // The pages' Content-Security-Policy allows no inline script, which is how axe-core is added. Only this test
      // browser ignores it; the page and its markup are scanned as served.
      await page.setBypassCSP(true)
      await page.goto(pathToFileURL(file).href, { waitUntil: "load" })
      await page.addScriptTag({ content: source })
      const violations = await page.evaluate(
        async (tags) =>
          (await axe.run(document, { runOnly: { type: "tag", values: tags } })).violations.map(
            (violation) => ({
              id: violation.id,
              help: violation.help,
              nodes: violation.nodes.map((node) => ({ target: node.target, html: node.html })),
            }),
          ),
        WCAG_22_AA_TAGS,
      )
      findings.push(...createAxeFindings(violations, relative(repoRoot, file)))
    }
    return findings
  } finally {
    await browser.close()
  }
}

if (getIsMain(import.meta.url)) {
  try {
    const files =
      process.argv.length > 2 ? process.argv.slice(2) : [join(repoRoot, "docs", "index.html")]
    const executablePath = await findChromeExecutable()
    if (executablePath === undefined) throw new Error("No Chrome or Chromium found.")
    const findings = await runAxePass(files, executablePath)
    console.log(JSON.stringify({ ok: findings.length === 0, value: findings }, null, 2))
    process.exitCode = findings.length === 0 ? 0 : 1
  } catch (error) {
    console.log(
      JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }),
    )
    process.exitCode = 1
  }
}
