import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { writeFileAtomically } from "../../../src/helpers/write-file-atomically.js"

let root: string
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "rc-atomic-"))
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe("writeFileAtomically", () => {
  it("creates the file", async () => {
    const target = path.join(root, "report.json")
    await writeFileAtomically(target, "one")
    expect(await readFile(target, "utf8")).toBe("one")
  })

  it("replaces an existing file and leaves no temporary file", async () => {
    const target = path.join(root, "report.json")
    await writeFile(target, "old")
    await writeFileAtomically(target, "new")
    expect(await readFile(target, "utf8")).toBe("new")
    expect(await readdir(root)).toEqual(["report.json"])
  })

  it("leaves one whole report when two writers race on it", async () => {
    const target = path.join(root, "report.json")
    const a = "a".repeat(500_000)
    const b = "b".repeat(500_000)
    await Promise.all([
      ...Array.from({ length: 8 }, () => writeFileAtomically(target, a)),
      ...Array.from({ length: 8 }, () => writeFileAtomically(target, b)),
    ])
    const text = await readFile(target, "utf8")
    expect([a, b]).toContain(text)
    expect(await readdir(root)).toEqual(["report.json"])
  })

  it("shows a reader a whole report while writers replace it", async () => {
    const target = path.join(root, "report.json")
    const a = "a".repeat(500_000)
    const b = "b".repeat(500_000)
    await writeFileAtomically(target, a)
    const seen: string[] = []
    await Promise.all([
      ...Array.from({ length: 6 }, (_, index) => writeFileAtomically(target, index % 2 ? a : b)),
      ...Array.from({ length: 6 }, async () => {
        seen.push(await readFile(target, "utf8"))
      }),
    ])
    expect(seen.every((text) => text === a || text === b)).toBe(true)
  })

  it("removes its temporary file and rethrows when the target cannot be replaced", async () => {
    const target = path.join(root, "folder")
    await writeFile(path.join(root, "x"), "")
    await import("node:fs/promises").then(({ mkdir }) =>
      mkdir(path.join(target, "inner"), { recursive: true }),
    )
    await expect(writeFileAtomically(target, "text")).rejects.toThrow()
    expect(await readdir(root)).toEqual(["folder", "x"])
  })

  // The temporary file was never created, so removing it must not fail and hide the real error.
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "rethrows the creation error itself when the directory refuses new files",
    async () => {
      const locked = path.join(root, "locked")
      await mkdir(locked)
      await chmod(locked, 0o555)
      try {
        await expect(writeFileAtomically(path.join(locked, "r.json"), "x")).rejects.toMatchObject({
          code: "EACCES",
        })
      } finally {
        await chmod(locked, 0o755)
      }
    },
  )

  it("rejects when the directory does not exist", async () => {
    await expect(writeFileAtomically(path.join(root, "missing", "r.json"), "x")).rejects.toThrow(
      /ENOENT/,
    )
  })
})
