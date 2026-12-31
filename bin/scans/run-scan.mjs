// What the five preset scans share: `--help` and `--version`, the argument count, and one failure
// line instead of a stack. The scans themselves (changeset, codeowners, editorconfig, adr-governance,
// github-actions) are the work their presets used to do in a `node -e` script. bin/repo-contract.mjs,
// the one entry point that may reach a child process and the environment, injects both. Exit status:
// 0 when the scan printed its report, 1 when it failed, 2 for a usage error.

/** Each preset scan: how to load it and how many arguments it takes. */
export const PRESET_SCANS = Object.freeze({
  "adr-governance": {
    arity: 3,
    load: async () => {
      const m = await import("./adr-governance.mjs")
      return { usage: m.ADR_GOVERNANCE_SCAN_USAGE, scan: m.scanAdrGovernance }
    },
  },
  changeset: {
    arity: 1,
    load: async () => {
      const m = await import("./changeset.mjs")
      return { usage: m.CHANGESET_SCAN_USAGE, scan: m.scanChangeset }
    },
  },
  codeowners: {
    arity: 1,
    load: async () => {
      const m = await import("./codeowners.mjs")
      return { usage: m.CODEOWNERS_SCAN_USAGE, scan: m.scanCodeowners }
    },
  },
  editorconfig: {
    arity: 1,
    load: async () => {
      const m = await import("./editorconfig.mjs")
      return { usage: m.EDITORCONFIG_SCAN_USAGE, scan: m.scanEditorconfig }
    },
  },
  "github-actions": {
    arity: 1,
    load: async () => {
      const m = await import("./github-actions.mjs")
      return { usage: m.GITHUB_ACTIONS_SCAN_USAGE, scan: m.scanGithubActions }
    },
  },
})

/**
 * Runs one preset scan.
 * @param {object} input - Everything the scan touches, injected.
 * @param {string} input.name - The command name.
 * @param {string} input.usage - Its `--help` text.
 * @param {number} input.arity - How many arguments it takes.
 * @param {(scanInput: object) => void} input.scan - The scan.
 * @param {readonly string[]} input.argv - The arguments after the command name.
 * @param {string} input.version - This package's version.
 * @param {{ execFileSync: Function, spawnSync: Function }} input.cp - The child-process functions.
 * @param {Record<string, string | undefined>} input.processEnv - The environment.
 * @param {string} input.cwd - The directory the command runs in.
 * @param {(text: string) => void} input.stdout - Writes to standard output.
 * @param {(text: string) => void} input.stderr - Writes to standard error.
 * @returns {number} The exit status.
 */
export function runPresetScan(input) {
  const { name, argv } = input
  if (argv.includes("--help") || argv.includes("-h")) {
    input.stdout(`${input.usage}\n`)
    return 0
  }
  if (argv.includes("--version") || argv.includes("-V")) {
    input.stdout(`${input.version}\n`)
    return 0
  }
  if (argv.length !== input.arity) {
    input.stderr(
      `repo-contract ${name}: expected ${String(input.arity)} argument(s), got ${String(argv.length)}\nTry 'repo-contract ${name} --help' for more information.\n`,
    )
    return 2
  }
  try {
    input.scan({
      args: argv,
      cp: input.cp,
      processEnv: input.processEnv,
      cwd: input.cwd,
      stdout: input.stdout,
    })
    return 0
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    input.stderr(`repo-contract ${name}: failed: ${message.split("\n")[0]}\n`)
    return 1
  }
}
