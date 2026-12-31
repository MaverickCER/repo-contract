import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { renameIntoPlace } from "../../../src/helpers/rename-into-place.js"

/**
 * @param platform - The platform to act as.
 * @param codes - The codes the renames fail with, in order; later ones succeed.
 * @returns The calls to pass on, and what they were asked.
 */
const systemWith = (platform: string, codes: readonly string[]) => {
  const left = [...codes]
  const renames: string[] = []
  const waits: number[] = []
  const system = {
    platform,
    rename: (from: string, to: string) => {
      renames.push(`${from} ${to}`)
      const code = left.shift()
      return code === undefined
        ? Promise.resolve()
        : Promise.reject(Object.assign(new Error(code), { code }))
    },
    sleep: (milliseconds: number) => {
      waits.push(milliseconds)
      return Promise.resolve()
    },
  }
  return { system, renames, waits }
}

describe("renameIntoPlace", () => {
  it("renames with the real calls by default", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "rc-rename-"))
    try {
      await writeFile(path.join(root, "a.tmp"), "new")
      await writeFile(path.join(root, "a"), "old")
      await renameIntoPlace(path.join(root, "a.tmp"), path.join(root, "a"))
      expect([await readdir(root), await readFile(path.join(root, "a"), "utf8")]).toEqual([
        ["a"],
        "new",
      ])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it("renames once and never waits when nothing is in the way", async () => {
    const { system, renames, waits } = systemWith("win32", [])
    await renameIntoPlace("a.tmp", "a", system)
    expect([renames, waits]).toEqual([["a.tmp a"], []])
  })

  it.each(["EACCES", "EBUSY", "EPERM"])(
    "on Windows, waits and tries again while the target is open elsewhere (%s)",
    async (code) => {
      const { system, renames, waits } = systemWith("win32", [code, code, code])
      await renameIntoPlace("a.tmp", "a", system)
      expect([renames.length, waits]).toEqual([4, [10, 20, 50]])
    },
  )

  it("on Windows, throws the rename's error once the target stayed open for every try", async () => {
    const { system, renames, waits } = systemWith("win32", Array<string>(20).fill("EPERM"))
    await expect(renameIntoPlace("a.tmp", "a", system)).rejects.toThrow("EPERM")
    expect([renames.length, waits]).toEqual([
      11,
      [10, 20, 50, 100, 200, 400, 800, 1000, 1000, 1500],
    ])
  })

  it.each([
    ["win32", "ENOSPC"],
    ["linux", "EPERM"],
    ["darwin", "EACCES"],
  ])("on %s, throws %s at once, since waiting does not change it", async (platform, code) => {
    const { system, renames, waits } = systemWith(platform, [code])
    await expect(renameIntoPlace("a.tmp", "a", system)).rejects.toThrow(code)
    expect([renames.length, waits]).toEqual([1, []])
  })
})
