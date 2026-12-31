// Reading a file by walking its directories one handle at a time, so a parent swapped for a link
// after the containment check is never followed.
import { mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import type * as FsPromises from "node:fs/promises"
import type { FileHandle } from "node:fs/promises"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { isLinkRefused, readRegularFileWithin } from "../../../src/helpers/no-follow.js"

// A hook that runs right after the open of a path ending in a given name: the moment a swap can
// land between two steps of the walk.
const race = vi.hoisted(() => ({
  after: undefined as undefined | { name: string; run: () => Promise<void> },
  closes: [] as { close: ReturnType<typeof vi.fn> }[],
}))
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>()
  return {
    ...actual,
    open: async (...args: Parameters<typeof actual.open>): Promise<FileHandle> => {
      const handle = await actual.open(...args)
      const close = vi.fn(handle.close.bind(handle))
      handle.close = close
      race.closes.push({ close })
      const hook = race.after
      if (hook !== undefined && String(args[0]).endsWith(`${path.sep}${hook.name}`)) {
        race.after = undefined
        await hook.run()
      }
      return handle
    },
  }
})

let dir: string
beforeEach(async () => {
  dir = await realpath(await mkdtemp(path.join(tmpdir(), "rc-within-")))
  race.after = undefined
  race.closes.length = 0
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe("readRegularFileWithin", () => {
  it("reads a file several directories below the root", async () => {
    await mkdir(path.join(dir, "a", "b"), { recursive: true })
    await writeFile(path.join(dir, "a", "b", "c.json"), "é{}")
    expect(await readRegularFileWithin(dir, path.join("a", "b", "c.json"))).toBe("é{}")
  })

  it("reads a file directly in the root", async () => {
    await writeFile(path.join(dir, "c.json"), "{}")
    expect(await readRegularFileWithin(dir, "c.json")).toBe("{}")
  })

  it("accepts a root that is itself reached through a link", async () => {
    await mkdir(path.join(dir, "real"))
    await writeFile(path.join(dir, "real", "c.json"), "ok")
    await symlink(path.join(dir, "real"), path.join(dir, "root-link"))
    expect(await readRegularFileWithin(path.join(dir, "root-link"), "c.json")).toBe("ok")
  })

  it.each(["../x", "a/../../x", "/etc/passwd", "", ".", "a/.."])(
    "refuses %j, which leaves the root or names no file",
    async (relative) => {
      await expect(readRegularFileWithin(dir, relative)).rejects.toMatchObject({
        code: "EOUTSIDE",
      })
    },
  )

  it("rejects a missing file with ENOENT", async () => {
    await expect(readRegularFileWithin(dir, "absent.json")).rejects.toMatchObject({
      code: "ENOENT",
    })
  })

  it("rejects a directory at the path with ENOTREG", async () => {
    await mkdir(path.join(dir, "sub"))
    await expect(readRegularFileWithin(dir, "sub")).rejects.toMatchObject({ code: "ENOTREG" })
  })

  it("rejects a regular file where a directory is expected", async () => {
    await writeFile(path.join(dir, "a"), "x")
    await expect(readRegularFileWithin(dir, "a/b.json")).rejects.toMatchObject({
      // Windows opens the whole path in one step and calls anything on the way that is no directory missing.
      code: expect.stringMatching(
        process.platform === "win32" ? /^ENOENT$/ : /^(ENOTDIR|ELOOP)$/,
      ) as string,
    })
  })

  it.skipIf(process.platform === "win32")("refuses a link at the last component", async () => {
    await writeFile(path.join(dir, "real"), "secret")
    await symlink(path.join(dir, "real"), path.join(dir, "link"))
    const refusal = await readRegularFileWithin(dir, "link").catch((error: unknown) => error)
    expect(isLinkRefused(refusal)).toBe(true)
  })

  it.skipIf(process.platform === "win32")("refuses a link at a middle directory", async () => {
    await mkdir(path.join(dir, "real"))
    await writeFile(path.join(dir, "real", "c.json"), "secret")
    await symlink(path.join(dir, "real"), path.join(dir, "link"))
    const refusal = await readRegularFileWithin(dir, "link/c.json").catch((error: unknown) => error)
    expect(isLinkRefused(refusal)).toBe(true)
  })

  it.skipIf(process.platform === "win32")(
    "never reads the outside file when a parent is swapped for a link during the walk",
    async () => {
      const outside = await mkdtemp(path.join(tmpdir(), "rc-within-outside-"))
      await writeFile(path.join(outside, "c.json"), "OUTSIDE")
      await mkdir(path.join(dir, "a"))
      await writeFile(path.join(dir, "a", "c.json"), "inside")
      race.after = {
        name: "a",
        run: async () => {
          await rename(path.join(dir, "a"), path.join(dir, "a.moved"))
          await symlink(outside, path.join(dir, "a"))
        },
      }
      const outcome = await readRegularFileWithin(dir, "a/c.json").catch((error: unknown) => error)
      await rm(outside, { recursive: true, force: true })
      expect(outcome).not.toBe("OUTSIDE")
      // Linux walks by handle and reads the original; elsewhere the swap is detected.
      expect(outcome === "inside" || isLinkRefused(outcome)).toBe(true)
    },
  )

  it.skipIf(process.platform === "win32")(
    "never reads the outside file when a parent is swapped for a link and back during the walk",
    async () => {
      const outside = await mkdtemp(path.join(tmpdir(), "rc-within-outside-"))
      await writeFile(path.join(outside, "c.json"), "OUTSIDE")
      await mkdir(path.join(dir, "a"))
      await writeFile(path.join(dir, "a", "c.json"), "inside")
      // The swap lands after the parent is opened and is undone right after the file is, so a check that
      // looks at the parent's path again afterwards finds the original folder.
      race.after = {
        name: "a",
        run: async () => {
          await rename(path.join(dir, "a"), path.join(dir, "a.moved"))
          await symlink(outside, path.join(dir, "a"))
          race.after = {
            name: "c.json",
            run: async () => {
              await rm(path.join(dir, "a"))
              await rename(path.join(dir, "a.moved"), path.join(dir, "a"))
            },
          }
        },
      }
      const outcome = await readRegularFileWithin(dir, "a/c.json").catch((error: unknown) => error)
      await rm(outside, { recursive: true, force: true })
      expect(outcome).not.toBe("OUTSIDE")
      // Linux walks by handle and reads the original; macOS refuses any link in the path at the open.
      expect(outcome === "inside" || isLinkRefused(outcome)).toBe(true)
    },
  )

  it.skipIf(process.platform === "win32")(
    "never reads the outside file when the last directory is swapped for another folder",
    async () => {
      await mkdir(path.join(dir, "a", "b"), { recursive: true })
      await writeFile(path.join(dir, "a", "b", "c.json"), "inside")
      await mkdir(path.join(dir, "swap", "b"), { recursive: true })
      await writeFile(path.join(dir, "swap", "b", "c.json"), "OTHER")
      race.after = {
        name: "b",
        run: async () => {
          await rename(path.join(dir, "a"), path.join(dir, "a.moved"))
          await rename(path.join(dir, "swap"), path.join(dir, "a"))
        },
      }
      const outcome = await readRegularFileWithin(dir, "a/b/c.json").catch(
        (error: unknown) => error,
      )
      expect(outcome).not.toBe("OTHER")
    },
  )

  it("closes every handle it opened after a read", async () => {
    await mkdir(path.join(dir, "a"))
    await writeFile(path.join(dir, "a", "c.json"), "{}")
    await readRegularFileWithin(dir, "a/c.json")
    expect(race.closes.length).toBeGreaterThanOrEqual(process.platform === "win32" ? 1 : 3)
    for (const { close } of race.closes) expect(close).toHaveBeenCalledTimes(1)
  })

  // On Windows the only open is the one that fails, so there is no handle to close.
  it.skipIf(process.platform === "win32")(
    "closes every handle it opened after a failure",
    async () => {
      await mkdir(path.join(dir, "a"))
      await readRegularFileWithin(dir, "a/absent.json").catch(() => undefined)
      expect(race.closes.length).toBeGreaterThanOrEqual(2)
      for (const { close } of race.closes) expect(close).toHaveBeenCalledTimes(1)
    },
  )
})
