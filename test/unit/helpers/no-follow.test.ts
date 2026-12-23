import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  createExclusiveFile,
  isLinkRefused,
  readRegularFile,
} from "../../../src/helpers/no-follow.js"

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "rc-no-follow-"))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe("readRegularFile", () => {
  it("reads a regular file as UTF-8", async () => {
    await writeFile(path.join(dir, "a.json"), "é{}")
    expect(await readRegularFile(path.join(dir, "a.json"))).toBe("é{}")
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
      execFileSync("mkfifo", [fifo])
      await expect(readRegularFile(fifo)).rejects.toMatchObject({ code: "ENOTREG" })
    },
  )
})

describe("createExclusiveFile", () => {
  it("creates a new file with the content", async () => {
    await createExclusiveFile(path.join(dir, "new.tmp"), "data")
    expect(await readFile(path.join(dir, "new.tmp"), "utf8")).toBe("data")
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
