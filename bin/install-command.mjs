// How `init --install` starts a package manager without a shell. On Windows npm, pnpm and Yarn are
// `.cmd` shims, which Node spawns only through cmd.exe, and cmd.exe reads `^` in a version range as
// an escape. Their JavaScript entry points run under node instead: the one the running package
// manager names in npm_execpath when it is this manager's, since npm.cmd itself prefers a globally
// upgraded npm, else the copy installed beside node.exe.
import path from "node:path"

const MANAGERS = new Set(["npm", "pnpm", "yarn"])

// The entry script each manager's npm_execpath names when that manager is the one running.
const SCRIPT_OF = { npm: /^npm-cli\.js$/, pnpm: /^pnpm\.c?js$/, yarn: /^yarn\.c?js$/ }

/**
 * The command and arguments that run a package manager on this platform, with no shell.
 * @param {string} manager - `npm`, `pnpm` or `yarn`.
 * @param {readonly string[]} args - The package manager's arguments.
 * @param {{ readonly platform: string, readonly execPath: string, readonly managerScript?: string }} host -
 * `process.platform`, `process.execPath` and the `npm_execpath` environment variable, passed in so the
 * choice is testable on any machine.
 * @returns {{ command: string, args: string[] }} What to spawn.
 * @throws {TypeError} When `manager` is not one of the three.
 */
export function installCommand(manager, args, host) {
  if (!MANAGERS.has(manager)) {
    throw new TypeError(
      `installCommand: the package manager is npm, pnpm or yarn, got ${JSON.stringify(manager)}.`,
    )
  }
  if (host.platform !== "win32") return { command: manager, args: [...args] }
  const script = host.managerScript ?? ""
  if (SCRIPT_OF[manager].test(path.win32.basename(script))) {
    return { command: host.execPath, args: [script, ...args] }
  }
  const nodeModules = path.win32.join(path.win32.dirname(host.execPath), "node_modules")
  const entry =
    manager === "npm"
      ? [path.win32.join(nodeModules, "npm", "bin", "npm-cli.js")]
      : [path.win32.join(nodeModules, "corepack", "dist", "corepack.js"), manager]
  return { command: host.execPath, args: [...entry, ...args] }
}
