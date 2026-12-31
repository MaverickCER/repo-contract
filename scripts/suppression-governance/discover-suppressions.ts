import { readFile } from "node:fs/promises"
import path from "node:path"
import * as ts from "typescript"
import { discoverSuppressionsInFile as discoverInFile } from "../../src/helpers/suppression-scan.js"
import type { DiscoveredSuppression } from "../../src/helpers/suppression-scan.js"

export type { DiscoveredSuppression } from "../../src/helpers/suppression-scan.js"

/**
 * Finds every suppression directive in one file, with this repository's TypeScript.
 * @param relativePath - the file's repository-relative POSIX path.
 * @param text - the file's source text.
 * @returns every directive found, in source order.
 */
export function discoverSuppressionsInFile(
  relativePath: string,
  text: string,
): DiscoveredSuppression[] {
  return discoverInFile(ts, relativePath, text)
}

/**
 * Finds every suppression directive across `files`, in file order and then source order.
 * @param root - the absolute directory the files are relative to.
 * @param files - repository-relative POSIX file paths.
 * @returns every directive found.
 */
export async function discoverSuppressions(
  root: string,
  files: readonly string[],
): Promise<DiscoveredSuppression[]> {
  const perFile = await Promise.all(
    files.map(async (relativePath) =>
      discoverSuppressionsInFile(
        relativePath,
        await readFile(path.join(root, relativePath), "utf8"),
      ),
    ),
  )
  return perFile.flat()
}
