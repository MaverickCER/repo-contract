import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import type * as FsPromises from "node:fs/promises"
import type { FileHandle } from "node:fs/promises"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { plantFifo } from "../../helpers/plant-fifo.js"
import {
  createExclusiveFile,
  isLinkRefused,
  readRegularFile,
} from "../../../src/helpers/no-follow.js"

// Every handle `open` returns, with `close` watched, so a test can prove each one is closed.
const opened = vi.hoisted(() => ({ closes: [] as { close: ReturnType<typeof vi.fn> }[] }))
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>()
  return {
    ...actual,
    open: async (...args: Parameters<typeof actual.open>): Promise<FileHandle> => {
      const handle = await actual.open(...args)
      const original = handle.close.bind(handle)
      const close = vi.fn(original)
      handle.close = close
      opened.closes.push({ close })
      return handle
    },
  }
})

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "rc-no-follow-"))
  opened.closes.length = 0
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe("readRegularFile", () => {
  it("reads a regular file as UTF-8", async () => {
    await writeFile(path.join(dir, "a.json"), "é{}")
    expect(await readRegularFile(path.join(dir, "a.json"))).toBe("é{}")
  })

  it("closes the handle after reading a file", async () => {
    await writeFile(path.join(dir, "a.json"), "{}")
    await readRegularFile(path.join(dir, "a.json"))
    expect(opened.closes).toHaveLength(1)
    expect(opened.closes[0]?.close).toHaveBeenCalledTimes(1)
  })

  it("closes the handle when the path is not a regular file", async () => {
    await mkdir(path.join(dir, "sub"))
    await readRegularFile(path.join(dir, "sub")).catch(() => undefined)
    expect(opened.closes).toHaveLength(1)
    expect(opened.closes[0]?.close).toHaveBeenCalledTimes(1)
  })

  it("rejects a missing file with ENOENT", async () => {
    await expect(readRegularFile(path.join(dir, "absent"))).rejects.toMatchObject({
      code: "ENOENT",
    })
  })

  it("rejects a directory with ENOTREG", async () => {
    await mkdir(path.join(dir, "sub"))
    await expect(readRegularFile(path.join(dir, "sub"))).rejects.toMatchObject({
      code: "ENOTREG",
    })
  })

  it.skipIf(process.platform === "win32")("refuses a link with ELOOP", async () => {
    await writeFile(path.join(dir, "real"), "secret")
    await symlink(path.join(dir, "real"), path.join(dir, "link"))
    const refusal = await readRegularFile(path.join(dir, "link")).catch((error: unknown) => error)
    expect(isLinkRefused(refusal)).toBe(true)
  })

  it.skipIf(process.platform === "win32")(
    "refuses a FIFO without waiting for a writer",
    async () => {
      const fifo = path.join(dir, "fifo")
      plantFifo(fifo)
      await expect(readRegularFile(fifo)).rejects.toMatchObject({ code: "ENOTREG" })
    },
  )
})

describe("createExclusiveFile", () => {
  it("creates a new file with the content", async () => {
    await createExclusiveFile(path.join(dir, "new.tmp"), "data")
    expect(await readFile(path.join(dir, "new.tmp"), "utf8")).toBe("data")
  })

  it("closes the handle after writing", async () => {
    await createExclusiveFile(path.join(dir, "new.tmp"), "data")
    expect(opened.closes).toHaveLength(1)
    expect(opened.closes[0]?.close).toHaveBeenCalledTimes(1)
  })

  it("refuses a path that already holds a file, and leaves it as it was", async () => {
    await writeFile(path.join(dir, "taken.tmp"), "before")
    await expect(createExclusiveFile(path.join(dir, "taken.tmp"), "after")).rejects.toMatchObject({
      code: "EEXIST",
    })
    expect(await readFile(path.join(dir, "taken.tmp"), "utf8")).toBe("before")
  })

  it.skipIf(process.platform === "win32")(
    "refuses a link planted at the path and writes nothing through it",
    async () => {
      await writeFile(path.join(dir, "outside"), "untouched")
      await symlink(path.join(dir, "outside"), path.join(dir, "planted.tmp"))
      await expect(
        createExclusiveFile(path.join(dir, "planted.tmp"), "after"),
      ).rejects.toMatchObject({ code: "EEXIST" })
      expect(await readFile(path.join(dir, "outside"), "utf8")).toBe("untouched")
    },
  )
})

describe("isLinkRefused", () => {
  it.each([
    [{ code: "ELOOP" }, true],
    [{ code: "ENOENT" }, false],
    [null, false],
    ["ELOOP", false],
  ])("reads %j as %s", (value, expected) => {
    expect(isLinkRefused(value)).toBe(expected)
  })
})
