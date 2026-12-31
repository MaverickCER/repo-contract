// The files the pollution meta tests read: every script under test/, and each test, spec and story file colocated
// under src/, bin/ and scripts/. test/unit/meta/prototype-pollution-sites.test.ts checks that this holds every file
// the test runner runs, for each category's config.
import { execFileSync } from "node:child_process"
import { readdirSync } from "node:fs"
import path from "node:path"

/** The package root. */
export const ROOT = path.resolve(import.meta.dirname, "../..")

/** What the scan reads: every script under a `whole` folder, and each runnable file under a `colocated` one. */
const SCOPE = { whole: ["test"], colocated: ["src", "bin", "scripts"] } as const

/** A test, spec or story file: what a test runner loads. */
export const RUNNABLE = /\.(test|spec|stories)\.(ts|tsx|mts|cts|js|mjs|cjs)$/

/** Each vitest config whose files a category runs. */
export const RUNNER_CONFIGS = [
  "vitest.unit.config.ts",
  "vitest.integration.config.ts",
  "vitest.property.config.ts",
  "vitest.e2e.config.ts",
  "vitest.runtimes.config.ts",
] as const

/**
 * @param dir - A folder, relative to the package root.
 * @returns Every script under `dir`, relative to the package root; fixtures and installed packages hold other
 *   projects' code and are not read.
 * @throws {Error} when `dir` cannot be read.
 */
function listScripts(dir: string): string[] {
  let entries
  try {
    entries = readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  } catch (error) {
    throw new Error(`SCOPE names ${dir}, which cannot be read.`, { cause: error })
  }
  return entries.flatMap((entry) => {
    const relative = path.posix.join(dir, entry.name)
    if (entry.isDirectory()) {
      return entry.name === "fixtures" || entry.name === "node_modules" ? [] : listScripts(relative)
    }
    return /\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(entry.name) && !entry.name.endsWith(".d.ts")
      ? [relative]
      : []
  })
}

/** @returns Every file SCOPE covers, relative to the package root, sorted. */
export function listScope(): string[] {
  return [
    ...SCOPE.whole.flatMap((dir) => listScripts(dir)),
    ...SCOPE.colocated.flatMap((dir) => listScripts(dir).filter((file) => RUNNABLE.test(file))),
  ].sort()
}

/** @returns Every script under a `colocated` folder that is not a test, spec or story: the package's own code, sorted. */
export function listSources(): string[] {
  return SCOPE.colocated
    .flatMap((dir) => listScripts(dir).filter((file) => !RUNNABLE.test(file)))
    .sort()
}

/**
 * @param config - A vitest config file.
 * @returns Every test file that config runs, relative to the package root.
 * @throws {Error} when vitest prints no list, or an entry with no file.
 */
export function listRunnerFiles(config: string): string[] {
  const output = execFileSync(
    process.execPath,
    [
      path.join(ROOT, "node_modules", "vitest", "vitest.mjs"),
      "list",
      "--filesOnly",
      "--json",
      "--config",
      config,
      "--configLoader",
      "runner",
    ],
    { cwd: ROOT, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
  )
  const listed: unknown = JSON.parse(output)
  if (!Array.isArray(listed)) throw new Error(`vitest list --config ${config} printed no list.`)
  return listed.map((one: unknown) => {
    const file: unknown =
      typeof one === "object" && one !== null ? Reflect.get(one, "file") : undefined
    if (typeof file !== "string") {
      throw new Error(`vitest list --config ${config} printed an entry with no file.`)
    }
    return path.relative(ROOT, file).split(path.sep).join("/")
  })
}
