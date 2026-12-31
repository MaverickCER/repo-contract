import * as fs from "node:fs"
import type * as FsPromises from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { plantFifo } from "../../helpers/plant-fifo.js"
import { assertScratchDir } from "../../helpers/scratch-dir.js"

// Runs a swap right after a listing, a directory creation or a look at a given path: the moment a link can land
// between two steps.
const after = new Map<string, () => void>()
function runAfter(target: fs.PathLike): void {
  const swap = after.get(String(target))
  after.delete(String(target))
  swap?.()
}
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof fs>()
  const readdirSync = ((target: fs.PathLike, ...rest: unknown[]) => {
    const names = (actual.readdirSync as (...args: unknown[]) => unknown)(target, ...rest)
    runAfter(target)
    return names
  }) as typeof actual.readdirSync
  const mkdirSync = ((target: fs.PathLike, ...rest: unknown[]) => {
    const made = (actual.mkdirSync as (...args: unknown[]) => unknown)(target, ...rest)
    runAfter(target)
    return made
  }) as typeof actual.mkdirSync
  return { ...actual, readdirSync, mkdirSync, default: { ...actual, readdirSync, mkdirSync } }
})
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>()
  const lstat = async (target: fs.PathLike, ...rest: unknown[]) => {
    try {
      return await (actual.lstat as (...args: unknown[]) => Promise<fs.Stats>)(target, ...rest)
    } finally {
      runAfter(target)
    }
  }
  return { ...actual, lstat, default: { ...actual, lstat } }
})

const {
  createFileWithin,
  createSetupReaders,
  readRegularNoFollow,
  readTextNoFollow,
  walkTreeNoFollow,
} = await import("../../../bin/no-follow.mjs")

const made: string[] = []
function scratch(): string {
  const dir = assertScratchDir(fs.mkdtempSync(path.join(tmpdir(), "rc-bin-no-follow-")))
  made.push(dir)
  return dir
}
afterEach(() => {
  after.clear()
  for (const dir of made.splice(0))
    fs.rmSync(assertScratchDir(dir), { recursive: true, force: true })
})

type Entry = Parameters<Parameters<typeof walkTreeNoFollow>[2]>[0]
function walk(start: string, label: string): Entry[] {
  const entries: Entry[] = []
  walkTreeNoFollow(start, label, (entry) => entries.push(entry))
  return entries.sort((a, b) => (a.relative < b.relative ? -1 : 1))
}

describe("readRegularNoFollow", () => {
  it("reads a regular file through its handle", () => {
    const dir = scratch()
    fs.writeFileSync(path.join(dir, "a.txt"), "inside")
    const found = readRegularNoFollow(path.join(dir, "a.txt"))
    expect(found.kind === "file" ? found.bytes.toString() : found.kind).toBe("inside")
  })

  it("says what else is there: a directory, or nothing", () => {
    const dir = scratch()
    expect(readRegularNoFollow(dir)).toEqual({ kind: "directory" })
    expect(readRegularNoFollow(path.join(dir, "missing"))).toEqual({ kind: "absent" })
  })

  it.skipIf(process.platform === "win32")(
    "refuses a link at the path without reading its target",
    () => {
      const dir = scratch()
      fs.writeFileSync(path.join(dir, "target.txt"), "OUTSIDE")
      fs.symlinkSync(path.join(dir, "target.txt"), path.join(dir, "link.txt"))
      expect(readRegularNoFollow(path.join(dir, "link.txt"))).toEqual({ kind: "link" })
    },
  )
})

describe("readTextNoFollow", () => {
  it("reads text, and gives undefined for a path that is not there", () => {
    const dir = scratch()
    fs.writeFileSync(path.join(dir, "a.txt"), "é")
    expect(readTextNoFollow(path.join(dir, "a.txt"))).toBe("é")
    expect(readTextNoFollow(path.join(dir, "missing"))).toBeUndefined()
  })

  it("throws ENOTREG for a directory", () => {
    const dir = scratch()
    expect(() => readTextNoFollow(dir)).toThrow(expect.objectContaining({ code: "ENOTREG" }))
  })

  it.skipIf(process.platform === "win32")("throws ELOOP for a link", () => {
    const dir = scratch()
    fs.writeFileSync(path.join(dir, "target.txt"), "OUTSIDE")
    fs.symlinkSync(path.join(dir, "target.txt"), path.join(dir, "link.txt"))
    expect(() => readTextNoFollow(path.join(dir, "link.txt"))).toThrow(
      expect.objectContaining({ code: "ELOOP" }),
    )
  })
})

describe("createFileWithin", () => {
  it("creates the file and every missing directory on the way", () => {
    const dir = scratch()
    expect(createFileWithin(dir, ".github/workflows/ci.yml", "on: push\n")).toBe(true)
    expect(fs.readFileSync(path.join(dir, ".github", "workflows", "ci.yml"), "utf8")).toBe(
      "on: push\n",
    )
  })

  it("keeps a file that is already there and says it did not create it", () => {
    const dir = scratch()
    fs.writeFileSync(path.join(dir, "a.txt"), "mine")
    expect(createFileWithin(dir, "a.txt", "new")).toBe(false)
    expect(fs.readFileSync(path.join(dir, "a.txt"), "utf8")).toBe("mine")
  })

  it.each(["../escape.txt", "/abs.txt", "", "."])(
    "refuses %j, which names no file below the root",
    (relative) => {
      const dir = scratch()
      expect(() => createFileWithin(dir, relative, "x")).toThrow(
        expect.objectContaining({ code: "EOUTSIDE" }),
      )
    },
  )

  it.skipIf(process.platform === "win32")("refuses a directory on the way that is a link", () => {
    const dir = scratch()
    const outside = scratch()
    fs.symlinkSync(outside, path.join(dir, "scripts"))
    expect(() => createFileWithin(dir, "scripts/contract.mjs", "x")).toThrow(
      expect.objectContaining({ code: "ELOOP" }),
    )
    expect(fs.readdirSync(outside)).toEqual([])
  })

  it.skipIf(process.platform === "win32")(
    "writes nothing outside when a directory it made is swapped for a link before the file is created",
    () => {
      const dir = scratch()
      const outside = scratch()
      const real = fs.realpathSync(dir)
      // On Linux the directory is made through its parent's descriptor; elsewhere by path.
      const swap = (): void => {
        fs.rmdirSync(path.join(real, "scripts"))
        fs.symlinkSync(outside, path.join(real, "scripts"))
      }
      after.set(path.join(real, "scripts"), swap)
      for (let fd = 0; fd < 256; fd += 1) after.set(`/proc/self/fd/${String(fd)}/scripts`, swap)
      const outcome = (() => {
        try {
          return createFileWithin(dir, "scripts/contract.mjs", "x")
        } catch (error) {
          return error
        }
      })()
      expect(fs.readdirSync(outside)).toEqual([])
      expect(outcome).toEqual(expect.objectContaining({ code: "ELOOP" }))
    },
  )
})

describe("walkTreeNoFollow", () => {
  const plantDocs = (): string => {
    const dir = scratch()
    fs.mkdirSync(path.join(dir, "docs", "api"), { recursive: true })
    fs.writeFileSync(path.join(dir, "docs", "api", "a.md"), "a")
    fs.writeFileSync(path.join(dir, "docs", "b.md"), "b")
    return dir
  }
  const describeEntries = (entries: readonly Entry[]): string[][] =>
    entries.map((entry) => [
      entry.relative,
      entry.kind === "file"
        ? entry.bytes.toString()
        : entry.kind === "link"
          ? `-> ${entry.target}`
          : "other",
    ])

  it("visits each file with its bytes, named from the label", () => {
    const dir = plantDocs()
    expect(describeEntries(walk(path.join(dir, "docs"), "docs"))).toEqual([
      ["docs/api/a.md", "a"],
      ["docs/b.md", "b"],
    ])
  })

  it.skipIf(process.platform === "win32")("visits each link with its target", () => {
    const dir = plantDocs()
    fs.symlinkSync("b.md", path.join(dir, "docs", "c.md"))
    expect(describeEntries(walk(path.join(dir, "docs"), "docs"))).toEqual([
      ["docs/api/a.md", "a"],
      ["docs/b.md", "b"],
      ["docs/c.md", "-> b.md"],
    ])
  })

  it.skipIf(process.platform === "win32")(
    "reports a FIFO as other without blocking on it",
    () => {
      const dir = scratch()
      plantFifo(path.join(dir, "pipe"))
      expect(walk(dir, "dir")).toEqual([{ relative: "dir/pipe", kind: "other" }])
    },
    10_000,
  )

  it("visits nothing for a start that is not there", () => {
    const dir = scratch()
    expect(walk(path.join(dir, "missing"), "missing")).toEqual([])
    expect(walk(path.join(dir, "missing", "deeper"), "missing/deeper")).toEqual([])
  })

  it.skipIf(process.platform === "win32")(
    "never reads the outside file when a listed file is swapped for a link before it is opened",
    () => {
      const dir = scratch()
      const outside = scratch()
      fs.writeFileSync(path.join(outside, "a.md"), "OUTSIDE")
      fs.mkdirSync(path.join(dir, "docs"))
      const file = path.join(dir, "docs", "a.md")
      fs.writeFileSync(file, "inside")
      const swap = (): void => {
        fs.rmSync(file)
        fs.symlinkSync(path.join(outside, "a.md"), file)
      }
      // Listed by descriptor on Linux and by path elsewhere: swap after whichever listing comes first.
      after.set(path.join(fs.realpathSync(dir), "docs"), swap)
      for (let fd = 0; fd < 256; fd += 1) after.set(`/proc/self/fd/${String(fd)}`, swap)
      const entries = walk(path.join(dir, "docs"), "docs")
      expect(entries).toEqual([
        { relative: "docs/a.md", kind: "link", target: path.join(outside, "a.md") },
      ])
    },
  )

  const swapDirectoryAfterListing = (): unknown => {
    const dir = scratch()
    const outside = scratch()
    fs.mkdirSync(path.join(outside, "sub"))
    fs.writeFileSync(path.join(outside, "sub", "a.md"), "OUTSIDE")
    const real = fs.realpathSync(dir)
    fs.mkdirSync(path.join(real, "docs", "sub"), { recursive: true })
    fs.writeFileSync(path.join(real, "docs", "sub", "a.md"), "inside")
    let swapped = false
    const swap = (): void => {
      if (swapped) return
      swapped = true
      fs.renameSync(path.join(real, "docs"), path.join(real, "docs.moved"))
      fs.symlinkSync(outside, path.join(real, "docs"))
    }
    after.set(path.join(real, "docs"), swap)
    for (let fd = 0; fd < 256; fd += 1) after.set(`/proc/self/fd/${String(fd)}`, swap)
    try {
      return walk(path.join(dir, "docs"), "docs")
    } catch (error) {
      return error
    }
  }

  it.skipIf(process.platform !== "linux")(
    "on Linux, reads the original directory through its descriptor when it is swapped for a link after it is listed",
    () => {
      expect(swapDirectoryAfterListing()).toEqual([
        { relative: "docs/sub/a.md", kind: "file", bytes: Buffer.from("inside") },
      ])
    },
  )

  it.skipIf(process.platform === "win32" || process.platform === "linux")(
    "off Linux, refuses a directory swapped for a link after it is listed, from the directory above the file",
    () => {
      expect(swapDirectoryAfterListing()).toEqual(expect.objectContaining({ code: "ELOOP" }))
    },
  )
})

describe("createSetupReaders", () => {
  it("says what each path is and reads a regular file", async () => {
    const dir = scratch()
    fs.writeFileSync(path.join(dir, "AGENTS.md"), "agents")
    fs.mkdirSync(path.join(dir, ".github"))
    const { kindOf, readFile } = createSetupReaders(dir)
    expect(await kindOf("AGENTS.md")).toBe("file")
    expect(await kindOf(".github")).toBe("dir")
    expect(await kindOf("missing")).toBeUndefined()
    expect(await kindOf("AGENTS.md/below")).toBeUndefined()
    expect(await readFile("AGENTS.md")).toBe("agents")
    expect(await readFile("missing")).toBeUndefined()
  })

  it.skipIf(process.platform === "win32")("says a link is a link", async () => {
    const dir = scratch()
    fs.symlinkSync("nowhere", path.join(dir, "AGENTS.md"))
    expect(await createSetupReaders(dir).kindOf("AGENTS.md")).toBe("link")
  })

  it.skipIf(process.platform === "win32")(
    "refuses to read a file swapped for a link after the look at it",
    async () => {
      const dir = scratch()
      const outside = scratch()
      fs.writeFileSync(path.join(outside, "AGENTS.md"), "OUTSIDE")
      const file = path.join(dir, "AGENTS.md")
      fs.writeFileSync(file, "inside")
      after.set(file, () => {
        fs.rmSync(file)
        fs.symlinkSync(path.join(outside, "AGENTS.md"), file)
      })
      const { kindOf, readFile } = createSetupReaders(dir)
      expect(await kindOf("AGENTS.md")).toBe("file")
      await expect(readFile("AGENTS.md")).rejects.toMatchObject({
        code: "REPO_CONTRACT_FS_UNREADABLE",
        errno: "ELOOP",
      })
    },
  )
})
