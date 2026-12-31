import { spawnSync } from "node:child_process"
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { detectPresets, PRESET_DEPENDENCIES, TIER_PRESET_NAMES } from "../../bin/preset-catalog.mjs"
import {
  buildConfigTemplate,
  buildTierConfigTemplate,
  CONTRACT_RUNNER_TEMPLATE,
} from "../../bin/templates.mjs"
import { runNpm } from "../../scripts/npm-pack.mjs"
import { listTypescriptBlocks } from "../helpers/compile-virtual.js"
import { expectNonEmpty } from "../helpers/expect-non-empty.js"
import { CONFIG_LINES } from "../helpers/generated-config-lines.js"
import { createConsumerFixture, removeConsumerFixture } from "../helpers/pack-consumer.js"
import { requireBuilt } from "../helpers/dist-built.js"

/**
 * The published types use Node's own capabilities (`spawn` from node:child_process, `process.env`), so
 * typed use needs @types/node, an optional peer dependency (package.json). The emitted declarations
 * keep `/// <reference types="node" preserve="true" />` (src/types.ts), so a project without it gets
 * one named error instead of a pile of unexplained ones. This suite compiles every typed entry point of
 * the packed tarball in a fresh project on the oldest supported TypeScript (the peer floor): first with
 * no @types/node, which must fail naming it, then with the oldest @types/node major the peer range
 * allows, which must pass.
 *
 * Nothing from this repository may reach that project. It lives in the system temp folder, so the
 * parent-folder walk for node_modules cannot find the repo's packages; `typeRoots` is pinned to its own
 * node_modules/@types; and every file the compiler loads must sit inside it (TypeScript's lib folder is
 * inside it too). A planted tsconfig that points typeRoots at the repo proves that check catches a leak.
 *
 * The same project also compiles the main path a TypeScript consumer takes, as written, with no casts: the config
 * `repo-contract init` writes (with every preset init can detect) and its runner, each tier's config from `init --preset`, and the
 * README's checks block inside a config. Each is the generator's or the page's own text.
 */

const REPO_ROOT = realpathSync.native(fileURLToPath(new URL("../../", import.meta.url)))
const TYPESCRIPT_FLOOR = "typescript@~5.8.0"
const TYPES_NODE_FLOOR = "@types/node@22"
const ENTRY_POINTS = [
  "repo-contract",
  "repo-contract/presets",
  "repo-contract/helpers",
  "repo-contract/affected",
  "repo-contract/metrics",
  "repo-contract/tiers",
  "repo-contract/config",
  "repo-contract/config/knip",
  "repo-contract/config/stryker",
  "repo-contract/config/tsup",
  "repo-contract/config/typedoc",
  "repo-contract/config/vitest",
]

/**
 * Installs every package the consumer needs, in one command. A `--no-save` install prunes whatever package.json does
 * not list, so each call names the tarball and every earlier package again.
 * @param consumerDir - The consumer project.
 * @param specs - The tarball path and each package spec.
 */
function installOrThrow(consumerDir: string, specs: readonly string[]): void {
  const result = runNpm(["install", ...specs, "--no-save", "--no-audit", "--no-fund"], {
    cwd: consumerDir,
  })
  if (result.status !== 0)
    throw new Error(`npm install ${specs.join(" ")} failed: ${result.stderr}`)
}

function compile(
  consumerDir: string,
  extra: readonly string[] = [],
  project = "tsconfig.json",
): { status: number | null; output: string } {
  const result = spawnSync(
    process.execPath,
    [path.join("node_modules", "typescript", "bin", "tsc"), "-p", project, ...extra],
    { cwd: consumerDir, encoding: "utf8" },
  )
  return { status: result.status, output: `${result.stdout}${result.stderr}` }
}

/**
 * The files a compile loads from outside the consumer project, by real path.
 * @param consumerDir - The consumer project, as a real path.
 * @param project - The tsconfig to list.
 * @returns Each loaded file outside `consumerDir`; empty when nothing leaked in.
 */
function filesOutside(consumerDir: string, project = "tsconfig.json"): string[] {
  const { output } = compile(consumerDir, ["--listFilesOnly"], project)
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("/") || /^[A-Za-z]:[\\/]/.test(line))
    .map((file) => realpathSync.native(file))
    .filter((file) => !file.startsWith(consumerDir + path.sep))
}

function writeTsconfig(options: {
  readonly consumerDir: string
  readonly name: string
  readonly typeRoots: readonly string[]
  readonly types: readonly string[]
  readonly files?: readonly string[]
  readonly checkJs?: boolean
}): void {
  const { consumerDir, name, typeRoots, types, files = ["consumer.ts"], checkJs = false } = options
  writeFileSync(
    path.join(consumerDir, name),
    JSON.stringify({
      compilerOptions: {
        module: "nodenext",
        moduleResolution: "nodenext",
        target: "es2022",
        strict: true,
        noEmit: true,
        skipLibCheck: false,
        allowJs: checkJs,
        checkJs,
        types,
        typeRoots,
      },
      files,
    }),
  )
}

/** A package.json that declares every tool `repo-contract init` can detect, publishing dist/. */
function packageWithEveryTool(): { devDependencies: Record<string, string>; files: string[] } {
  const tools: string[] = []
  for (const dependency of Object.values<unknown>(PRESET_DEPENDENCIES)) {
    for (const tool of Array.isArray(dependency) ? dependency : [dependency]) {
      if (typeof tool === "string") tools.push(tool)
    }
  }
  return { devDependencies: Object.fromEntries(tools.map((tool) => [tool, "*"])), files: ["dist/"] }
}

/**
 * The main path's files, by name, laid out as init lays them out: the flat config init writes and the runner that
 * imports it (scripts/contract.mjs, checked as JavaScript), each tier's config, and README.md's checks block in a
 * config with the same spawn and env lines.
 * @returns file name to text.
 */
function mainPathFiles(): Record<string, string> {
  const { detected } = detectPresets(packageWithEveryTool())
  const readme = readFileSync(path.join(REPO_ROOT, "README.md"), "utf8")
  // An empty block would leave the config unbalanced, so the compile below would fail on it.
  const [checks = ""] = expectNonEmpty(listTypescriptBlocks(readme), "README.md ts blocks")
  return {
    "repo-contract.config.mts": buildConfigTemplate(
      expectNonEmpty(detected, "detected presets"),
      CONFIG_LINES,
    ),
    ...Object.fromEntries(
      TIER_PRESET_NAMES.map((tier) => [
        `config-${tier}.mts`,
        buildTierConfigTemplate(tier, CONFIG_LINES),
      ]),
    ),
    "scripts/contract.mjs": CONTRACT_RUNNER_TEMPLATE,
    "readme-checks.mts": [
      CONFIG_LINES.spawnImport,
      'import { defineRepoContract, withholdStepFiles } from "repo-contract"',
      'import { createFormatCheck, createLintCheck, createTypecheckCheck } from "repo-contract/presets"',
      "",
      "export default defineRepoContract({",
      "  spawn,",
      `  ${CONFIG_LINES.envEntry}`,
      `  ${checks.trim().replaceAll("\n", "\n  ")},`,
      "})",
      "",
    ].join("\n"),
  }
}

describe("consumer types (packed tarball)", () => {
  requireBuilt(["index.js"])
  let consumerDir: string
  let tarballPath: string

  beforeAll(() => {
    const fixture = createConsumerFixture("repo-contract-consumer-types-")
    // On macOS the temp folder is a link (/var -> /private/var), and on Windows its name can be the short form
    // (RUNNER~1), which only the native call expands: compare native real paths only.
    consumerDir = realpathSync.native(fixture.consumerDir)
    tarballPath = fixture.tarballPath
    installOrThrow(consumerDir, [tarballPath, TYPESCRIPT_FLOOR])
    writeTsconfig({
      consumerDir,
      name: "tsconfig.json",
      typeRoots: [path.join(consumerDir, "node_modules", "@types")],
      types: [],
    })
    // The planted leak: typeRoots pointed at the repo, which has @types/node installed.
    writeTsconfig({
      consumerDir,
      name: "tsconfig.leak.json",
      typeRoots: [path.join(REPO_ROOT, "node_modules", "@types")],
      types: ["node"],
    })
    writeFileSync(
      path.join(consumerDir, "consumer.ts"),
      [
        ...ENTRY_POINTS.map((entry, index) => `import * as entry${String(index)} from "${entry}"`),
        `export const ENTRIES = [${ENTRY_POINTS.map((_, index) => `entry${String(index)}`).join(", ")}]`,
        "",
      ].join("\n"),
    )
    const mainPath = Object.entries(mainPathFiles())
    for (const [name, text] of mainPath) {
      mkdirSync(path.dirname(path.join(consumerDir, name)), { recursive: true })
      writeFileSync(path.join(consumerDir, name), text)
    }
    writeTsconfig({
      consumerDir,
      name: "tsconfig.main-path.json",
      typeRoots: [path.join(consumerDir, "node_modules", "@types")],
      types: ["node"],
      files: mainPath.map(([name]) => name),
      checkJs: true,
    })
  }, 180_000)

  afterAll(() => {
    removeConsumerFixture(consumerDir)
  })

  it("sits outside the repository, so no parent node_modules folder is the repo's", () => {
    expect(consumerDir.startsWith(REPO_ROOT + path.sep)).toBe(false)
    expect(REPO_ROOT.startsWith(consumerDir + path.sep)).toBe(false)
  })

  it("catches a leak: typeRoots pointed at the repo loads the repo's @types/node", () => {
    expect(filesOutside(consumerDir, "tsconfig.leak.json")).toContain(
      realpathSync.native(path.join(REPO_ROOT, "node_modules", "@types", "node", "index.d.ts")),
    )
  }, 120_000)

  it("fails without @types/node with only the errors GUIDE.md documents", () => {
    const { status, output } = compile(consumerDir)
    expect(status).not.toBe(0)
    expect(output).toContain("error TS2688: Cannot find type definition file for 'node'")
    // The documented errors and nothing else (GUIDE.md "Runtime support", step 3): the missing node types, and
    // each node: module the published types import. Any other error would be a defect in repo-contract's types.
    const errors = output.split("\n").filter((line) => line.includes(": error TS"))
    const undocumented = errors.filter(
      (line) =>
        !line.includes("error TS2688: Cannot find type definition file for 'node'") &&
        !/error TS2307: Cannot find module 'node:[a-z_/]+'/.test(line),
    )
    expect(errors.length).toBeGreaterThan(0)
    expect(undocumented).toEqual([])
    expect(filesOutside(consumerDir)).toEqual([])
  }, 120_000)

  it("compiles every typed entry point with the oldest @types/node major the peer range allows", () => {
    installOrThrow(consumerDir, [tarballPath, TYPESCRIPT_FLOOR, TYPES_NODE_FLOOR])
    const { status, output } = compile(consumerDir)
    expect(output).toBe("")
    expect(status).toBe(0)
    expect(filesOutside(consumerDir)).toEqual([])
  }, 180_000)

  it("compiles the config and runner init writes, each tier's config and README.md's checks block, strict and with no casts", () => {
    // Runs after the @types/node install above: the generated configs import node:child_process and read process.env.
    const files = Object.entries(mainPathFiles())
    const casts = files.filter(([, text]) =>
      /\bas\s+(?:unknown|never|any)\b|\bsatisfies\b/.test(text),
    )
    expect(casts.map(([name]) => name)).toEqual([])
    const { status, output } = compile(consumerDir, [], "tsconfig.main-path.json")
    expect(output).toBe("")
    expect(status).toBe(0)
    expect(filesOutside(consumerDir, "tsconfig.main-path.json")).toEqual([])
  }, 120_000)
})
