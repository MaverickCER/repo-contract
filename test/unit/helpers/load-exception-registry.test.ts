import { lstat, mkdtemp, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { loadExceptionRegistry } from "../../../src/helpers/load-exception-registry.js"
import type { StandardSchemaV1 } from "../../../src/standard-schema/types.js"

interface FixtureException {
  readonly id: string
}

/** A schema that validates `unknown` as an array of `{ id: string }`: proves only that the loader hands `exceptions` through to a caller's own schema untouched, never a real production registry shape. */
const fixtureExceptionsSchema: StandardSchemaV1<unknown, readonly FixtureException[]> = {
  "~standard": {
    version: 1,
    vendor: "fixture",
    validate: (value) => {
      if (!Array.isArray(value)) {
        return { issues: [{ message: "exceptions must be an array" }] }
      }
      const issues: StandardSchemaV1.Issue[] = []
      const records: FixtureException[] = []
      for (const [index, entry] of value.entries()) {
        if (
          typeof entry !== "object" ||
          entry === null ||
          typeof (entry as Record<string, unknown>).id !== "string"
        ) {
          issues.push({ message: "must have a string id", path: [index, "id"] })
          continue
        }
        records.push({ id: (entry as Record<string, unknown>).id as string })
      }
      if (issues.length > 0) return { issues }
      return { value: records }
    },
  },
}

/** A schema whose `validate()` always fails with exactly the given issues: for tests that need precise control over `StandardSchemaV1.Issue.path` shapes, independent of `fixtureExceptionsSchema`'s own record-validation logic. */
function rawIssuesSchema(
  issues: readonly StandardSchemaV1.Issue[],
): StandardSchemaV1<unknown, readonly FixtureException[]> {
  return { "~standard": { version: 1, vendor: "fixture", validate: () => ({ issues }) } }
}

describe("loadExceptionRegistry: fixture readFile overrides", () => {
  it("returns ok:true with an empty array when readFile rejects with ENOENT (missing file)", async () => {
    const result = await loadExceptionRegistry({
      path: ".repo-contract/exceptions/fixture.json",
      schema: fixtureExceptionsSchema,
      readFile: () => {
        const error = new Error("ENOENT: no such file or directory") as NodeJS.ErrnoException
        error.code = "ENOENT"
        return Promise.reject(error)
      },
    })
    expect(result).toEqual({ ok: true, records: [] })
  })

  it("returns ok:false when readFile rejects with a non-ENOENT error", async () => {
    const result = await loadExceptionRegistry({
      path: ".repo-contract/exceptions/fixture.json",
      schema: fixtureExceptionsSchema,
      readFile: () => {
        const error = new Error("permission denied") as NodeJS.ErrnoException
        error.code = "EACCES"
        return Promise.reject(error)
      },
    })
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected ok:false")
    expect(result.errors[0]).toContain("permission denied")
  })

  it("returns ok:false (never throws) when readFile rejects with null instead of an Error: e.g. a test double, or an unusual real filesystem implementation", async () => {
    const result = await loadExceptionRegistry({
      path: ".repo-contract/exceptions/fixture.json",
      schema: fixtureExceptionsSchema,
      // Proves loadExceptionRegistry's catch block never throws when a caller-supplied readFile
      // rejects with a non-Error value (see src/helpers/load-exception-registry.ts). Source:
      // CodeRabbit finding on PR #42.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- deliberate non-Error rejection, see above
      readFile: () => Promise.reject(null),
    })
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected ok:false")
    expect(result.errors[0]).toContain("Could not read")
    expect(result.errors[0]).toContain("null")
  })

  it("uses error.message when readFile rejects with a plain object whose code isn't a string (falls through the ENOENT check, still uses the real message)", async () => {
    const result = await loadExceptionRegistry({
      path: ".repo-contract/exceptions/fixture.json",
      schema: fixtureExceptionsSchema,
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- deliberate non-Error rejection, distinguishing the code-lookup fallback from the ENOENT-string-match mutant
      readFile: () => Promise.reject({ code: 123, message: "a real message" }),
    })
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected ok:false")
    expect(result.errors[0]).toContain("a real message")
  })

  it("falls back to String(error) when readFile rejects with a plain object carrying neither a string code nor a string message", async () => {
    const result = await loadExceptionRegistry({
      path: ".repo-contract/exceptions/fixture.json",
      schema: fixtureExceptionsSchema,
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- deliberate non-Error rejection, distinguishing the String(error) fallback from the real-message mutant
      readFile: () => Promise.reject({}),
    })
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected ok:false")
    expect(result.errors[0]).toContain("Could not read")
    expect(result.errors[0]).toContain("[object Object]")
  })

  it("returns ok:false when the file content is not valid JSON", async () => {
    const result = await loadExceptionRegistry({
      path: ".repo-contract/exceptions/fixture.json",
      schema: fixtureExceptionsSchema,
      readFile: () => Promise.resolve("{ not valid json"),
    })
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected ok:false")
    expect(result.errors[0]).toContain("is not valid JSON")
  })

  it("returns ok:false when the parsed JSON is not an object (e.g. a bare array)", async () => {
    const result = await loadExceptionRegistry({
      path: ".repo-contract/exceptions/fixture.json",
      schema: fixtureExceptionsSchema,
      readFile: () => Promise.resolve("[]"),
    })
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected ok:false")
    expect(result.errors[0]).toContain('an "exceptions" array')
  })

  it('returns ok:false when the envelope is missing its "exceptions" field entirely', async () => {
    const result = await loadExceptionRegistry({
      path: ".repo-contract/exceptions/fixture.json",
      schema: fixtureExceptionsSchema,
      readFile: () => Promise.resolve(JSON.stringify({ $schema: "./fixture.schema.json" })),
    })
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected ok:false")
    expect(result.errors).toEqual([
      '.repo-contract/exceptions/fixture.json is missing its required "exceptions" field.',
    ])
  })

  it("hands exceptions through to the caller's schema, and returns ok:false with its formatted issues when validation fails", async () => {
    const result = await loadExceptionRegistry({
      path: ".repo-contract/exceptions/fixture.json",
      schema: fixtureExceptionsSchema,
      readFile: () => Promise.resolve(JSON.stringify({ exceptions: [{ notId: "x" }] })),
    })
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected ok:false")
    expect(result.errors).toEqual(["[0].id: must have a string id"])
  })

  it("returns ok:true with the schema's own validated (and possibly transformed) records on success", async () => {
    const result = await loadExceptionRegistry({
      path: ".repo-contract/exceptions/fixture.json",
      schema: fixtureExceptionsSchema,
      readFile: () =>
        Promise.resolve(
          JSON.stringify({
            $schema: "./fixture.schema.json",
            exceptions: [{ id: "a", extraneous: "dropped by the schema" }, { id: "b" }],
          }),
        ),
    })
    expect(result).toEqual({ ok: true, records: [{ id: "a" }, { id: "b" }] })
  })

  it("an empty exceptions array is valid and yields no records", async () => {
    const result = await loadExceptionRegistry({
      path: ".repo-contract/exceptions/fixture.json",
      schema: fixtureExceptionsSchema,
      readFile: () => Promise.resolve(JSON.stringify({ exceptions: [] })),
    })
    expect(result).toEqual({ ok: true, records: [] })
  })

  it("returns ok:false naming the envelope's problem when the parsed JSON is null", async () => {
    const result = await loadExceptionRegistry({
      path: ".repo-contract/exceptions/fixture.json",
      schema: fixtureExceptionsSchema,
      readFile: () => Promise.resolve("null"),
    })
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected ok:false")
    expect(result.errors[0]).toContain('an "exceptions" array')
  })

  it("returns ok:false naming the envelope's problem when the parsed JSON is a bare primitive", async () => {
    const result = await loadExceptionRegistry({
      path: ".repo-contract/exceptions/fixture.json",
      schema: fixtureExceptionsSchema,
      readFile: () => Promise.resolve("42"),
    })
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected ok:false")
    expect(result.errors[0]).toContain('an "exceptions" array')
  })

  describe("formatting a failed validation's issues", () => {
    it("renders an issue with no path at all as just its message", async () => {
      const result = await loadExceptionRegistry({
        path: ".repo-contract/exceptions/fixture.json",
        schema: rawIssuesSchema([{ message: "top-level problem" }]),
        readFile: () => Promise.resolve(JSON.stringify({ exceptions: [] })),
      })
      expect(result.ok).toBe(false)
      if (result.ok) throw new Error("expected ok:false")
      expect(result.errors).toEqual(["top-level problem"])
    })

    it("renders an issue with an explicitly empty path as just its message", async () => {
      const result = await loadExceptionRegistry({
        path: ".repo-contract/exceptions/fixture.json",
        schema: rawIssuesSchema([{ message: "empty-path problem", path: [] }]),
        readFile: () => Promise.resolve(JSON.stringify({ exceptions: [] })),
      })
      expect(result.ok).toBe(false)
      if (result.ok) throw new Error("expected ok:false")
      expect(result.errors).toEqual(["empty-path problem"])
    })

    it("renders a PathSegment object's own .key alongside a plain string segment", async () => {
      const result = await loadExceptionRegistry({
        path: ".repo-contract/exceptions/fixture.json",
        schema: rawIssuesSchema([{ message: "nested problem", path: [{ key: "foo" }, "bar"] }]),
        readFile: () => Promise.resolve(JSON.stringify({ exceptions: [] })),
      })
      expect(result.ok).toBe(false)
      if (result.ok) throw new Error("expected ok:false")
      expect(result.errors).toEqual(["foo.bar: nested problem"])
    })

    it("renders a string first segment bare, with no leading dot", async () => {
      const result = await loadExceptionRegistry({
        path: ".repo-contract/exceptions/fixture.json",
        schema: rawIssuesSchema([{ message: "string-first problem", path: ["foo", "bar"] }]),
        readFile: () => Promise.resolve(JSON.stringify({ exceptions: [] })),
      })
      expect(result.ok).toBe(false)
      if (result.ok) throw new Error("expected ok:false")
      expect(result.errors).toEqual(["foo.bar: string-first problem"])
    })

    it("renders a numeric first segment bracketed", async () => {
      const result = await loadExceptionRegistry({
        path: ".repo-contract/exceptions/fixture.json",
        schema: rawIssuesSchema([{ message: "numeric-first problem", path: [0, "bar"] }]),
        readFile: () => Promise.resolve(JSON.stringify({ exceptions: [] })),
      })
      expect(result.ok).toBe(false)
      if (result.ok) throw new Error("expected ok:false")
      expect(result.errors).toEqual(["[0].bar: numeric-first problem"])
    })
  })
})

describe("loadExceptionRegistry: default readFile (real node:fs/promises)", () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "repo-contract-load-exception-registry-"))
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it("returns ok:true with an empty array for a genuinely missing file on real disk", async () => {
    const result = await loadExceptionRegistry({
      path: path.join(dir, "does-not-exist.json"),
      schema: fixtureExceptionsSchema,
    })
    expect(result).toEqual({ ok: true, records: [] })
  })

  it("reads and validates a real file from disk when readFile is not overridden", async () => {
    const filePath = path.join(dir, "fixture.json")
    await writeFile(filePath, JSON.stringify({ exceptions: [{ id: "real-file" }] }), "utf8")

    const result = await loadExceptionRegistry({ path: filePath, schema: fixtureExceptionsSchema })
    expect(result).toEqual({ ok: true, records: [{ id: "real-file" }] })
  })
})

// New cases go at the end: disable-comments.json pins the suppressions above by line number.
describe("loadExceptionRegistry: symbolic links and error text", () => {
  const PATH = ".repo-contract/exceptions/fixture.json"

  it("refuses a symlinked registry and never reads through it (default getIsSymlink)", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "repo-contract-load-link-"))
    try {
      await writeFile(path.join(dir, "real.json"), JSON.stringify({ exceptions: [{ id: "x" }] }))
      const link = path.join(dir, "registry.json")
      await symlink(path.join(dir, "real.json"), link)
      expect(await loadExceptionRegistry({ path: link, schema: fixtureExceptionsSchema })).toEqual({
        ok: false,
        errors: [
          `${link} is a symbolic link. An exception registry must be a regular file, and a link is never followed.`,
        ],
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it.skipIf(process.platform === "win32")(
    "refuses a link swapped in after the symlink check, and reads nothing through it",
    async () => {
      const dir = await mkdtemp(path.join(tmpdir(), "repo-contract-load-race-"))
      try {
        const outside = path.join(dir, "outside.json")
        await writeFile(outside, JSON.stringify({ exceptions: [{ id: "from-outside" }] }))
        const registry = path.join(dir, "registry.json")
        await writeFile(registry, JSON.stringify({ exceptions: [] }))

        const result = await loadExceptionRegistry({
          path: registry,
          schema: fixtureExceptionsSchema,
          getIsSymlink: async (probed) => {
            const linked = (await lstat(probed)).isSymbolicLink()
            await rm(probed)
            await symlink(outside, probed)
            return linked
          },
        })

        expect(result).toEqual({
          ok: false,
          errors: [
            `${registry} is a symbolic link. An exception registry must be a regular file, and a link is never followed.`,
          ],
        })
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    },
  )

  it("treats a dangling link as a link and a missing file as empty (default getIsSymlink)", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "repo-contract-load-probe-"))
    try {
      const dangling = path.join(dir, "dangling.json")
      await symlink(path.join(dir, "absent.json"), dangling)
      const linked = await loadExceptionRegistry({
        path: dangling,
        schema: fixtureExceptionsSchema,
      })
      expect(linked.ok).toBe(false)
      if (!linked.ok) expect(linked.errors[0]).toContain("is a symbolic link")
      expect(
        await loadExceptionRegistry({
          path: path.join(dir, "absent.json"),
          schema: fixtureExceptionsSchema,
        }),
      ).toEqual({ ok: true, records: [] })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  /**
   * Loads a registry whose path runs through a regular file, as the default getIsSymlink sees it.
   * @returns what loadExceptionRegistry returned.
   */
  async function loadUnderAFile(): Promise<Awaited<ReturnType<typeof loadExceptionRegistry>>> {
    const dir = await mkdtemp(path.join(tmpdir(), "repo-contract-load-probe-"))
    try {
      await writeFile(path.join(dir, "file"), "")
      return await loadExceptionRegistry({
        path: path.join(dir, "file", "registry.json"),
        schema: fixtureExceptionsSchema,
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }

  it.skipIf(process.platform === "win32")(
    "reports a path through a regular file as unreadable, naming lstat's ENOTDIR (default getIsSymlink)",
    async () => {
      const result = await loadUnderAFile()
      expect(result.ok).toBe(false)
      // The probe's own failure, before any read: lstat, not open, names the path.
      expect(result.ok ? undefined : result.errors[0]).toMatch(/^Could not read .*ENOTDIR.*lstat/)
    },
  )

  // Windows reports a path under a file as not found, so it reads as a missing registry.
  it.skipIf(process.platform !== "win32")(
    "reads a path through a regular file as a missing registry on Windows (default getIsSymlink)",
    async () => {
      expect(await loadUnderAFile()).toEqual({ ok: true, records: [] })
    },
  )

  it("asks the injected getIsSymlink before reading, and reads nothing when it says yes", async () => {
    const asked: string[] = []
    let reads = 0
    const result = await loadExceptionRegistry({
      path: PATH,
      schema: fixtureExceptionsSchema,
      getIsSymlink: (target) => {
        asked.push(target)
        return Promise.resolve(true)
      },
      readFile: () => {
        reads += 1
        return Promise.resolve('{"exceptions": []}')
      },
    })
    expect(asked).toEqual([PATH])
    expect(reads).toBe(0)
    expect(result.ok).toBe(false)
  })

  it("reads a registry the injected getIsSymlink calls a regular file", async () => {
    const result = await loadExceptionRegistry({
      path: PATH,
      schema: fixtureExceptionsSchema,
      getIsSymlink: () => Promise.resolve(false),
      readFile: () => Promise.resolve('{"exceptions": [{"id": "a"}]}'),
    })
    expect(result).toEqual({ ok: true, records: [{ id: "a" }] })
  })

  it("reports a failing getIsSymlink probe as unreadable instead of throwing", async () => {
    const result = await loadExceptionRegistry({
      path: PATH,
      schema: fixtureExceptionsSchema,
      getIsSymlink: () =>
        Promise.reject(Object.assign(new Error("EACCES: denied"), { code: "EACCES" })),
      readFile: () => Promise.resolve('{"exceptions": []}'),
    })
    expect(result).toEqual({ ok: false, errors: [`Could not read ${PATH}: EACCES: denied`] })
  })

  it("names where the JSON breaks, and never quotes the file", async () => {
    const at = await loadExceptionRegistry({
      path: PATH,
      schema: fixtureExceptionsSchema,
      readFile: () => Promise.resolve('{"exceptions": [1]'),
    })
    expect(at).toEqual({ ok: false, errors: [`${PATH} is not valid JSON (line 1, column 19).`] })
    const quoted = await loadExceptionRegistry({
      path: PATH,
      schema: fixtureExceptionsSchema,
      readFile: () => Promise.resolve('{"exceptions": [hunter2]}'),
    })
    expect(quoted).toEqual({ ok: false, errors: [`${PATH} is not valid JSON.`] })
  })
})
