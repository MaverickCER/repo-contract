// "Missing" is only ENOENT, or ENOTDIR when a folder on the way is a file. Anything else, a file that is there but
// cannot be read, is thrown with REPO_CONTRACT_FS_UNREADABLE. The library's helpers and the CLI's copy in
// bin/fs-present.mjs must agree, so each case runs against both.
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import * as bin from "../../../bin/fs-present.mjs"
import { FileUnreadableError } from "../../../src/errors.js"
import * as library from "../../../src/helpers/read-if-present.js"
import { createHiddenMembers, runWithPollutedPrototype } from "../../helpers/polluted-prototype.js"

const DOCS = "https://maverickcer.github.io/repo-contract/errors/REPO_CONTRACT.FS_UNREADABLE/"

const IMPLEMENTATIONS = [
  {
    name: "repo-contract/helpers",
    getIsAbsent: library.getIsAbsent,
    getHasPath: library.getHasPath,
    readTextIfPresent: library.readTextIfPresent,
  },
  {
    name: "bin/fs-present.mjs",
    getIsAbsent: bin.isAbsent,
    getHasPath: bin.getHasPath,
    readTextIfPresent: bin.readTextIfPresent,
  },
]

const made: string[] = []
afterEach(() => {
  // Newest first: a locked folder inside another is opened before its parent is removed.
  for (const dir of made.splice(0).reverse()) {
    chmodSync(dir, 0o700)
    rmSync(dir, { recursive: true, force: true })
  }
})

/** @returns a fresh folder under the OS temp folder, removed after the test. */
function scratch(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "rc-read-if-present-"))
  made.push(dir)
  return dir
}

/**
 * @param error - what a call threw.
 * @param file - the path it was given.
 * @param errno - the system code it must carry.
 */
function expectUnreadable(error: unknown, file: string, errno: string): void {
  expect(error).toMatchObject({
    code: "REPO_CONTRACT_FS_UNREADABLE",
    docs: DOCS,
    path: file,
    errno,
    developerMessage: `Could not read ${file}: ${errno}.`,
  })
  // The message is safe to show a user: it names neither the path nor the system's code.
  const message = error instanceof Error ? error.message : ""
  expect(message).toBe(
    "A file this run needs is there but could not be read. Check its permissions.",
  )
  expect(message).not.toContain(errno)
}

/**
 * @param run - the call under test.
 * @returns what it threw or rejected with, or a marker when it did neither.
 */
async function caught(run: () => unknown): Promise<unknown> {
  try {
    await run()
  } catch (error) {
    return error
  }
  return "did not throw"
}

describe.each(IMPLEMENTATIONS)("$name", (impl) => {
  it("reads a file that is there, and answers undefined or false for one that is not", async () => {
    const dir = scratch()
    const file = path.join(dir, "a.txt")
    writeFileSync(file, "text")
    writeFileSync(path.join(dir, "plain"), "")
    expect(await impl.readTextIfPresent(file)).toBe("text")
    expect(impl.getHasPath(file)).toBe(true)
    expect(await impl.readTextIfPresent(path.join(dir, "missing.txt"))).toBeUndefined()
    expect(impl.getHasPath(path.join(dir, "missing.txt"))).toBe(false)
    // A folder on the way that is a file: ENOTDIR, which only means "not there".
    expect(await impl.readTextIfPresent(path.join(dir, "plain", "below.txt"))).toBeUndefined()
    expect(impl.getHasPath(path.join(dir, "plain", "below.txt"))).toBe(false)
  })

  it("throws, never answering undefined, for a path that is there but cannot be read as a file", async () => {
    const dir = scratch()
    expectUnreadable(await caught(() => impl.readTextIfPresent(dir)), dir, "EISDIR")
  })

  it("counts only an own ENOENT or ENOTDIR as absent", () => {
    const own = (code: unknown) => Object.assign(new Error("x"), { code })
    expect(impl.getIsAbsent(own("ENOENT"))).toBe(true)
    expect(impl.getIsAbsent(own("ENOTDIR"))).toBe(true)
    for (const code of ["EACCES", "EPERM", "EIO", "ELOOP", "EISDIR", 2, undefined]) {
      expect(impl.getIsAbsent(own(code)), String(code)).toBe(false)
    }
    for (const value of [null, undefined, "ENOENT", 2]) {
      expect(impl.getIsAbsent(value), String(value)).toBe(false)
    }
    expect(impl.getIsAbsent(Object.create({ code: "ENOENT" }))).toBe(false)
  })

  it("does not take a polluted Object.prototype.code as absent", async () => {
    const outcome = runWithPollutedPrototype(createHiddenMembers("code", "ENOENT"), () =>
      impl.getIsAbsent(new Error("EACCES without an own code")),
    )
    expect(outcome).toEqual({ ok: true, value: false })
  })
})

describe("FileUnreadableError", () => {
  it("is a RepoContractError the library throws, with its own code and docs", async () => {
    const dir = scratch()
    const error = await caught(() => library.readTextIfPresent(dir))
    expect(error).toBeInstanceOf(FileUnreadableError)
    expect(error).toHaveProperty("name", "FileUnreadableError")
    if (!(error instanceof FileUnreadableError)) return
    expect(Object.hasOwn(error, "code")).toBe(true)
    expect(Object.hasOwn(error, "docs")).toBe(true)
    expect(error.cause).toMatchObject({ code: "EISDIR" })
  })

  it("names an error without a code UNKNOWN", () => {
    expect(library.toFileUnreadableError("f", new Error("x"))).toMatchObject({ errno: "UNKNOWN" })
    expect(bin.unreadableError("f", new Error("x"))).toMatchObject({ errno: "UNKNOWN" })
  })
})

// chmod has no effect on Windows, and root reads through it.
describe.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
  "a file the permissions refuse",
  () => {
    it.each(IMPLEMENTATIONS)(
      "$name throws EACCES for it, never undefined or false",
      async (impl) => {
        const dir = scratch()
        const file = path.join(dir, "locked.txt")
        writeFileSync(file, "secret")
        chmodSync(file, 0o000)
        expectUnreadable(await caught(() => impl.readTextIfPresent(file)), file, "EACCES")

        const closed = path.join(dir, "closed")
        mkdirSync(closed)
        const inside = path.join(closed, "inside.txt")
        writeFileSync(inside, "")
        chmodSync(closed, 0o000)
        made.push(closed)
        expectUnreadable(await caught(() => impl.getHasPath(inside)), inside, "EACCES")
      },
    )

    it.each(IMPLEMENTATIONS)("$name throws ELOOP for a link that leads to itself", async (impl) => {
      const dir = scratch()
      const loop = path.join(dir, "loop.json")
      symlinkSync(loop, loop)
      expectUnreadable(await caught(() => impl.getHasPath(loop)), loop, "ELOOP")
      expectUnreadable(await caught(() => impl.readTextIfPresent(loop)), loop, "ELOOP")
    })
  },
)

describe("getOwnErrorCode", () => {
  it.each([
    ["a system error's code", Object.assign(new Error("gone"), { code: "ENOENT" }), "ENOENT"],
    ["nothing from a numeric code", Object.assign(new Error("exit"), { code: 5 }), undefined],
    ["nothing from an error with no code", new Error("plain"), undefined],
    ["nothing from an inherited code", Object.create({ code: "ENOENT" }), undefined],
    ["nothing from null", null, undefined],
    ["nothing from text", "ENOENT", undefined],
  ])("reads %s", (_what, thrown: unknown, expected) => {
    expect(library.getOwnErrorCode(thrown)).toBe(expected)
  })
})
