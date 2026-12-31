import { listSourceFiles as listFiles } from "../../src/helpers/source-files.js"
import { createScanCapabilities } from "../scan-capabilities.js"

export {
  EXCLUDED_DIRECTORY_LEAF_NAMES,
  EXCLUDED_DIRECTORY_NAMES,
  INCLUDED_EXTENSIONS,
  toPosixPath,
} from "../../src/helpers/source-files.js"

/**
 * Every source file under `root` the scans govern, as repository-relative POSIX paths, sorted.
 * @param root - the absolute directory to walk.
 * @returns the paths.
 */
export function listSourceFiles(root: string): Promise<string[]> {
  return listFiles(createScanCapabilities(root).readDirectory)
}
