import path from "node:path"
import { describe, expect, it } from "vitest"
import { installCommand } from "../../../bin/install-command.mjs"

const win = { platform: "win32", execPath: "C:\\Program Files\\nodejs\\node.exe" } as const
const nodeDir = path.win32.dirname(win.execPath)

describe("installCommand", () => {
  it("runs the package manager by name on POSIX, arguments untouched", () => {
    for (const manager of ["npm", "pnpm", "yarn"]) {
      expect(
        installCommand(manager, ["add", "-D", "vitest@^4.0.0"], {
          platform: "linux",
          execPath: "/usr/bin/node",
        }),
      ).toEqual({ command: manager, args: ["add", "-D", "vitest@^4.0.0"] })
    }
  })

  it("runs npm's own script with node on Windows, so no shell reads the ^ in a range", () => {
    expect(installCommand("npm", ["i", "-D", "vitest@^4.0.0"], win)).toEqual({
      command: win.execPath,
      args: [
        path.win32.join(nodeDir, "node_modules", "npm", "bin", "npm-cli.js"),
        "i",
        "-D",
        "vitest@^4.0.0",
      ],
    })
  })

  it("runs pnpm and Yarn through corepack's script with node on Windows", () => {
    for (const manager of ["pnpm", "yarn"]) {
      expect(installCommand(manager, ["add", "-D", "x"], win)).toEqual({
        command: win.execPath,
        args: [
          path.win32.join(nodeDir, "node_modules", "corepack", "dist", "corepack.js"),
          manager,
          "add",
          "-D",
          "x",
        ],
      })
    }
  })

  it.each(["bun", "deno"])("refuses a package manager it does not support (%s)", (manager) => {
    expect(() => installCommand(manager, [], win)).toThrow(
      new TypeError(
        `installCommand: the package manager is npm, pnpm or yarn, got ${JSON.stringify(manager)}.`,
      ),
    )
  })

  it("prefers the script the running package manager names in npm_execpath, on Windows", () => {
    const own = "C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\npm\\bin\\npm-cli.js"
    expect(installCommand("npm", ["i", "-D", "x"], { ...win, managerScript: own })).toEqual({
      command: win.execPath,
      args: [own, "i", "-D", "x"],
    })
    const pnpm = "C:\\pnpm\\bin\\pnpm.cjs"
    expect(installCommand("pnpm", ["add", "-D", "x"], { ...win, managerScript: pnpm })).toEqual({
      command: win.execPath,
      args: [pnpm, "add", "-D", "x"],
    })
  })

  it("ignores an npm_execpath that belongs to another package manager or is not a script", () => {
    const corepack = path.win32.join(nodeDir, "node_modules", "corepack", "dist", "corepack.js")
    for (const managerScript of ["C:\\npm\\bin\\npm-cli.js", "C:\\yarn\\yarn.exe", ""]) {
      expect(installCommand("yarn", ["add", "-D", "x"], { ...win, managerScript }).args[0]).toBe(
        corepack,
      )
    }
  })

  it("ignores npm_execpath off Windows", () => {
    expect(
      installCommand("npm", ["i"], {
        platform: "linux",
        execPath: "/usr/bin/node",
        managerScript: "/usr/lib/node_modules/npm/bin/npm-cli.js",
      }),
    ).toEqual({ command: "npm", args: ["i"] })
  })
})
