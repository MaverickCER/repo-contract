import { spawnSync } from "node:child_process"
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises"
import type * as FsPromises from "node:fs/promises"
import { hostname, tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { holdExceptionRegistry } from "../../../src/helpers/index.js"

// Another command clears each lock just before this one does.
vi.mock(import("node:fs/promises"), async (importOriginal) => {
  const real: typeof FsPromises = await importOriginal()
  return {
    ...real,
    rm: async (target, options) => {
      await real.rm(target, { recursive: true, force: true })
      await real.rm(target, options)
    },
  }
})

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "repo-contract-cleared-twice-"))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

it("takes and releases a hold when another command clears the lock first", async () => {
  const registry = path.join(dir, "toy.json")
  const gone = spawnSync(process.execPath, ["-e", ""]).pid
  await writeFile(
    `${registry}.lock`,
    JSON.stringify({ pid: gone, host: hostname(), owner: "left" }),
  )
  const hold = await holdExceptionRegistry({ path: registry, waitMs: 0 })
  if (!hold.ok) throw new Error(hold.error)
  await hold.release()
  await expect(stat(`${registry}.lock`)).rejects.toMatchObject({ code: "ENOENT" })
})
