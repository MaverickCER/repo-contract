import { Ajv } from "ajv"
import { Ajv2020 } from "ajv/dist/2020.js"
import { readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  DRAFT_2020_12,
  TARGETS,
  draft202012Copy,
  createVersionedCopy,
} from "../../../scripts/generate-json-schema.mjs"
import { runRepoContract } from "../../../src/run-repo-contract.js"
import { serializeRun } from "../../../src/index.js"
import { testEnv } from "../../helpers/test-env.js"
import { testSpawn } from "../../helpers/test-spawn.js"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"

const read = (relative: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`../../../${relative}`, import.meta.url), "utf8")) as Record<
    string,
    unknown
  >

// A fresh Ajv per schema: Ajv refuses two schemas with one `$id` on an instance.
const validator = (schema: object) => new Ajv({ strict: false }).compile(schema)
// Ajv 2020-12 is a separate class: one instance cannot load draft-07 and 2020-12 schemas together.
const validator2020 = (schema: object) => new Ajv2020({ strict: false }).compile(schema)

const RELEASES = readdirSync(new URL("../../fixtures/documents/", import.meta.url), {
  withFileTypes: true,
})
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((version) => version.split(".").map(Number))
  for (let index = 0; index < 3; index += 1) {
    const difference = (x?.[index] ?? 0) - (y?.[index] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** Every pair of objects at the same path in two documents, the roots first. */
function pairs(one: Json, two: Json): [Json, Json][] {
  return [
    [one, two],
    ...Object.keys(one).flatMap((key) => {
      const [a, b] = [one[key], two[key]]
      return isObject(a) && isObject(b) ? pairs(a, b) : []
    }),
  ]
}

describe("schema versions", () => {
  it.each(TARGETS.map((target) => [target.name, target] as const))(
    "%s: the pinned copy is the current schema with its own versioned $id",
    (_name, target) => {
      const current = read(target.outputFile)
      const pinned = createVersionedCopy(target, current)
      expect(read(pinned.file)).toStrictEqual(pinned.schema)
      expect(pinned.schema.$id).toBe(
        target.id.replace(".schema.json", `.v${String(target.version)}.schema.json`),
      )
      expect({ ...pinned.schema, $id: current.$id }).toStrictEqual(current)
    },
  )

  it("each target's version is the one a run writes now", async () => {
    const run = await runRepoContract({
      checks: {
        ok: {
          run: [process.execPath, "-e", ""],
          policy: () => ({ outcome: "pass", rationale: "ok" }),
        },
      },
      spawn: testSpawn,
      env: testEnv,
    })
    const documents = serializeRun(run)
    for (const target of expectNonEmpty(TARGETS, "TARGETS")) {
      const text = target.name === "evidence" ? documents.evidence : documents.verdict
      expect((JSON.parse(text) as { version: unknown }).version).toBe(target.version)
    }
  })

  it("writes fields in the order the last release did, so a diff of two runs shows only changed values", async () => {
    const byExit = ({ result }: { result: { exitCode: number | null } }) =>
      result.exitCode === 0
        ? ({ outcome: "pass", rationale: "exited 0" } as const)
        : ({ outcome: "fail", rationale: `exited ${String(result.exitCode)}` } as const)
    const run = await runRepoContract({
      checks: {
        passes: { run: [process.execPath, "-e", "console.log('ok')"], policy: byExit },
        fails: { run: [process.execPath, "-e", "process.exit(3)"], policy: byExit },
        warns: {
          run: [process.execPath, "-e", "console.log('{\"n\":1}')"],
          output: { format: "json" },
          policy: () => ({ outcome: "warn", rationale: "parsed output read" }),
        },
      },
      spawn: testSpawn,
      env: testEnv,
    })
    const now = serializeRun(run)
    const last = [...RELEASES].sort(compareVersions).at(-1) ?? ""
    for (const name of ["evidence", "verdict"] as const) {
      const before = read(`test/fixtures/documents/${last}/${name}.json`)
      const after = JSON.parse(now[name]) as Record<string, unknown>
      for (const [one, two] of expectNonEmpty(pairs(before, after), "pairs(before, after)")) {
        const shared = Object.keys(one).filter((key) => Object.hasOwn(two, key))
        expect(Object.keys(two).filter((key) => shared.includes(key))).toStrictEqual(shared)
      }
    }
  })

  it.each(TARGETS.map((target) => [target.name, target] as const))(
    "%s: the 2020-12 copy is the current schema in that dialect, with its own $id",
    (_name, target) => {
      const current = read(target.outputFile)
      const modern = draft202012Copy(target, current)
      expect(read(modern.file)).toStrictEqual(modern.schema)
      expect(modern.schema.$schema).toBe(DRAFT_2020_12)
      expect(modern.schema.$id).toBe(target.id.replace(".schema.json", ".2020-12.schema.json"))
      expect(JSON.stringify(modern.schema)).not.toContain("#/definitions/")
      expect(modern.schema).not.toHaveProperty("definitions")
    },
  )

  it("needs Ajv's 2020 class for the 2020-12 copy, and its default class for draft-07", () => {
    const [target] = TARGETS
    if (target === undefined) throw new Error("no schema targets")
    const current = read(target.outputFile)
    const modern = draft202012Copy(target, current).schema
    expect(() => new Ajv({ strict: false }).compile(modern)).toThrow(/2020-12/)
    expect(() => new Ajv2020({ strict: false }).compile(current)).toThrow(/draft-07/)
  })

  it("has documents from at least two published versions", () => {
    expect(RELEASES.length).toBeGreaterThanOrEqual(2)
  })

  describe.each(RELEASES)("documents written by %s", (release) => {
    it.each(TARGETS.map((target) => [target.name, target] as const))(
      "%s validates against the pinned copy for its version, and the current schema when that is its version",
      (name, target) => {
        const document = read(`test/fixtures/documents/${release}/${name}.json`)
        expect(typeof document.version).toBe("number")
        const files = [
          createVersionedCopy({ ...target, version: document.version as number }, {}).file,
        ]
        if (document.version === target.version) files.push(target.outputFile)
        for (const file of files) {
          const validate = validator(read(file))
          expect(validate(document), `${file}: ${JSON.stringify(validate.errors)}`).toBe(true)
          // The same document validates against that schema's 2020-12 form, under Ajv's 2020 class.
          const modern = draft202012Copy(target, read(file)).schema
          const validateModern = validator2020(modern)
          expect(
            validateModern(document),
            `${file} as 2020-12: ${JSON.stringify(validateModern.errors)}`,
          ).toBe(true)
        }
      },
    )
  })
})
