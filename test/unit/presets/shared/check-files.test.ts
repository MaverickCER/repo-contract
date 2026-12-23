import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { plantFifo } from "../../../helpers/plant-fifo.js"
import {
  inCheckDirectory,
  readCheckFile,
  statCheckFile,
} from "../../../../src/presets/shared/check-files.js"

describe("inCheckDirectory", () => {
  it("keeps the path as written when the check sets no cwd", () => {
    expect(inCheckDirectory({}, "reports/a.json")).toBe("reports/a.json")
  })

  it("joins a relative path to the check's cwd", () => {
    expect(inCheckDirectory({ cwd: "packages/app" }, "reports/a.json")).toBe(
      path.join("packages/app", "reports/a.json"),
    )
  })

  it("keeps an absolute path, wherever the check ran", () => {
    const absolute = path.resolve("reports", "a.json")
    expect(inCheckDirectory({ cwd: "packages/app" }, absolute)).toBe(absolute)
  })
})

describe("readCheckFile and statCheckFile", () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "rc-check-files-"))
    await mkdir(path.join(dir, "reports"))
    await writeFile(path.join(dir, "reports", "a.json"), '{"ok":true}')
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it("reads and stats the report under the check's cwd", async () => {
    expect(await readCheckFile({ cwd: dir }, "reports/a.json")).toBe('{"ok":true}')
    expect((await statCheckFile({ cwd: dir }, "reports/a.json")).isFile()).toBe(true)
  })

  it.skipIf(process.platform === "win32")(
    "refuses a link in place of a report, so the policy never reads the file it points at",
    async () => {
      await writeFile(path.join(dir, "outside.json"), '{"secret":true}')
      await symlink(path.join(dir, "outside.json"), path.join(dir, "reports", "linked.json"))
      await expect(readCheckFile({ cwd: dir }, "reports/linked.json")).rejects.toMatchObject({
        code: "ELOOP",
      })
    },
  )

  it.skipIf(process.platform === "win32")(
    "refuses a FIFO in place of a report without waiting for a writer",
    async () => {
      plantFifo(path.join(dir, "reports", "fifo.json"))
      await expect(readCheckFile({ cwd: dir }, "reports/fifo.json")).rejects.toMatchObject({
        code: "ENOTREG",
      })
    },
  )

  it("does not find a report the run's own directory lacks when the check sets no cwd", async () => {
    await expect(readCheckFile({}, "reports/rc-check-files-absent.json")).rejects.toMatchObject({
      code: "ENOENT",
    })
  })
})
