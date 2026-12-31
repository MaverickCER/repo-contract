// Which examples workspaces no example command runs. scripts/run-examples.mjs refuses to start while any is left:
// a workspace nobody runs can break without CI noticing.
import { readFileSync } from "node:fs"
import path from "node:path"

/**
 * Lists the workspaces of `examples/package.json` that no example command reaches. A workspace is reached when an
 * example command runs in it, or when a reached workspace depends on it through a `file:` link.
 * @param {string} examplesRoot - the folder holding the examples' package.json.
 * @param {readonly string[]} runWorkspaces - the workspaces example commands run in.
 * @returns {string[]} the unreached workspaces, in the order package.json lists them.
 */
export function listUnrunWorkspaces(examplesRoot, runWorkspaces) {
  const readManifest = (folder) =>
    JSON.parse(readFileSync(path.join(folder, "package.json"), "utf8"))
  const workspaces = readManifest(examplesRoot).workspaces ?? []
  const reached = new Set(runWorkspaces)
  const pending = [...reached]
  while (pending.length > 0) {
    const workspace = pending.pop()
    const manifest = readManifest(path.join(examplesRoot, workspace))
    for (const dependencies of [manifest.dependencies, manifest.devDependencies]) {
      for (const spec of Object.values(dependencies ?? {})) {
        if (typeof spec !== "string" || !spec.startsWith("file:")) continue
        const target = path
          .relative(examplesRoot, path.resolve(examplesRoot, workspace, spec.slice("file:".length)))
          .split(path.sep)
          .join("/")
        if (workspaces.includes(target) && !reached.has(target)) {
          reached.add(target)
          pending.push(target)
        }
      }
    }
  }
  return workspaces.filter((workspace) => !reached.has(workspace))
}
