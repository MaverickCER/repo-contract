import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

import { SETUP_PATHS, diagnoseSetup, gatherSetup } from "../../../bin/doctor-setup.mjs"
import { CONTRACT_RUNNER_TEMPLATE } from "../../../bin/templates.mjs"
import type { PathKind, SetupFacts } from "../../../bin/doctor-setup.mjs"

const PACKAGE = JSON.stringify({
  name: "demo",
  scripts: { contract: "tsx scripts/contract.mjs" },
  devDependencies: { tsx: "^4.0.0", "repo-contract": "^0.17.0" },
})

const BASIC_CHECKS = ["lint", "format"]

/** A project init has fully set up: npm, a config that spreads basic, every tool declared. */
function ready(overrides: Partial<SetupFacts> = {}): SetupFacts {
  return {
    nodeVersion: "22.12.0",
    minimumNode: "22.0.0",
    kinds: {
      "package.json": "file",
      "repo-contract.config.mts": "file",
      scripts: "dir",
      "scripts/contract.mjs": "file",
      "package-lock.json": "file",
    } satisfies Record<string, PathKind>,
    packageJson: PACKAGE,
    config: "export default { ...createBasicTier() }\n",
    getTierChecks: () => BASIC_CHECKS,
    toolsOf: () => [],
    ...overrides,
  }
}

function ids(facts: SetupFacts): string[] {
  return diagnoseSetup(facts).map((finding) => finding.id)
}

describe("diagnoseSetup", () => {
  it("finds nothing in a project init has set up", () => {
    expect(diagnoseSetup(ready())).toEqual([])
  })

  it("reports a Node version below the supported minimum, with the command that installs one", () => {
    const [finding] = diagnoseSetup(ready({ nodeVersion: "20.18.1" }))
    expect(finding).toEqual({
      id: "node-version",
      severity: "fail",
      message: "Node.js 20.18.1 is older than 22.0.0, the oldest version repo-contract supports.",
      hint: "Install Node.js 22 or later, for example with `nvm install 22`, then run the command again.",
    })
    expect(ids(ready({ nodeVersion: "22.0.0" }))).toEqual([])
    expect(ids(ready({ nodeVersion: "21.99.99" }))).toEqual(["node-version"])
    expect(ids(ready({ nodeVersion: "24.0.0-pre" }))).toEqual([])
  })

  it("reports a missing package.json and stops, since every other check reads it", () => {
    expect(diagnoseSetup(ready({ kinds: {}, packageJson: undefined, config: undefined }))).toEqual([
      {
        id: "package-json-missing",
        severity: "fail",
        message: "There is no package.json here, and init adds the contract to one.",
        hint: "Run `npm init -y`, then `npx repo-contract init --preset basic`.",
      },
    ])
  })

  it("reports a package.json that is not JSON, or not an object", () => {
    const [notJson] = diagnoseSetup(ready({ packageJson: "{ name: demo" }))
    expect(notJson?.id).toBe("package-json-invalid")
    expect(notJson?.severity).toBe("fail")
    expect(notJson?.message).toMatch(/^package\.json is not valid JSON: /)
    expect(notJson?.hint).toBe(
      "Fix package.json so it holds one JSON object, then run the command again.",
    )
    for (const text of ["[]", "null", '"demo"']) {
      expect(diagnoseSetup(ready({ packageJson: text }))).toEqual([
        {
          id: "package-json-invalid",
          severity: "fail",
          message: "package.json must hold one JSON object at the top.",
          hint: "Fix package.json so it holds one JSON object, then run the command again.",
        },
      ])
    }
  })

  it("reports each link init would refuse, file or directory", () => {
    const findings = diagnoseSetup(
      ready({
        kinds: { ...ready().kinds, "package.json": "link", scripts: "link" },
      }),
    )
    expect(findings.filter((finding) => finding.id === "link")).toEqual([
      {
        id: "link",
        severity: "fail",
        message: "package.json is a link, and init does not read or write through links.",
        hint: "Replace package.json with a copy of the file it points to.",
      },
      {
        id: "link",
        severity: "fail",
        message: "scripts is a link, and init does not read or write through links.",
        hint: "Replace scripts with a real directory.",
      },
    ])
  })

  it("reports a directory where init writes a file, and a file where it needs a directory", () => {
    const findings = diagnoseSetup(
      ready({
        kinds: {
          ...ready().kinds,
          "repo-contract.config.mts": "dir",
          ".github": "file",
        },
      }),
    )
    expect(findings).toContainEqual({
      id: "not-a-file",
      severity: "fail",
      message: "repo-contract.config.mts is a directory, where init writes a file.",
      hint: "Rename or remove the directory repo-contract.config.mts.",
    })
    expect(findings).toContainEqual({
      id: "not-a-directory",
      severity: "fail",
      message: ".github is a file, where init needs a directory.",
      hint: "Rename or remove the file .github.",
    })
  })

  it("reports a path that is neither a file, a directory nor a link, such as a FIFO", () => {
    const findings = diagnoseSetup(
      ready({ kinds: { ...ready().kinds, "AGENTS.md": "other", ".github": "other" } }),
    )
    expect(findings.map((finding) => finding.message)).toEqual([
      "AGENTS.md is not a regular file, where init writes a file.",
      ".github is not a directory, where init needs a directory.",
    ])
  })

  it("covers every path init refuses", () => {
    expect(SETUP_PATHS.files).toEqual([
      "package.json",
      "repo-contract.config.mts",
      "scripts/contract.mjs",
      "AGENTS.md",
      ".github/workflows/contract.yml",
    ])
    expect(SETUP_PATHS.directories).toEqual(["scripts", ".github", ".github/workflows"])
  })

  it("reports a config, runner or contract script that is missing, with the command that adds it", () => {
    const missingConfig = diagnoseSetup(
      ready({
        kinds: { "package.json": "file", "package-lock.json": "file" },
        config: undefined,
      }),
    )
    expect(missingConfig).toEqual([
      {
        id: "config-missing",
        severity: "info",
        message: "There is no repo-contract.config.mts, so no contract runs yet.",
        hint: "Run `npx repo-contract init --preset basic`.",
      },
    ])
    expect(diagnoseSetup(ready({ kinds: without(ready().kinds, "scripts/contract.mjs") }))).toEqual(
      [
        {
          id: "runner-missing",
          severity: "warn",
          message: "There is no scripts/contract.mjs, the runner the contract script starts.",
          hint: "Run `npx repo-contract init`; it adds only the files that are missing.",
        },
      ],
    )
    const noScript = JSON.stringify({ devDependencies: { tsx: "^4.0.0" } })
    expect(diagnoseSetup(ready({ packageJson: noScript }))).toEqual([
      {
        id: "script-missing",
        severity: "warn",
        message: 'package.json has no "contract" script, so `npm run contract` does not run.',
        hint: 'Run `npm pkg set scripts.contract="tsx scripts/contract.mjs"`.',
      },
    ])
  })

  it("reports tsx missing with the install command of the project's package manager", () => {
    const noTsx = JSON.stringify({ scripts: { contract: "tsx scripts/contract.mjs" } })
    expect(diagnoseSetup(ready({ packageJson: noTsx }))).toEqual([
      {
        id: "tsx-missing",
        severity: "warn",
        message: "tsx is not a devDependency, and the contract script runs through it.",
        hint: "Run `npm i -D tsx`.",
      },
    ])
    const pnpm: Record<string, PathKind> = {
      "package.json": "file",
      "pnpm-lock.yaml": "file",
      ...projectFilesOnly(),
    }
    expect(diagnoseSetup(ready({ packageJson: noTsx, kinds: pnpm }))[0]?.hint).toBe(
      "Run `pnpm add -D tsx`.",
    )
  })

  it("reports the tier's tools that are not installed, with one install command", () => {
    const findings = diagnoseSetup(
      ready({
        toolsOf: (checks: readonly string[]) =>
          checks.includes("lint")
            ? [
                { check: "lint", preset: "eslint", dependency: "eslint" },
                { check: "format", preset: "prettier", dependency: "prettier" },
              ]
            : [],
      }),
    )
    expect(findings).toEqual([
      {
        id: "tools-missing",
        severity: "warn",
        message:
          "Tier basic runs tools that are not devDependencies: eslint (check lint), prettier (check format).",
        hint: 'Run `npm i -D "eslint@^10.13.0" prettier@3.9.10`.',
      },
    ])
  })

  it("names no tools when the config spreads no tier, or the tiers cannot load", () => {
    const toolsOf = () => [{ check: "lint", preset: "eslint", dependency: "eslint" }]
    expect(ids(ready({ config: "export default {}\n", toolsOf }))).toEqual([])
    expect(ids(ready({ getTierChecks: undefined, toolsOf }))).toEqual([])
  })

  it("reports a lockfile init cannot use, lockfiles of two managers, and a packageManager that disagrees", () => {
    const bunOnly: Record<string, PathKind> = { ...noLockfile(), "bun.lock": "file" }
    const [bun] = diagnoseSetup(ready({ kinds: bunOnly }))
    expect(bun).toEqual({
      id: "lockfile-unsupported",
      severity: "warn",
      message:
        "The only lockfile is bun.lock, and Bun is not a supported package manager, so init uses npm.",
      hint: "Run `npm install`, `pnpm install` or `yarn install` first, so the lockfile of a supported manager exists.",
    })

    const both: SetupFacts["kinds"] = { ...ready().kinds, "yarn.lock": "file" }
    expect(diagnoseSetup(ready({ kinds: both }))).toEqual([
      {
        id: "lockfile-conflict",
        severity: "warn",
        message:
          "Lockfiles of two package managers are here (package-lock.json, yarn.lock), and init uses yarn.",
        hint: "Delete the lockfile of the package manager you do not use.",
      },
    ])

    const pinned = JSON.stringify({ ...JSON.parse(PACKAGE), packageManager: "pnpm@9.15.0" })
    expect(diagnoseSetup(ready({ packageJson: pinned }))).toEqual([
      {
        id: "package-manager-mismatch",
        severity: "warn",
        message: 'package.json sets "packageManager" to pnpm, but the lockfiles make init use npm.',
        hint: "Run `pnpm install` so pnpm-lock.yaml exists, or remove the packageManager field.",
      },
    ])
    const yarnPinned = JSON.stringify({ ...JSON.parse(PACKAGE), packageManager: "yarn@4.5.0" })
    expect(diagnoseSetup(ready({ packageJson: yarnPinned }))[0]?.hint).toBe(
      "Run `yarn install` so yarn.lock exists, or remove the packageManager field.",
    )
    const npmPinned = JSON.stringify({ ...JSON.parse(PACKAGE), packageManager: "npm@10.9.0" })
    expect(ids(ready({ packageJson: npmPinned }))).toEqual([])
    const bunPinned = JSON.stringify({ ...JSON.parse(PACKAGE), packageManager: "bun@1.1.0" })
    expect(ids(ready({ packageJson: bunPinned }))).toEqual([])
  })
})

describe("diagnoseSetup: the runner's content", () => {
  /**
   * @param name - A fixture holding the runner a released init wrote.
   * @returns Its text.
   */
  const released = (name: string): string =>
    readFileSync(new URL(`../../fixtures/runners/${name}`, import.meta.url), "utf8")

  it("finds nothing in the runner this version writes, with LF or CRLF line ends", () => {
    expect(diagnoseSetup(ready({ runner: CONTRACT_RUNNER_TEMPLATE }))).toEqual([])
    expect(
      diagnoseSetup(ready({ runner: CONTRACT_RUNNER_TEMPLATE.replaceAll("\n", "\r\n") })),
    ).toEqual([])
  })

  it.each([
    ["contract-v0.8.4-to-v0.13.0.mjs.txt", "0.8.4 to 0.13.0"],
    ["contract-v0.14.0-to-v0.15.0.mjs.txt", "0.14.0 to 0.15.0"],
    ["contract-v0.16.0.mjs.txt", "0.16.0"],
  ])("warns that %s is an older runner, with the command that replaces it", (name, versions) => {
    expect(diagnoseSetup(ready({ runner: released(name) }))).toEqual([
      {
        id: "runner-outdated",
        severity: "warn",
        message: `scripts/contract.mjs is the runner repo-contract ${versions} wrote, so it misses later fixes to it, such as naming a report it cannot write instead of stopping before any check prints.`,
        hint: "Run `rm scripts/contract.mjs && npx repo-contract init`: init writes only missing files, so this puts the current runner in its place.",
      },
    ])
  })

  it("leaves a runner changed by hand alone, saying so", () => {
    expect(
      diagnoseSetup(ready({ runner: `${released("contract-v0.16.0.mjs.txt")}// mine\n` })),
    ).toEqual([
      {
        id: "runner-edited",
        severity: "info",
        message:
          "scripts/contract.mjs differs from every runner repo-contract has written, so doctor leaves it alone.",
        hint: 'Compare it with the runner in the Guide\'s "The runner and CI integration" section and copy in the changes you want.',
      },
    ])
  })
})

describe("gatherSetup", () => {
  it("reads the runner when it is a regular file", async () => {
    const facts = await gatherSetup({
      kindOf: async (file: string) =>
        file === "scripts/contract.mjs" || file === "package.json" ? "file" : undefined,
      readFile: async (file: string) => `text of ${file}`,
      nodeVersion: "22.1.0",
      minimumNode: "22.0.0",
      getTierChecks: undefined,
      toolsOf: () => [],
    })
    expect(facts.runner).toBe("text of scripts/contract.mjs")
  })

  it("reads the kind of each path, the two files, and the Node version it is given", async () => {
    const kinds: Record<string, PathKind> = {
      "package.json": "file",
      scripts: "dir",
      "yarn.lock": "file",
    }
    const asked: string[] = []
    const facts = await gatherSetup({
      kindOf: async (file: string) => {
        asked.push(file)
        return kinds[file]
      },
      readFile: async (file: string) => (file === "package.json" ? "{}" : undefined),
      nodeVersion: "22.1.0",
      minimumNode: "22.0.0",
      getTierChecks: undefined,
      toolsOf: () => [],
    })
    expect(facts.kinds).toEqual(kinds)
    expect(facts.packageJson).toBe("{}")
    expect(facts.config).toBeUndefined()
    expect(facts.runner).toBeUndefined()
    expect(facts.nodeVersion).toBe("22.1.0")
    expect(asked).toEqual(
      expect.arrayContaining(["package.json", "bun.lockb", ".github/workflows"]),
    )
  })

  it("reads no file that is not a regular file", async () => {
    const read: string[] = []
    await gatherSetup({
      kindOf: async (file: string) => (file === "package.json" ? "link" : undefined),
      readFile: async (file: string) => {
        read.push(file)
        return "{}"
      },
      nodeVersion: "22.1.0",
      minimumNode: "22.0.0",
      getTierChecks: undefined,
      toolsOf: () => [],
    })
    expect(read).toEqual([])
  })
})

/** The project's paths, without its lockfile. */
function noLockfile(): Record<string, PathKind> {
  return without(ready().kinds, "package-lock.json")
}

/** The paths init writes, without package.json or a lockfile. */
function projectFilesOnly(): Record<string, PathKind> {
  return without(ready().kinds, "package-lock.json", "package.json")
}

function without(kinds: SetupFacts["kinds"], ...names: string[]): Record<string, PathKind> {
  return Object.fromEntries(
    Object.entries(kinds).filter(
      (entry): entry is [string, PathKind] => entry[1] !== undefined && !names.includes(entry[0]),
    ),
  )
}
