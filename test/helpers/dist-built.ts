import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..")

/**
 * Requires `dist/` to hold every file a suite imports or spawns. Call it in the describe body,
 * so a missing build fails the file at collection, or in beforeEach or the test. Never call it
 * in beforeAll: vitest reports the tests of a throwing beforeAll as skipped. A missing build
 * always fails, locally and in CI, so a suite never passes with nothing run.
 * @param files - paths under `dist/`.
 * @param root - the package root; a test passes a scratch directory.
 * @throws {Error} naming the missing files and `npm run build`.
 */
export function requireBuilt(files: readonly string[], root: string = packageRoot): void {
  const missing = files.filter((file) => !existsSync(path.join(root, "dist", file)))
  if (missing.length > 0) {
    throw new Error(`dist/ lacks ${missing.join(", ")}. Run npm run build before the tests.`)
  }
}
