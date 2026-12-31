import { spawnSync } from "node:child_process"
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { hostname, tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { holdExceptionRegistry, updateExceptionRegistry } from "../../../src/helpers/index.js"
import type { StandardSchemaV1 } from "../../../src/standard-schema/types.js"

interface Entry {
  readonly id: string
  readonly [key: string]: unknown
}

/** Accepts any array of records with a string id, as written. */
const schema: StandardSchemaV1<unknown, readonly Entry[]> = {
  "~standard": {
    version: 1,
    vendor: "test",
    validate: (value) =>
      Array.isArray(value) && value.every((entry) => typeof (entry as Entry).id === "string")
        ? { value: value as Entry[] }
        : { issues: [{ message: "must be an array of records" }] },
  },
}

let dir: string
let registry: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "repo-contract-update-registry-"))
  registry = path.join(dir, "exceptions", "toy.json")
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

const readIds = async (): Promise<string[]> =>
  (JSON.parse(await readFile(registry, "utf8")) as { exceptions: Entry[] }).exceptions
    .map((entry) => entry.id)
    .sort()

describe("updateExceptionRegistry, two writers at once", () => {
  it("keeps every change when twelve commands update the registry at once", async () => {
    await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        updateExceptionRegistry({
          path: registry,
          schema,
          update: async (records) => {
            // Give the others time to read the same records, as a real command would while it works.
            await new Promise((resolve) => setTimeout(resolve, 5))
            return [...records, { id: `toy:${String(index).padStart(2, "0")}` }]
          },
        }),
      ),
    )
    expect(await readIds()).toEqual(
      Array.from({ length: 12 }, (_, index) => `toy:${String(index).padStart(2, "0")}`),
    )
    expect(await readdir(path.dirname(registry))).toEqual(["toy.json"])
  })

  it("writes nothing when update returns undefined", async () => {
    await mkdir(path.dirname(registry), { recursive: true })
    const result = await updateExceptionRegistry({
      path: registry,
      schema,
      update: () => undefined,
    })
    expect(result).toEqual({ ok: true, written: false })
    expect(await readdir(path.dirname(registry))).toEqual([])
  })

  it("releases the hold and rethrows when update throws, writing nothing", async () => {
    await expect(
      updateExceptionRegistry({
        path: registry,
        schema,
        update: () => {
          throw new Error("refused")
        },
      }),
    ).rejects.toThrow("refused")
    expect(await readdir(path.dirname(registry))).toEqual([])
  })

  it("reports a refused write as the write stage, and releases the hold", async () => {
    await mkdir(path.dirname(registry), { recursive: true })
    await writeFile(registry, '{ "exceptions": [] }')
    const result = await updateExceptionRegistry({
      path: registry,
      schema,
      update: async () => {
        // A folder where the file was, after the load: the write cannot read it, on every platform.
        await rm(registry)
        await mkdir(registry)
        return [{ id: "waiver:a" }]
      },
    })
    expect(result).toMatchObject({ ok: false, stage: "write" })
    expect(result.ok ? [] : result.errors).toEqual([
      expect.stringContaining(`Could not read ${registry}`),
    ])
    expect(await readdir(registry)).toEqual([])
    const again = await holdExceptionRegistry({ path: registry, waitMs: 0 })
    expect(again.ok).toBe(true)
    if (again.ok) await again.release()
  })

  it("reports a hold it cannot take as the hold stage, and loads nothing", async () => {
    const first = await holdExceptionRegistry({ path: registry })
    if (!first.ok) throw new Error(first.error)
    let called = false
    const result = await updateExceptionRegistry({
      path: registry,
      schema,
      waitMs: 50,
      update: (records) => {
        called = true
        return records
      },
    })
    await first.release()
    expect(result).toMatchObject({ ok: false, stage: "hold" })
    expect(result.ok ? [] : result.errors).toEqual([expect.stringContaining("is held by process")])
    expect(called).toBe(false)
  })

  it("leaves a registry that fails its schema unchanged", async () => {
    await mkdir(path.dirname(registry), { recursive: true })
    await writeFile(registry, '{ "exceptions": [1] }')
    const result = await updateExceptionRegistry({
      path: registry,
      schema,
      update: (records) => records,
    })
    expect(result).toEqual({ ok: false, stage: "load", errors: ["must be an array of records"] })
    expect(await readFile(registry, "utf8")).toBe('{ "exceptions": [1] }')
  })
})

describe("holdExceptionRegistry", () => {
  it("makes a second holder wait until the first releases", async () => {
    const first = await holdExceptionRegistry({ path: registry })
    if (!first.ok) throw new Error(first.error)
    const order: string[] = []
    const second = holdExceptionRegistry({ path: registry }).then(async (hold) => {
      order.push("second held")
      if (hold.ok) await hold.release()
    })
    await new Promise((resolve) => setTimeout(resolve, 80))
    order.push("first released")
    await first.release()
    await second
    expect(order).toEqual(["first released", "second held"])
  })

  it("waits, then refuses naming the holder, while a running process holds it", async () => {
    const first = await holdExceptionRegistry({ path: registry })
    if (!first.ok) throw new Error(first.error)
    const second = await holdExceptionRegistry({ path: registry, waitMs: 100 })
    expect(second).toEqual({
      ok: false,
      error: `${registry}.lock is held by process ${String(process.pid)}: another command is changing toy.json, so nothing was written. Run this again once it ends, or delete ${registry}.lock if no command is running.`,
    })
    await first.release()
  })

  it("breaks a hold whose process is no longer running", async () => {
    const gone = spawnSync(process.execPath, ["-e", ""]).pid
    const first = await holdExceptionRegistry({ path: registry })
    if (!first.ok) throw new Error(first.error)
    await writeFile(
      `${registry}.lock`,
      JSON.stringify({ pid: gone, host: hostname(), owner: "left" }),
    )
    const second = await holdExceptionRegistry({ path: registry, waitMs: 100 })
    expect(second.ok).toBe(true)
    if (second.ok) await second.release()
    expect(await readdir(path.dirname(registry))).toEqual([])
  })

  it.each([
    ["another machine", { host: "another-machine" }],
    ["no machine", {}],
  ])(
    "never breaks a hold from %s, even when its process id is not running here",
    async (_name, host) => {
      await mkdir(path.dirname(registry), { recursive: true })
      const gone = spawnSync(process.execPath, ["-e", ""]).pid
      const hold = JSON.stringify({ pid: gone, ...host, owner: "elsewhere" })
      await writeFile(`${registry}.lock`, hold)
      const second = await holdExceptionRegistry({ path: registry, waitMs: 60 })
      expect(second.ok ? "" : second.error).toContain(`is held by process ${String(gone)}`)
      expect(await readFile(`${registry}.lock`, "utf8")).toBe(hold)
    },
  )

  it.each([0, -5])("tries once, and takes a dead hold, when told to wait %d ms", async (waitMs) => {
    await mkdir(path.dirname(registry), { recursive: true })
    const gone = spawnSync(process.execPath, ["-e", ""]).pid
    await writeFile(
      `${registry}.lock`,
      JSON.stringify({ pid: gone, host: hostname(), owner: "left" }),
    )
    const first = await holdExceptionRegistry({ path: registry, waitMs })
    expect(first.ok).toBe(true)
    expect((await holdExceptionRegistry({ path: registry, waitMs })).ok).toBe(false)
  })

  it("waits without end when told to", async () => {
    const first = await holdExceptionRegistry({ path: registry })
    if (!first.ok) throw new Error(first.error)
    const second = holdExceptionRegistry({ path: registry, waitMs: Infinity })
    await new Promise((resolve) => setTimeout(resolve, 60))
    await first.release()
    expect((await second).ok).toBe(true)
  })

  it("lets every command through when all find the same dead hold at once", async () => {
    await mkdir(path.dirname(registry), { recursive: true })
    const gone = spawnSync(process.execPath, ["-e", ""]).pid
    await writeFile(
      `${registry}.lock`,
      JSON.stringify({ pid: gone, host: hostname(), owner: "left" }),
    )
    const holds = await Promise.all(
      Array.from({ length: 24 }, async () => {
        const hold = await holdExceptionRegistry({ path: registry })
        if (hold.ok) await hold.release()
        return hold.ok ? "held" : hold.error
      }),
    )
    expect(new Set(holds)).toEqual(new Set(["held"]))
  })

  it.each(["{", "null", "7", '{"pid":"12"}', ""])(
    "names the holder unknown when the lock reads %j, and leaves it",
    async (text) => {
      await mkdir(path.dirname(registry), { recursive: true })
      await writeFile(`${registry}.lock`, text)
      const held = await holdExceptionRegistry({ path: registry, waitMs: 30 })
      expect(held.ok ? "" : held.error).toContain(`${registry}.lock is held by process unknown: `)
      expect(await readFile(`${registry}.lock`, "utf8")).toBe(text)
    },
  )

  it("says at once why a lock cannot be created", async () => {
    // Longer than any file system takes for one name.
    const long = path.join(dir, `${"n".repeat(300)}.json`)
    const started = Date.now()
    const held = await holdExceptionRegistry({ path: long, waitMs: 20_000 })
    expect(held).toEqual({ ok: false, error: expect.any(String) as string })
    expect(held.ok ? "" : held.error).toMatch(/^Could not hold .+: E[A-Z]+/s)
    expect(Date.now() - started).toBeLessThan(10_000)
  })

  it("never removes a hold another command took over", async () => {
    const first = await holdExceptionRegistry({ path: registry })
    if (!first.ok) throw new Error(first.error)
    await writeFile(`${registry}.lock`, JSON.stringify({ pid: process.pid, owner: "other" }))
    await first.release()
    expect(JSON.parse(await readFile(`${registry}.lock`, "utf8"))).toEqual({
      pid: process.pid,
      owner: "other",
    })
  })

  it.skipIf(process.platform === "win32")(
    "never writes through a link planted at the lock path",
    async () => {
      await mkdir(path.dirname(registry), { recursive: true })
      const target = path.join(dir, "target")
      await writeFile(target, "untouched")
      await symlink(target, `${registry}.lock`)
      const held = await holdExceptionRegistry({ path: registry, waitMs: 60 })
      expect(held.ok).toBe(false)
      expect(await readFile(target, "utf8")).toBe("untouched")
    },
  )
})
