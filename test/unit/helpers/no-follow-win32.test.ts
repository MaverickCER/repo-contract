// The file system as Windows presents it: no O_NOFOLLOW, O_NONBLOCK or O_DIRECTORY, so a link at
// the path opens and reads. The opened file's real path is what refuses it.
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import type * as NodeFs from "node:fs"
import type * as NodeFsPromises from "node:fs/promises"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof NodeFs>()
  const gone = new Set(["O_NOFOLLOW", "O_NONBLOCK", "O_DIRECTORY"])
  const constants = Object.fromEntries(Object.entries(fs.constants).filter(([n]) => !gone.has(n)))
  return { ...fs, constants }
})

/** Every path the code under test opens, in order. */
const opened: string[] = []
/** Real paths to report instead of the file system's answer, by the path asked about. */
const realPaths = new Map<string, string>()
vi.mock("node:fs/promises", async (importOriginal) => {
  const fs = await importOriginal<typeof NodeFsPromises>()
  const open: typeof fs.open = (file, ...rest) => {
    opened.push(String(file))
    return fs.open(file, ...rest)
  }
  const realpath = async (file: string): Promise<string> => realPaths.get(file) ?? fs.realpath(file)
  return { ...fs, open, realpath }
})

const { isLinkRefused, readRegularFile, readRegularFileWithin } =
  await import("../../../src/helpers/no-follow.js")

let dir: string
beforeEach(async () => {
  dir = await realpath(await mkdtemp(path.join(tmpdir(), "rc-win32-")))
})
afterEach(async () => {
  Object.defineProperty(process, "platform", { value: realPlatform, configurable: true })
  realPaths.clear()
  await rm(dir, { recursive: true, force: true })
})

const realPlatform = process.platform
function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, "platform", { value: platform, configurable: true })
}

describe("the real-path comparison", () => {
  it("folds case on Windows, where a file's name matches in any case", async () => {
    setPlatform("win32")
    await writeFile(path.join(dir, "a.json"), "{}")
    realPaths.set(path.join(dir, "a.json"), path.join(dir, "A.JSON"))
    expect(await readRegularFile(path.join(dir, "a.json"))).toBe("{}")
  })

  it("keeps case elsewhere, and names the path and where it led", async () => {
    setPlatform("darwin")
    await writeFile(path.join(dir, "a.json"), "{}")
    realPaths.set(path.join(dir, "a.json"), path.join(dir, "A.JSON"))
    await expect(readRegularFile(path.join(dir, "a.json"))).rejects.toMatchObject({
      code: "ELOOP",
      message: `${path.join(dir, "a.json")} is a link to ${path.join(dir, "A.JSON")}.`,
    })
  })

  // Lowercasing keeps ß and ss apart; uppercasing would join them, since "ß".toUpperCase() is "SS".
  it("on Windows, still tells ß from ss", async () => {
    setPlatform("win32")
    await writeFile(path.join(dir, "ss.json"), "{}")
    realPaths.set(path.join(dir, "ss.json"), path.join(dir, "ß.json"))
    await expect(readRegularFile(path.join(dir, "ss.json"))).rejects.toMatchObject({
      code: "ELOOP",
    })
  })
})

describe("readRegularFile without O_NOFOLLOW", () => {
  it("reads a regular file", async () => {
    await writeFile(path.join(dir, "a.json"), "{}")
    expect(await readRegularFile(path.join(dir, "a.json"))).toBe("{}")
  })

  it("reads a regular file reached through a linked parent directory", async () => {
    await mkdir(path.join(dir, "real"))
    await writeFile(path.join(dir, "real", "a.json"), "ok")
    await symlink(path.join(dir, "real"), path.join(dir, "via"))
    expect(await readRegularFile(path.join(dir, "via", "a.json"))).toBe("ok")
  })

  it("refuses a link at the path, though the open itself follows it", async () => {
    await writeFile(path.join(dir, "real"), "secret")
    await symlink(path.join(dir, "real"), path.join(dir, "link"))
    const refusal = await readRegularFile(path.join(dir, "link")).catch((error: unknown) => error)
    expect(isLinkRefused(refusal)).toBe(true)
  })

  it("still rejects a missing file with ENOENT", async () => {
    await expect(readRegularFile(path.join(dir, "absent"))).rejects.toMatchObject({
      code: "ENOENT",
    })
  })
})

describe("readRegularFileWithin without O_NOFOLLOW", () => {
  it("reads a regular file below the root", async () => {
    await mkdir(path.join(dir, "a"))
    await writeFile(path.join(dir, "a", "c.json"), "{}")
    expect(await readRegularFileWithin(dir, "a/c.json")).toBe("{}")
  })

  it("refuses a link in a middle directory", async () => {
    await mkdir(path.join(dir, "real"))
    await writeFile(path.join(dir, "real", "c.json"), "secret")
    await symlink(path.join(dir, "real"), path.join(dir, "link"))
    const refusal = await readRegularFileWithin(dir, "link/c.json").catch((error: unknown) => error)
    expect(isLinkRefused(refusal)).toBe(true)
  })

  it("refuses a link at the last component", async () => {
    await writeFile(path.join(dir, "real"), "secret")
    await symlink(path.join(dir, "real"), path.join(dir, "link"))
    const refusal = await readRegularFileWithin(dir, "link").catch((error: unknown) => error)
    expect(isLinkRefused(refusal)).toBe(true)
  })

  // Without O_NOFOLLOW a walk by handle refuses no more than the real-path check does, so it
  // opens the file alone and holds no directory open.
  it("opens only the file, never a directory on the way", async () => {
    await mkdir(path.join(dir, "a"))
    await writeFile(path.join(dir, "a", "c.json"), "{}")
    opened.length = 0
    await readRegularFileWithin(dir, "a/c.json")
    expect(opened).toEqual([path.join(dir, "a", "c.json")])
  })

  it("refuses a path that leaves the root", async () => {
    await expect(readRegularFileWithin(dir, "../x")).rejects.toMatchObject({ code: "EOUTSIDE" })
  })
})
