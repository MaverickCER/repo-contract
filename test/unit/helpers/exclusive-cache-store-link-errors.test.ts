import type * as FsPromises from "node:fs/promises"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

/** The error the next `link` call rejects with, or undefined to link for real. */
let nextLinkError: NodeJS.ErrnoException | undefined
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>()
  const link: typeof actual.link = async (existing, created) => {
    const error = nextLinkError
    nextLinkError = undefined
    if (error !== undefined) throw error
    await actual.link(existing, created)
  }
  return { ...actual, link, default: { ...actual, link } }
})

const { createFileExclusiveStore } = await import("../../../src/helpers/exclusive-cache-store.js")

const roots: string[] = []
afterEach(async () => {
  nextLinkError = undefined
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe("createFileExclusiveStore's writeIfAbsent, when linking fails", () => {
  it("passes on a failure other than an existing file, even with a file already at the path", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "rc-exclusive-link-"))
    roots.push(root)
    const store = createFileExclusiveStore(root)
    await store.write("x.json", "1")
    nextLinkError = Object.assign(new Error("no space left on device"), { code: "ENOSPC" })

    const error = await store.writeIfAbsent("x.json", "2").then(
      () => undefined,
      (caught: unknown) => caught,
    )

    expect(error).toBeInstanceOf(Error)
    expect(error).toHaveProperty("code", "ENOSPC")
    expect(await store.read("x.json")).toBe("1")
  })

  it("answers already written for an existing file, the control for the case above", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "rc-exclusive-link-"))
    roots.push(root)
    const store = createFileExclusiveStore(root)
    await store.write("x.json", "1")
    nextLinkError = Object.assign(new Error("file exists"), { code: "EEXIST" })

    expect(await store.writeIfAbsent("x.json", "2")).toBe(false)
  })
})
