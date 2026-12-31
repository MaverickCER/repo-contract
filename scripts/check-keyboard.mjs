// Keyboard pass over the landing page, docs/index.html, in a real headless Chromium, with reduced
// motion asked for so each scroll is final when measured. It presses Tab
// until focus wraps and records, for each stop: the element, whether it shows a focus indicator
// while focused (an outline wider than 0 or a box-shadow), whether it is on screen, and whether
// anything covers it (WCAG 2.2 Focus Not Obscured). It also
// checks that the skip link is the first stop and that, after following it, the next Tab lands in
// <main>.
// Prints `{ ok, value | error }` like scripts/check-accessibility.mjs.
//
// Run: node scripts/check-keyboard.mjs [page.html]

/* global document, getComputedStyle, innerHeight, location, requestAnimationFrame -- the functions passed to page.evaluate run in the page, where these are the browser's own */

import { launch } from "puppeteer-core"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { findChromeExecutable } from "./chrome-executable.mjs"
import { getIsMain } from "./is-main.mjs"

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..")
// Bounds the walk; the landing page has a few dozen stops.
const MAX_STOPS = 200

/**
 * Describes the focused element and whether its focus is visible. Runs in the page. Each element
 * it sees is marked, so the walk ends when focus comes back to one, even among identical buttons.
 */
function describeFocus() {
  const element = document.activeElement
  if (element === null || element === document.body) return null
  if (element.hasAttribute("data-keyboard-stop")) return { wrapped: true }
  element.setAttribute("data-keyboard-stop", "")
  const focused = getComputedStyle(element)
  const label = (element.getAttribute("aria-label") ?? element.textContent ?? "")
    .trim()
    .slice(0, 60)
  const box = element.getBoundingClientRect()
  const inViewport = box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < innerHeight
  // WCAG 2.2 Focus Not Obscured: nothing, such as the sticky header, covers the element's centre.
  const top = inViewport
    ? document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    : null
  return {
    wrapped: false,
    tag: element.tagName.toLowerCase(),
    href: element.getAttribute("href") ?? undefined,
    label,
    indicator:
      (focused.outlineStyle !== "none" && Number.parseFloat(focused.outlineWidth) > 0) ||
      focused.boxShadow !== "none",
    onScreen: inViewport,
    covered: inViewport && top !== null && top !== element && !element.contains(top),
  }
}

async function walk(page) {
  const stops = []
  for (let index = 0; index < MAX_STOPS; index += 1) {
    await page.keyboard.press("Tab")
    // Two frames, so a transition the focus change starts (the skip link sliding away) has run.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    const stop = await page.evaluate(describeFocus)
    if (stop === null || stop.wrapped) break
    stops.push(stop)
  }
  return stops
}

/**
 * Walks one page with the keyboard. scripts/check-accessibility.mjs calls it for the landing page,
 * so the `accessibility` check fails on any problem it names.
 * @param {string} file - The page, an absolute path.
 * @param {string} executablePath - The Chrome or Chromium to drive.
 * @returns {Promise<{ stops: number, problems: string[], order: string[] }>} What it found.
 */
export async function runKeyboardPass(file, executablePath) {
  // The same flags as check-accessibility.mjs: the pages are this repository's own static HTML.
  const browser = await launch({
    executablePath,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  })
  try {
    const page = await browser.newPage()
    await page.setViewport({ width: 1280, height: 800 })
    // The site scrolls smoothly unless reduced motion is asked for; asking for it makes each
    // position final when it is measured.
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }])
    await page.goto(pathToFileURL(file).href, { waitUntil: "load" })
    const stops = await walk(page)

    // Following the skip link, the next Tab must land inside <main>, past the header's links.
    await page.reload({ waitUntil: "load" })
    await page.keyboard.press("Tab")
    await page.keyboard.press("Enter")
    await page.keyboard.press("Tab")
    const afterSkip = await page.evaluate(() => {
      const main = document.querySelector("main")
      const active = document.activeElement
      return {
        hash: location.hash,
        inMain: main !== null && active !== null && (active === main || main.contains(active)),
      }
    })

    const problems = [
      ...(stops[0]?.href === "#main"
        ? []
        : [`the first stop is ${JSON.stringify(stops[0]?.label)}, not the skip link`]),
      ...(afterSkip.inMain
        ? []
        : ["after following the skip link, the next Tab does not land inside <main>"]),
      ...stops
        .filter((stop) => stop.covered)
        .map(
          (stop) =>
            `focus hidden under another element on ${stop.tag} ${JSON.stringify(stop.label)}`,
        ),
      ...stops
        .filter((stop) => !stop.indicator)
        .map((stop) => `no visible focus on ${stop.tag} ${JSON.stringify(stop.label)}`),
      ...stops
        .filter((stop) => !stop.onScreen && stop.href !== "#main")
        .map((stop) => `focus off screen on ${stop.tag} ${JSON.stringify(stop.label)}`),
    ]
    return {
      stops: stops.length,
      problems,
      order: stops.map((stop) => `${stop.tag}: ${stop.label}`),
    }
  } finally {
    await browser.close()
  }
}

if (getIsMain(import.meta.url)) {
  try {
    const file = process.argv[2] ?? join(repoRoot, "docs", "index.html")
    const executablePath = await findChromeExecutable()
    if (executablePath === undefined) throw new Error("No Chrome or Chromium found.")
    const value = await runKeyboardPass(file, executablePath)
    console.log(
      JSON.stringify({ ok: value.problems.length === 0, value: { page: file, ...value } }, null, 2),
    )
    process.exitCode = value.problems.length === 0 ? 0 : 1
  } catch (error) {
    console.log(
      JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }),
    )
    process.exitCode = 1
  }
}
