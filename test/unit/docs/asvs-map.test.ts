import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

import {
  listAllProblems,
  listClaimWords,
  computePercentages,
  listLevel1Failures,
  listMapProblems,
  listRowProblems,
} from "../../../scripts/asvs-guard.mjs"
import type { AsvsMap } from "../../../scripts/asvs-guard.mjs"
import {
  END,
  LINE,
  START,
  renderAll,
  renderBlock,
  renderHostList,
  renderMap,
} from "../../../scripts/asvs-render.mjs"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"

// The ASVS map of this package, read as the guard reads it. The public Level 1 line is allowed only while this passes.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
const read = (file: string): string => readFileSync(path.join(root, file), "utf8")
const map = JSON.parse(read("specs/asvs.json")) as AsvsMap
const ID = /^v5\.0\.0-\d+\.\d+\.\d+$/

/** The README block, markers included, or undefined when the README has none. */
function readmeBlock(): string | undefined {
  const readme = read("README.md")
  const start = readme.indexOf(START)
  const end = readme.indexOf(END)
  return start === -1 || end < start ? undefined : readme.slice(start, end + END.length)
}

describe("the ASVS map", () => {
  it("names the standard, the version, the source and the date it was read", () => {
    expect(map.standard).toBe("OWASP ASVS")
    expect(map.version).toBe("5.0.0")
    expect(map.source).toMatch(/^https:\/\/raw\.githubusercontent\.com\/OWASP\/ASVS\//)
    expect(map.read).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it("holds all 345 requirements of ASVS 5.0.0 once, 70 at Level 1, 183 at Level 2 and 92 at Level 3", () => {
    expect(listMapProblems(map)).toEqual([])
    expect(map.rows).toHaveLength(345)
    expect(map.rows.filter((row) => !ID.test(row.id))).toEqual([])
    for (const [level, expected] of [
      [1, 70],
      [2, 183],
      [3, 92],
    ] as const) {
      expect(map.rows.filter((row) => row.level === level)).toHaveLength(expected)
      expect(map.idsByLevel[String(level)]).toHaveLength(expected)
    }
  })

  it("gives every row the requirement text and the chapter the standard gives it", () => {
    for (const row of expectNonEmpty(map.rows, "map.rows")) {
      expect(row.text.length, row.id).toBeGreaterThan(20)
      expect(row.chapter, row.id).toMatch(/^V\d+ \S/)
    }
  })

  it("has no problem in any row: evidence that exists, a pointer, a reason, a gap and a next step", () => {
    expect(listAllProblems(map, root)).toEqual([])
  })

  it("backs every Level 1 row that is met with at least one test or document that exists", () => {
    const applying = map.rows.filter((row) => row.level === 1 && row.status === "met")
    expect(applying.length).toBeGreaterThan(10)
    for (const row of applying) {
      expect(row.evidence?.length ?? 0, row.id).toBeGreaterThan(0)
      expect(listRowProblems(row, root), row.id).toEqual([])
    }
  })

  it("gives every Level 1 row that is not met a pointer or a reason", () => {
    const others = map.rows.filter((row) => row.level === 1 && row.applicability !== "applies")
    expect(others.length).toBeGreaterThan(10)
    for (const row of others) {
      expect(row.applicability === "consumer" ? row.pointer : row.reason, row.id).toBeTruthy()
    }
  })

  it("names a gap and a next step on every row that is partial or planned", () => {
    for (const row of expectNonEmpty(map.rows, "map.rows")) {
      const open = row.status === "partial" || row.status === "planned"
      // An open row says what is missing and what comes next; a closed one carries neither.
      expect(Boolean(row.gap), row.id).toBe(open)
      expect(Boolean(row.next), row.id).toBe(open)
    }
  })

  it("keeps the generated map file equal to what the JSON renders", () => {
    expect(read("specs/asvs.md")).toBe(renderMap(map))
  })

  it("keeps the README block equal to what the JSON renders, with the Level 1 line only while no Level 1 row fails", () => {
    const failures = listLevel1Failures(map, root)
    expect(readmeBlock()).toBe(renderBlock(map, failures.length === 0))
    if (failures.length === 0) expect(read("README.md")).toContain(LINE)
    else expect(read("README.md")).not.toContain(LINE)
    expect(renderAll({ root }).stale).toEqual([])
  })

  it("shows each level's share in the README block, with Level 2 at the target", () => {
    const figures = computePercentages(map)
    const block = renderBlock(map)
    for (const level of [1, 2]) {
      expect(block).toContain(
        `Level ${level}: ${figures[level]?.covered} of ${figures[level]?.applicable} applicable rows covered (${figures[level]?.coveredPercent}%)`,
      )
    }
    expect(figures[2]?.coveredPercent).toBeGreaterThanOrEqual(50)
  })

  it("shows the counts of the JSON in the README block, never a number written by hand", () => {
    const figures = computePercentages(map)
    const block = renderBlock(map)
    for (const level of [1, 2, 3]) {
      const row = block.split("\n").find((line) => line.startsWith(`| ${level} `)) ?? ""
      const cells = row
        .split("|")
        .slice(1, -1)
        .map((cell) => Number(cell.trim()))
      const of = figures[level]
      expect(cells).toEqual([
        level,
        map.rows.filter((each) => each.level === level).length,
        of?.met,
        of?.assisted,
        of?.open,
        of?.host,
        of?.none,
      ])
    }
  })

  it("keeps the generated host list equal to what the JSON renders", () => {
    expect(read("specs/asvs-host.md")).toBe(renderHostList(map))
    expect(listClaimWords(read("specs/asvs-host.md"))).toEqual([])
  })

  it("uses no claim word in the README block or the map file", () => {
    expect(listClaimWords(renderBlock(map))).toEqual([])
    expect(listClaimWords(read("specs/asvs.md"))).toEqual([])
    const block = readmeBlock()
    if (block !== undefined) expect(listClaimWords(block)).toEqual([])
  })

  it("says in the block that the map is engineering practice and no certification", () => {
    expect(renderBlock(map)).toContain("not a certification, audit result or legal claim")
  })

  it("writes a pointer or path holding backticks as one code span that no backtick inside ends", () => {
    const row = map.rows.find((item) => item.applicability === "consumer") ?? map.rows[0]
    const odd = {
      ...map,
      rows: [
        {
          ...row,
          note: undefined,
          applicability: "consumer",
          status: "consumer",
          pointer: "GUIDE.md#Use `a` or `b`",
        },
      ],
    } as AsvsMap
    expect(renderMap(odd)).toMatch(/\| `` GUIDE\.md#Use `a` or `b` `` +\|/)
  })
})
