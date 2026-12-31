// The walk below a root takes a different route on Linux (by handle, through /proc/self/fd) than on
// macOS and other Unix (by path, then a second look at every directory). Each route runs here on any
// Unix host: process.platform is set for the test, and a path through /proc/self/fd is opened as the
// directory that descriptor holds. Windows has no O_NOFOLLOW, so it takes neither route.
import { constants } from "node:fs"
import { mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import type * as FsPromises from "node:fs/promises"
import type { FileHandle } from "node:fs/promises"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const fs = vi.hoisted(() => ({
  opened: [] as { file: string; flags: number; fd: number }[],
  looked: [] as string[],
  resolved: [] as string[],
  locations: new Map<number, string>(),
  failOpen: new Map<string, string>(),
  otherDevice: undefined as string | undefined,
  after: undefined as undefined | { file: string; run: () => Promise<void> },
}))
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>()
  const PROC = /^\/proc\/self\/fd\/(\d+)\/(.+)$/
  return {
    ...actual,
    open: async (file: string, flags: number): Promise<FileHandle> => {
      const code = fs.failOpen.get(file)
      if (code !== undefined) throw Object.assign(new Error(`${code}: ${file}`), { code })
      const proc = PROC.exec(file)
      const real =
        proc === null ? file : path.join(String(fs.locations.get(Number(proc[1]))), String(proc[2]))
      const handle = await actual.open(real, flags)
      fs.opened.push({ file, flags, fd: handle.fd })
      fs.locations.set(handle.fd, real)
      if (fs.after?.file === real) {
        const { run } = fs.after
        fs.after = undefined
        await run()
      }
      return handle
    },
    lstat: async (file: string) => {
      fs.looked.push(file)
      const stats = await actual.lstat(file)
      if (file === fs.otherDevice) stats.dev += 1
      return stats
    },
    realpath: async (file: string) => {
      fs.resolved.push(file)
      return actual.realpath(file)
    },
  }
})

const { readRegularFile, readRegularFileWithin } = await import("../../../src/helpers/no-follow.js")

const realPlatform = process.platform
function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, "platform", { value: platform, configurable: true })
}

let dir: string
beforeEach(async () => {
  dir = await realpath(await mkdtemp(path.join(tmpdir(), "rc-platforms-")))
  await mkdir(path.join(dir, "a"))
  await writeFile(path.join(dir, "a", "c.json"), "inside")
  fs.opened.length = 0
  fs.looked.length = 0
  fs.resolved.length = 0
  fs.locations.clear()
  fs.failOpen.clear()
  fs.otherDevice = undefined
  fs.after = undefined
})
afterEach(async () => {
  setPlatform(realPlatform)
  await rm(dir, { recursive: true, force: true })
})

describe.skipIf(realPlatform === "win32")("readRegularFileWithin on each Unix route", () => {
  it("on Linux, reaches each child through its parent's descriptor and looks at no path again", async () => {
    setPlatform("linux")
    expect(await readRegularFileWithin(dir, "a/c.json")).toBe("inside")
    const [root, a] = fs.opened
    expect(fs.opened.map(({ file }) => file)).toEqual([
      dir,
      `/proc/self/fd/${String(root?.fd)}/a`,
      `/proc/self/fd/${String(a?.fd)}/c.json`,
    ])
    expect(fs.looked).toEqual([])
  })

  it("elsewhere, opens each child by path and looks again at the root and each directory, not the file", async () => {
    setPlatform("darwin")
    expect(await readRegularFileWithin(dir, "a/c.json")).toBe("inside")
    expect(fs.opened.map(({ file }) => file)).toEqual([
      dir,
      path.join(dir, "a"),
      path.join(dir, "a", "c.json"),
    ])
    expect(fs.looked).toEqual([dir, path.join(dir, "a")])
  })

  it("opens every directory as a directory, and the file without that flag and without blocking", async () => {
    setPlatform("darwin")
    await readRegularFileWithin(dir, "a/c.json")
    const directory = constants.O_DIRECTORY
    expect(fs.opened.map(({ flags }) => (flags & directory) === directory)).toEqual([
      true,
      true,
      false,
    ])
    expect((fs.opened[2]?.flags ?? 0) & constants.O_NONBLOCK).toBe(constants.O_NONBLOCK)
  })

  // macOS's O_NOFOLLOW_ANY (sys/fcntl.h); the kernel refuses it together with O_NOFOLLOW (EINVAL).
  const NO_FOLLOW_ANY = 0x2000_0000

  it("on macOS, opens every step with O_NOFOLLOW_ANY in place of O_NOFOLLOW", async () => {
    setPlatform("darwin")
    await readRegularFileWithin(dir, "a/c.json")
    expect(fs.opened.map(({ flags }) => (flags & NO_FOLLOW_ANY) === NO_FOLLOW_ANY)).toEqual([
      true,
      true,
      true,
    ])
    expect(fs.opened.map(({ flags }) => flags & constants.O_NOFOLLOW)).toEqual([0, 0, 0])
  })

  it("on other Unix systems, opens every step with O_NOFOLLOW and never the macOS flag", async () => {
    setPlatform("freebsd")
    await readRegularFileWithin(dir, "a/c.json")
    expect(fs.opened.map(({ flags }) => flags & constants.O_NOFOLLOW)).toEqual([
      constants.O_NOFOLLOW,
      constants.O_NOFOLLOW,
      constants.O_NOFOLLOW,
    ])
    expect(fs.opened.map(({ flags }) => flags & NO_FOLLOW_ANY)).toEqual([0, 0, 0])
  })

  it("treats runs of separators and dot segments as one step", async () => {
    setPlatform("darwin")
    expect(await readRegularFileWithin(dir, "./a//.\\c.json")).toBe("inside")
    expect(fs.opened).toHaveLength(3)
  })

  it("elsewhere, refuses a directory swapped for another folder after it was opened", async () => {
    setPlatform("darwin")
    await mkdir(path.join(dir, "swap"))
    await writeFile(path.join(dir, "swap", "c.json"), "OTHER")
    fs.after = {
      file: path.join(dir, "a", "c.json"),
      run: async () => {
        await rename(path.join(dir, "a"), path.join(dir, "a.moved"))
        await rename(path.join(dir, "swap"), path.join(dir, "a"))
      },
    }
    await expect(readRegularFileWithin(dir, "a/c.json")).rejects.toMatchObject({
      code: "ELOOP",
      message: `${path.join(dir, "a")} changed while it was read.`,
    })
  })

  it("elsewhere, refuses a directory whose path now leads to the same inode on another device", async () => {
    setPlatform("darwin")
    fs.otherDevice = path.join(dir, "a")
    await expect(readRegularFileWithin(dir, "a/c.json")).rejects.toMatchObject({
      code: "ELOOP",
      message: `${path.join(dir, "a")} changed while it was read.`,
    })
  })

  it("names a link refused as ENOTDIR as a link", async () => {
    setPlatform("darwin")
    await symlink(path.join(dir, "a"), path.join(dir, "via"))
    fs.failOpen.set(path.join(dir, "via"), "ENOTDIR")
    const refusal = await readRegularFileWithin(dir, "via/c.json").catch((error: unknown) => error)
    expect(refusal).toMatchObject({ code: "ELOOP", message: `${path.join(dir, "via")} is a link.` })
  })

  it("passes an ENOTDIR on a path that is not a link through unchanged", async () => {
    setPlatform("darwin")
    fs.failOpen.set(path.join(dir, "a"), "ENOTDIR")
    await expect(readRegularFileWithin(dir, "a/c.json")).rejects.toMatchObject({
      code: "ENOTDIR",
      message: `ENOTDIR: ${path.join(dir, "a")}`,
    })
  })

  it("names the directory found where a file was expected", async () => {
    setPlatform("darwin")
    await expect(readRegularFileWithin(dir, "a")).rejects.toMatchObject({
      code: "ENOTREG",
      message: `${path.join(dir, "a")} is not a regular file.`,
    })
  })

  it("names the path and the root when the path leaves the root", async () => {
    await expect(readRegularFileWithin(dir, "a/../..")).rejects.toMatchObject({
      code: "EOUTSIDE",
      message: `a/../.. is not a file below ${dir}.`,
    })
  })
})

describe.skipIf(realPlatform === "win32")("readRegularFile where the open refuses a link", () => {
  it("resolves no path: the open already refused a link", async () => {
    expect(await readRegularFile(path.join(dir, "a", "c.json"))).toBe("inside")
    expect(fs.resolved).toEqual([])
  })
})

describe.skipIf(realPlatform === "win32")("readRegularFile messages", () => {
  it("names the path that is not a regular file", async () => {
    await expect(readRegularFile(path.join(dir, "a"))).rejects.toMatchObject({
      code: "ENOTREG",
      message: `${path.join(dir, "a")} is not a regular file.`,
    })
  })
})
