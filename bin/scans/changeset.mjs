// `repo-contract changeset`: the scan behind the changeset preset. The preset runs this command
// rather than a `node -e` script, so the library holds no code that reaches a child process or the
// environment. bin/repo-contract.mjs, the only entry that may, injects `cp` (`execFileSync` and
// `spawnSync`) and the environment. It prints one JSON report on stdout; the preset's policy judges it.

export const CHANGESET_SCAN_USAGE = `Usage: repo-contract changeset <options-json>

Report whether the files under the options' paths changed against the base ref without a new
.changeset/*.md, for the changeset check. The check runs this command with its options; you do not
need to run it yourself.

Options:
  -h, --help     Show this help
  -V, --version  Print the version`

/**
 * Runs the scan.
 * @param {{ args: readonly string[], cp: { execFileSync: Function, spawnSync: Function }, processEnv: Record<string, string | undefined>, stdout: (text: string) => void }} input
 *   - The arguments after the command name, the child-process functions and the environment, injected.
 */
export function scanChangeset({ args, cp, processEnv, stdout }) {
  const { execFileSync } = cp
  const options = JSON.parse(args[0])
  function done(findings, summary) {
    stdout(JSON.stringify({ findings, summary }))
  }
  function git(args) {
    return execFileSync("git", args, {
      encoding: "utf8",
      maxBuffer: 1 << 28,
      stdio: ["ignore", "pipe", "pipe"],
    })
      .split("\n")
      .filter(Boolean)
  }
  function main() {
    if (options.skipEnv !== undefined && processEnv[options.skipEnv] === "1") {
      return done([], "Skipped: " + options.skipEnv + " is 1.")
    }
    const range = options.base + "...HEAD"
    let changed
    let added
    try {
      changed = git(["diff", "--name-only", range])
      added = git(["diff", "--name-only", "--diff-filter=A", range, "--", ".changeset"])
    } catch (error) {
      return done(
        [
          "git diff against " +
            options.base +
            " failed: " +
            String(error.message).split("\n")[0] +
            ". Fetch the base ref first, for example git fetch origin.",
        ],
        "",
      )
    }
    const scope = options.paths.join(", ")
    const touched = changed.filter((file) =>
      options.paths.some((p) => file === p || file.startsWith(p.endsWith("/") ? p : p + "/")),
    )
    const created = added.filter(
      (file) => /^\.changeset\/[^/]+\.md$/.test(file) && file !== ".changeset/README.md",
    )
    if (touched.length === 0)
      return done([], "No file under " + scope + " changed against " + options.base + ".")
    if (created.length > 0)
      return done(
        [],
        touched.length +
          " file(s) under " +
          scope +
          " changed and " +
          created.join(", ") +
          " is new.",
      )
    const shown = touched.slice(0, 3).join(", ") + (touched.length > 3 ? ", ..." : "")
    return done(
      [
        touched.length +
          " file(s) under " +
          scope +
          " changed against " +
          options.base +
          " (" +
          shown +
          "), but no new .changeset/*.md was added.",
      ],
      "",
    )
  }
  main()
}
