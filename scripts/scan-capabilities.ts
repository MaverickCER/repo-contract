import { mkdir, readdir, readFile } from "node:fs/promises"
import path from "node:path"
import { loadExceptionRegistry, writeExceptionRegistry } from "../src/helpers/index.js"
import type { ExceptionScanCapabilities, SourceDirectoryEntry } from "../src/helpers/index.js"

/**
 * The file and registry access the scans take, backed by the real file system. This repository's
 * own scripts and tests use it; `bin/repo-contract.mjs` builds the same access for the CLI.
 * @param root - the absolute directory the scans' relative paths resolve against.
 * @returns the capabilities for `scanSecurityNetwork` and `scanSuppressions`.
 */
export function createScanCapabilities(root: string): ExceptionScanCapabilities {
  const resolve = (file: string): string => path.resolve(root, file)
  return {
    readDirectory: async (directory) => {
      try {
        const entries = await readdir(resolve(directory), { withFileTypes: true })
        return entries.map((entry): SourceDirectoryEntry => {
          if (entry.isSymbolicLink()) return { name: entry.name, kind: "other" }
          if (entry.isDirectory()) return { name: entry.name, kind: "directory" }
          return { name: entry.name, kind: entry.isFile() ? "file" : "other" }
        })
      } catch (error) {
        if ((error as { readonly code?: unknown }).code === "ENOENT") return []
        throw error
      }
    },
    readFile: (file) => readFile(resolve(file), "utf8"),
    loadRegistry: (registryPath, schema) =>
      loadExceptionRegistry({ path: resolve(registryPath), schema }),
    writeRegistry: async (registryPath, records) => {
      const target = resolve(registryPath)
      try {
        await mkdir(path.dirname(target), { recursive: true })
      } catch (error) {
        return {
          ok: false,
          error: `Could not create the exceptions directory: ${(error as Error).message}`,
        }
      }
      return writeExceptionRegistry({ path: target, records })
    },
  }
}
