import { spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import {
  readWorkspaces,
  renderWorkspaceSummary,
  runWorkspaceContracts,
} from "../../../src/affected/index.js"
import { defineRepoContract, runRepoContract } from "../../../src/index.js"
import { assertScratchDir } from "../../helpers/scratch-dir.js"

// examples/monorepo runs its flow on an npm layout. This runs the same flow on each package manager's layout: read the
// workspaces from that manager's files, take the workspaces a change reaches, run a real contract in each one's
// folder, and render one summary. Nothing is installed: readWorkspaces reads files, so a pnpm or Yarn layout needs
// neither tool.

/** The demo monorepo's workspaces: apps/web uses packages/ui, which uses packages/core. */
const MEMBERS: Readonly<Record<string, string>> = {
  "packages/core/package.json": JSON.stringify({ name: "@mono/core" }),
  "packages/ui/package.json": JSON.stringify({
    name: "@mono/ui",
    dependencies: { "@mono/core": "workspace:*" },
  }),
  "apps/web/package.json": JSON.stringify({
    name: "@mono/web",
    dependencies: { "@mono/ui": "workspace:*" },
  }),
}

/** Each package manager's root files, as that manager writes them. */
const LAYOUTS = {
  npm: {
    "package.json": JSON.stringify({ private: true, workspaces: ["packages/*", "apps/*"] }),
    "package-lock.json": "{}",
  },
  pnpm: {
    "package.json": JSON.stringify({ private: true }),
    "pnpm-workspace.yaml": "packages:\n  - 'packages/*'\n  - \"apps/*\"\n",
    "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
  },
  yarn: {
    "package.json": JSON.stringify({
      private: true,
      workspaces: { packages: ["packages/*", "apps/*"] },
    }),
    "yarn.lock": "",
  },
} as const satisfies Record<string, Readonly<Record<string, string>>>

const scratchRoots: string[] = []
afterAll(() => {
  for (const dir of scratchRoots) rmSync(assertScratchDir(dir), { recursive: true, force: true })
})

/**
 * Writes one layout to a new scratch folder, so each workspace's contract runs in a real folder.
 * @param files - every file of the layout, by path from its root.
 * @returns the scratch root.
 */
function plant(files: Readonly<Record<string, string>>): string {
  const root = assertScratchDir(mkdtempSync(path.join(tmpdir(), "rc-workspaces-managers-")))
  scratchRoots.push(root)
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  return root
}

/**
 * Runs examples/monorepo's flow on one layout.
 * @param manager - which package manager's root files to use.
 * @param changedFiles - the files a change touched.
 * @returns the manager readWorkspaces told, and the rendered summary.
 */
async function runFlow(
  manager: keyof typeof LAYOUTS,
  changedFiles: readonly string[],
): Promise<{ manager: string; summary: string }> {
  const files = { ...LAYOUTS[manager], ...MEMBERS }
  const root = plant(files)
  const read = readWorkspaces(files)
  if (!read.ok) throw new Error(read.error)
  const summary = await runWorkspaceContracts({
    layout: read.layout,
    changedFiles,
    run: async (workspace) => {
      const { verdict } = await runRepoContract(
        defineRepoContract({
          spawn,
          env: process.env,
          checks: {
            hello: {
              run: [process.execPath, "-e", `console.log(${JSON.stringify(workspace.name)})`],
              cwd: path.join(root, workspace.dir),
              policy: () => ({ outcome: "pass", rationale: "the workspace's checks ran" }),
            },
          },
        }),
      )
      return verdict
    },
  })
  return { manager: read.layout.manager, summary: renderWorkspaceSummary(summary) }
}

describe.each(Object.keys(LAYOUTS) as (keyof typeof LAYOUTS)[])(
  "examples/monorepo's flow on a %s layout",
  (manager) => {
    it("tells the manager from its files", async () => {
      expect((await runFlow(manager, [])).manager).toBe(manager)
    })

    it("runs every workspace a change in packages/core reaches, and prints one summary", async () => {
      expect((await runFlow(manager, ["packages/core/index.ts"])).summary).toBe(
        [
          "[PASS] @mono/web",
          "[PASS] @mono/core",
          "[PASS] @mono/ui",
          "3 of 3 workspaces passed; 0 skipped.",
        ].join("\n"),
      )
    })

    it("runs only apps/web for a change there, and skips the rest", async () => {
      expect((await runFlow(manager, ["apps/web/page.ts"])).summary).toBe(
        [
          "[PASS] @mono/web",
          "[SKIP] @mono/core: nothing it depends on changed",
          "[SKIP] @mono/ui: nothing it depends on changed",
          "1 of 1 workspaces passed; 2 skipped.",
        ].join("\n"),
      )
    })
  },
)
