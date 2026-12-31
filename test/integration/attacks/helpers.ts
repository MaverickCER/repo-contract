import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll } from "vitest"

/**
 * A fresh folder for one attack file, removed after its tests.
 * @param name - A label for the folder name.
 * @returns The folder's absolute path.
 */
export function attackFolder(name: string): string {
  const folder = mkdtempSync(path.join(tmpdir(), `rc-attack-${name}-`))
  afterAll(() => {
    rmSync(folder, { recursive: true, force: true })
  })
  return folder
}

/** A value the default redaction hides: its variable's name contains `TOKEN`, and it is longer than eight. */
export const SECRET = "attack-secret-7f3a9c41d2"
