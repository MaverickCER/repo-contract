// The system Chrome or Chromium that puppeteer-core drives for scripts/check-accessibility.mjs and
// scripts/check-keyboard.mjs. puppeteer-core bundles no browser; see check-accessibility.mjs's
// header for why this package uses it instead of puppeteer.

import { sync as spawnSync } from "cross-spawn"
import { access } from "node:fs/promises"

// Every well-known system Chrome/Chromium install location this check knows to look for, in
// priority order, per platform. Checked only if `PUPPETEER_EXECUTABLE_PATH`/`CHROME_PATH`
// (an explicit override) isn't already set. Covers GitHub Actions' `ubuntu-latest` runner
// image (which ships Google Chrome preinstalled). Also covers the common macOS/Linux
// developer-machine defaults.
const CANDIDATE_EXECUTABLE_PATHS = {
  darwin: [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ],
  linux: [
    "/usr/bin/google-chrome-stable",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
  ],
  win32: [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ],
}

// A last-resort PATH lookup for a handful of common binary names. It covers a Chromium installed
// under a name/location this check's candidate list doesn't happen to enumerate.
const PATH_LOOKUP_NAMES = ["google-chrome-stable", "google-chrome", "chromium-browser", "chromium"]

export async function getHasPath(path) {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

/**
 * Finds a usable Chrome/Chromium executable on this machine. `puppeteer-core` bundles no browser
 * and needs one supplied explicitly. This module's doc comment explains why it replaces the
 * upstream `puppeteer`.
 * @returns The executable's absolute path, or `undefined` if none could be found.
 */
export async function findChromeExecutable() {
  const override = process.env.PUPPETEER_EXECUTABLE_PATH ?? process.env.CHROME_PATH
  if (override && (await getHasPath(override))) return override

  const candidates = CANDIDATE_EXECUTABLE_PATHS[process.platform] ?? []
  for (const candidate of candidates) {
    if (await getHasPath(candidate)) return candidate
  }

  for (const name of PATH_LOOKUP_NAMES) {
    const which = spawnSync(process.platform === "win32" ? "where" : "which", [name], {
      encoding: "utf8",
    })
    const found = which.stdout?.split("\n")[0]?.trim()
    if (which.status === 0 && found) return found
  }

  return undefined
}
