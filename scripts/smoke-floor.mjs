// Node-floor smoke test, run from the package's checkout on the exact `engines.node` floor:
//
//   node scripts/smoke-floor.mjs <consumer-dir> [--core <module> | --no-core]
//   node scripts/smoke-floor.mjs --from-tgz <artifacts-dir> [--core <module> | --no-core]
//
// <consumer-dir> is a folder where the packed package is already installed, as CI's floor job
// leaves it. --from-tgz is for local trials only: it installs the single .tgz in <artifacts-dir>
// into a fresh folder first. A test keeps CI from passing it.
//
// It refuses to run on any Node but the floor that the checkout's package.json `engines.node`
// names (form ">=x.y.z"). Then it loads every entry the installed package's `exports` declares:
// ESM `import` for an import condition, CommonJS `require` for a require condition, and JSON both
// ways. A `*` pattern is expanded against the installed files. A dual entry must export the same
// names both ways.
//
// The core module's default export is an async function, called after every entry loads, so it can
// call the package's main API as a consumer would. The default is scripts/smoke-floor.core.mjs
// when the checkout has one. It is copied, with the probe, into a temp folder whose node_modules links to
// <consumer-dir>/node_modules, so the package it imports resolves to the installed copy, not to the checkout through
// the package's self-reference. Nothing is written to <consumer-dir> or the checkout; the temp folder is removed on
// exit and on SIGHUP, SIGINT or SIGTERM.
//
// Exit codes: 0 when every load and the core call succeed. 1 on the wrong Node or any failure.
// 2 on a usage error, a missing folder or package, or an engines.node it cannot read.
// Node built-ins only, and self-contained, so the file can be copied into another package as is.

import { spawnSync } from "node:child_process"
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const USAGE =
  "usage: node scripts/smoke-floor.mjs <consumer-dir> | --from-tgz <artifacts-dir> [--core <module> | --no-core]"
const DEFAULT_CORE = path.join("scripts", "smoke-floor.core.mjs")
const PROBE_FILE = ".smoke-floor-probe.mjs"
const CORE_FILE = ".smoke-floor-core.mjs"
/** The signals that remove the temp folder before the script stops, with the numbers its exit status adds to 128. */
const SIGNAL_NUMBERS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 }

const PROBE = `
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const require = createRequire(import.meta.url);
const entries = JSON.parse(process.argv[2]);
const core = process.argv[3];
const names = (loaded) =>
  loaded !== null && typeof loaded === "object"
    ? Object.keys(loaded).filter((key) => key !== "default" && key !== "__esModule").sort()
    : [];
const message = (error) => (error instanceof Error ? error.message : String(error));
let failed = 0;
for (const { specifier, esm, cjs, json } of entries) {
  const got = {};
  for (const [way, wanted] of [["esm", esm], ["cjs", cjs]]) {
    if (!wanted) continue;
    try {
      got[way] =
        way === "cjs"
          ? require(specifier)
          : await import(specifier, json ? { with: { type: "json" } } : undefined);
    } catch (error) {
      failed += 1;
      console.log("FAIL " + way + " " + specifier + ": " + message(error));
    }
  }
  if (!json && got.esm && got.cjs) {
    const a = names(got.esm);
    const b = names(got.cjs);
    const onlyImport = a.filter((name) => !b.includes(name));
    const onlyRequire = b.filter((name) => !a.includes(name));
    if (onlyImport.length > 0 || onlyRequire.length > 0) {
      failed += 1;
      console.log("FAIL names " + specifier + ": only import gives [" + onlyImport.join(",") + "], only require gives [" + onlyRequire.join(",") + "]");
    }
  }
  for (const way of Object.keys(got)) console.log("OK " + way + " " + specifier);
}
if (failed === 0 && core) {
  try {
    const run = (await import(pathToFileURL(core).href)).default;
    if (typeof run !== "function") throw new Error("its default export is not a function");
    await run();
    console.log("OK core");
  } catch (error) {
    failed += 1;
    console.log("FAIL core: " + message(error));
  }
}
process.exit(failed === 0 ? 0 : 1);
`

/** A failure with the exit code it should end the run with. */
export class SmokeError extends Error {
  /**
   * @param {string} message - what went wrong.
   * @param {1 | 2} code - 1 for a failed smoke, 2 for a usage or setup error.
   */
  constructor(message, code) {
    super(message)
    this.code = code
  }
}

/**
 * Reads the arguments.
 * @param {readonly string[]} args - the arguments after the script path.
 * @returns {{ consumer?: string, fromTgz?: string, core?: string, noCore: boolean }} the run's inputs.
 * @throws {SmokeError} code 2 on any other shape.
 */
export function parseArgs(args) {
  /** @type {{ consumer?: string, fromTgz?: string, core?: string, noCore: boolean }} */
  const parsed = { noCore: false }
  const positional = []
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === "--from-tgz" || arg === "--core") {
      const value = args[index + 1]
      if (value === undefined || value.startsWith("--"))
        throw new SmokeError(`${arg} needs a path. ${USAGE}`, 2)
      if (arg === "--from-tgz") parsed.fromTgz = value
      else parsed.core = value
      index += 1
    } else if (arg === "--no-core") parsed.noCore = true
    else if (arg.startsWith("--")) throw new SmokeError(`unknown option ${arg}. ${USAGE}`, 2)
    else positional.push(arg)
  }
  if (parsed.core !== undefined && parsed.noCore)
    throw new SmokeError(`--core and --no-core conflict. ${USAGE}`, 2)
  const wanted = parsed.fromTgz === undefined ? 1 : 0
  if (positional.length !== wanted) throw new SmokeError(USAGE, 2)
  if (wanted === 1) parsed.consumer = positional[0]
  return parsed
}

/**
 * The exact floor an `engines.node` range names.
 * @param {unknown} range - the range, such as ">=22.0.0".
 * @returns {string | undefined} the version, such as "22.0.0", or undefined for any other form.
 */
export function parseFloor(range) {
  if (typeof range !== "string") return undefined
  const match = /^>=\s*(\d+\.\d+\.\d+)$/.exec(range.trim())
  return match?.[1]
}

/**
 * Every entry the manifest's `exports` declares, as the specifier a consumer writes and the ways it
 * loads.
 * @param {{ name: string, exports?: unknown, main?: string }} manifest - the installed package.json.
 * @param {readonly string[]} files - the installed files, relative to the package, with "/".
 * @returns {{ specifier: string, esm: boolean, cjs: boolean, json: boolean }[]} the entries.
 */
export function listEntries(manifest, files) {
  const exportsField = manifest.exports
  const map =
    exportsField === undefined
      ? { ".": manifest.main ?? "./index.js" }
      : typeof exportsField === "string" ||
          exportsField === null ||
          !Object.keys(exportsField).every((key) => key.startsWith("."))
        ? { ".": exportsField }
        : exportsField
  return Object.entries(map).flatMap(([key, value]) => {
    const esm = resolveTarget(value, "import")
    const cjs = resolveTarget(value, "require")
    const any = esm ?? cjs
    if (any === undefined) return []
    const json = any.endsWith(".json")
    const subpaths = key.includes("*") ? expand(key, any, files) : [key]
    return subpaths.map((subpath) => ({
      specifier: subpath === "." ? manifest.name : `${manifest.name}${subpath.slice(1)}`,
      esm: json || esm !== undefined,
      cjs: json || cjs !== undefined,
      json,
    }))
  })
}

/**
 * The file a condition resolves to, ignoring `types`.
 * @param {unknown} value - an exports value: a path, a conditions object or null.
 * @param {"import" | "require"} way - the loader asking.
 * @returns {string | undefined} the path, or undefined when this loader has none.
 */
export function resolveTarget(value, way) {
  if (typeof value === "string") return value
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined
  for (const [condition, next] of Object.entries(value)) {
    if (condition === way || condition === "node" || condition === "default") {
      const found = resolveTarget(next, way)
      if (found !== undefined) return found
    }
  }
  return undefined
}

/**
 * The subpaths a `*` pattern covers, from the files that match its target.
 * @param {string} key - the pattern key, such as "./schema/*".
 * @param {string} pattern - its target, such as "./schemas/*.schema.json".
 * @param {readonly string[]} files - the installed files.
 * @returns {string[]} the concrete subpaths, sorted.
 */
export function expand(key, pattern, files) {
  const [before = "", after = ""] = pattern.replace(/^\.\//, "").split("*")
  return files
    .filter(
      (file) =>
        file.startsWith(before) &&
        file.endsWith(after) &&
        file.length > before.length + after.length,
    )
    .map((file) => key.replaceAll("*", () => file.slice(before.length, file.length - after.length)))
    .sort()
}

/**
 * Runs the smoke from a checkout.
 * @param {{ args: readonly string[], checkout: string, node: string }} input - the arguments, the
 *   checkout folder (the working folder in CI) and the running Node's version.
 * @returns {string} the success line.
 * @throws {SmokeError} with code 1 or 2.
 */
export function runSmoke({ args, checkout, node }) {
  const options = parseArgs(args)
  const own = readJson(path.join(checkout, "package.json"), "the checkout's package.json")
  const floor = parseFloor(own.engines?.node)
  if (floor === undefined) {
    throw new SmokeError(
      `the checkout's engines.node must read ">=x.y.z", got ${JSON.stringify(own.engines?.node)}`,
      2,
    )
  }
  if (node !== floor)
    throw new SmokeError(
      `runs on Node ${node}, but the floor is ${floor}: run it on exactly ${floor}`,
      1,
    )

  const corePath = options.noCore
    ? undefined
    : options.core !== undefined
      ? path.resolve(checkout, options.core)
      : existsSync(path.join(checkout, DEFAULT_CORE))
        ? path.join(checkout, DEFAULT_CORE)
        : undefined
  if (corePath !== undefined && !existsSync(corePath))
    throw new SmokeError(`the core module ${corePath} does not exist`, 2)

  if (options.fromTgz !== undefined) {
    const trial = mkdtempSync(path.join(tmpdir(), "smoke-floor-"))
    try {
      installTarball(path.resolve(checkout, options.fromTgz), trial)
      return runSmokeConsumer(trial, own.name, corePath, node)
    } finally {
      rmSync(trial, { recursive: true, force: true })
    }
  }
  return runSmokeConsumer(path.resolve(checkout, options.consumer ?? ""), own.name, corePath, node)
}

function runSmokeConsumer(consumer, name, corePath, node) {
  if (!existsSync(consumer))
    throw new SmokeError(`the consumer folder ${consumer} does not exist`, 2)
  const installed = path.join(consumer, "node_modules", ...name.split("/"))
  if (!existsSync(path.join(installed, "package.json"))) {
    throw new SmokeError(`${name} is not installed in ${consumer}: ${installed} is missing`, 2)
  }
  const manifest = readJson(
    path.join(installed, "package.json"),
    `the installed ${name}'s package.json`,
  )
  const files = readdirSync(installed, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path
        .relative(installed, path.join(entry.parentPath ?? entry.path, entry.name))
        .split(path.sep)
        .join("/"),
    )
    .filter((file) => !file.startsWith("node_modules/"))
  const entries = listEntries(manifest, files)
  if (entries.length === 0) throw new SmokeError(`${name} declares no loadable entry in exports`, 1)

  // The probe and the core run from a temp folder of their own, never the consumer folder, which this script must not
  // write to. Its node_modules is a link to the consumer's, so every import still resolves to the installed copy.
  const work = mkdtempSync(path.join(tmpdir(), "smoke-floor-run-"))
  const cleanUp = () => rmSync(work, { recursive: true, force: true })
  const stopped = (signal) => {
    cleanUp()
    process.exit(128 + (SIGNAL_NUMBERS[signal] ?? 15))
  }
  for (const signal of Object.keys(SIGNAL_NUMBERS)) process.once(signal, stopped)
  const probe = path.join(work, PROBE_FILE)
  const coreCopy = path.join(work, CORE_FILE)
  try {
    // A junction on Windows needs no privilege; elsewhere the type is ignored.
    symlinkSync(path.join(consumer, "node_modules"), path.join(work, "node_modules"), "junction")
    writeFileSync(probe, PROBE)
    const probeArgs = [probe, JSON.stringify(entries)]
    if (corePath !== undefined) {
      copyFileSync(corePath, coreCopy)
      probeArgs.push(coreCopy)
    }
    const result = spawnSync(process.execPath, probeArgs, { cwd: work, encoding: "utf8" })
    process.stdout.write(result.stdout)
    process.stderr.write(result.stderr)
    if (result.status !== 0)
      throw new SmokeError(`smoke failed on Node ${node}; see the FAIL lines above`, 1)
    const loads = result.stdout.split("\n").filter((line) => line.startsWith("OK ")).length
    return `${name}: ${entries.length} entries, ${loads} loads OK on Node ${node}`
  } finally {
    for (const signal of Object.keys(SIGNAL_NUMBERS)) process.removeListener(signal, stopped)
    cleanUp()
  }
}

function installTarball(artifacts, consumer) {
  let found
  try {
    found = readdirSync(artifacts).filter((file) => file.endsWith(".tgz"))
  } catch (error) {
    throw new SmokeError(
      `cannot read ${artifacts}: ${error instanceof Error ? error.message : String(error)}`,
      2,
    )
  }
  if (found.length !== 1)
    throw new SmokeError(`expected one .tgz in ${artifacts}, found ${found.length}`, 2)
  writeFileSync(
    path.join(consumer, "package.json"),
    JSON.stringify({ name: "smoke-floor-consumer", version: "0.0.0", private: true }),
  )
  const args = [
    "install",
    path.join(artifacts, found[0]),
    "--no-save",
    "--no-package-lock",
    "--no-audit",
    "--no-fund",
    "--ignore-scripts",
  ]
  // Windows runs npm as npm.cmd, which Node spawns only through a shell. A shell joins arguments
  // with spaces, so quote any that hold one.
  const windows = process.platform === "win32"
  const argv = windows ? args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)) : args
  const result = spawnSync("npm", argv, {
    cwd: consumer,
    encoding: "utf8",
    stdio: "inherit",
    shell: windows,
  })
  if (result.status !== 0)
    throw new SmokeError(`npm install exited ${String(result.status ?? result.signal)}`, 1)
}

function readJson(file, label) {
  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch (error) {
    throw new SmokeError(
      `cannot read ${label} at ${file}: ${error instanceof Error ? error.message : String(error)}`,
      2,
    )
  }
}

// Self-contained on purpose (see the header), so this repeats scripts/is-main.mjs's check: compare
// real paths, since a symlinked checkout or macOS's /tmp makes the paths differ as written.
function getIsMain() {
  const entry = process.argv[1]
  if (entry === undefined || entry === "") return false
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (getIsMain()) {
  try {
    console.log(
      `[smoke-floor] ${runSmoke({ args: process.argv.slice(2), checkout: process.cwd(), node: process.versions.node })}`,
    )
  } catch (error) {
    console.error(`[smoke-floor] ${error instanceof Error ? error.message : String(error)}`)
    process.exit(error instanceof SmokeError ? error.code : 1)
  }
}
