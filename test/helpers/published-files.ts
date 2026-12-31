import { execFileSync } from "node:child_process"

interface PackResult {
  files: { path: string }[]
}

/**
 * @param root - the package folder.
 * @returns the paths `npm pack --dry-run` would publish, relative to the package.
 */
export function listPublishedFiles(root: string): string[] {
  const output = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
    cwd: root,
    encoding: "utf8",
    shell: process.platform === "win32",
    // stderr stays visible so a failing `npm pack` explains itself.
    stdio: ["ignore", "pipe", "inherit"],
    // npm colours its JSON when the runner forces colour on, which is not parseable.
    env: {
      ...process.env,
      NO_COLOR: "1",
      FORCE_COLOR: "0",
      npm_config_color: "false",
      npm_config_ignore_scripts: "true",
    },
  })
  // Whatever else printed first (a lifecycle script, a notice), the report is the last JSON array.
  const start = output.lastIndexOf("\n[\n")
  const [result] = JSON.parse(start === -1 ? output : output.slice(start + 1)) as PackResult[]
  return (result?.files ?? []).map((file) => file.path)
}
