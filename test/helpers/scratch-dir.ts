import { realpathSync } from "node:fs"
import os from "node:os"
import path from "node:path"

const REPO_ROOT = path.resolve(import.meta.dirname, "../..")

/** True when `child` is strictly inside `parent`; both are real paths. */
function getIsInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child)
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative)
}

/**
 * Returns the real path of `dir`, or throws unless it is a folder strictly inside the OS temp folder that neither is,
 * holds nor sits in the repository. A fixture that writes git state or deletes files calls it before its first write,
 * so a wrong or empty path never reaches the real tree.
 */
export function assertScratchDir(dir: string): string {
  const refuse = (why: string): Error =>
    new Error(`${JSON.stringify(dir)} is not a scratch folder: ${why}`)
  if (dir === "") throw refuse("the path is empty, so it would resolve to the working folder")
  const real = realpathSync(dir)
  const repo = realpathSync(REPO_ROOT)
  if (!getIsInside(realpathSync(os.tmpdir()), real))
    throw refuse("it is not inside the temp folder")
  if (real === repo || getIsInside(real, repo) || getIsInside(repo, real))
    throw refuse("it overlaps the repository")
  return real
}
