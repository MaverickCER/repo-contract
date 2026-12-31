/**
 * The OWASP ASVS guard: reads a requirement map (`specs/asvs.json`) and answers what is wrong with it, as plain
 * sentences. Dependency-free ESM so any package can copy this file beside `asvs-render.mjs` and call it from dev
 * tooling; it imports nothing outside `node:`.
 *
 * Row schema (one row per ASVS requirement, ids `v5.0.0-<chapter>.<section>.<requirement>`):
 *
 * - `id`, `level` (1, 2 or 3), `chapter`, `text`: read from the OWASP source, never written by hand.
 * - `applicability`: `applies` (the package does it), `consumer` (the host application does it) or `not applicable`.
 * - `status`: `met`, `partial`, `planned`, `consumer` or `not applicable`.
 * - `evidence`: for `applies`, a list of `{ test, title }` (a test file and the exact title of an `it` or `test` in
 *   it) or `{ doc, heading }` (a Markdown file and a heading in it).
 * - `pointer`: for `consumer`, `file.md#Heading` naming the section that tells the application how.
 * - `reason`: for `not applicable`, why.
 * - `scope`: for `not applicable`, `host` (the package has no such flow, so the application meets it itself) or `none`
 *   (no application of this package has the thing).
 * - `answers`: for `scope: "host"`, the four statements that must all be true, each a sentence: `thing` (no package
 *   code generates, stores, checks, sends or configures it), `option` (no option, hook or default can satisfy or break
 *   it), `listener` (the package creates no listener for it and sets no TLS option) and `value` (the package hands the
 *   application no value the requirement is about). With the map's `answersQuoted: true`, each answer is quoted word
 *   for word from the row's `reason`, so the reason a reader sees states all four.
 *
 * The map lists under `seams` the ids this package has a hook or a flow for; none of them may be a `host` row.
 * - `gap` and `next`: for `partial` and `planned`, what is missing and the next step.
 * - `note`: optional, one sentence of context shown beside the evidence.
 *
 * Optional map fields, each off when absent: `answersQuoted` (true: host answers must be quoted from the reason),
 * `consumerList` (true: the README block lists the consumer rows), `aim` (1, 2 or 3: the level the package aims at;
 * the map then lists its partial rows first) and `nextDoc` (`{ title, href }`: the page the map points to last).
 */
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"

export const STATUSES = ["met", "partial", "planned", "consumer", "not applicable"]
export const APPLICABILITIES = ["applies", "consumer", "not applicable"]
export const LEVELS = [1, 2, 3]
export const SCOPES = ["host", "none"]
/** The four statements a `host` row carries. */
export const ANSWERS = ["thing", "option", "listener", "value"]
/** The status values an `applies` row may hold. */
const APPLIES_STATUSES = ["met", "partial", "planned"]
/** The statuses a Level 1 row may hold while the public Level 1 line is shown. */
const LEVEL_1_STATUSES = ["met", "consumer", "not applicable"]
const ID = /^v\d+\.\d+\.\d+-\d+\.\d+\.\d+$/

/** Words a README or site must not use about the standard: they claim an outcome the package cannot give. */
export const CLAIM_WORDS = [
  "certified",
  "compliant with",
  "guarantees",
  "verified by a third party",
]

/** The slug a Markdown renderer gives a heading. */
export function createSlug(heading) {
  return heading
    .toLowerCase()
    .replaceAll(/[^a-z0-9 -]/g, "")
    .replaceAll(" ", "-")
}

/** The slugs of every heading in a Markdown text: a line of `#` marks, white space, then the heading. */
function listHeadingSlugs(text) {
  const slugs = new Set()
  for (const line of text.split("\n")) {
    const rest = line.replace(/^#+/, "")
    if (rest !== line && /^\s/.test(rest)) slugs.add(createSlug(rest.trim()))
  }
  return slugs
}

/**
 * Whether a test file holds an `it` or `test` with exactly this title: the quoted title, after `it(` or `test(`, or after
 * the `)(` that follows the table of `it.each(table)("title"`. White space may sit between the parenthesis and the quote.
 */
function getHasTitle(source, title) {
  for (const quote of ['"', "'", "`"]) {
    const needle = `${quote}${title}${quote}`
    for (let at = source.indexOf(needle); at !== -1; at = source.indexOf(needle, at + 1)) {
      const before = source.slice(0, at).trimEnd()
      if (!before.endsWith("(")) continue
      const call = before.slice(0, -1)
      if (call.endsWith(")") || /\b(?:it|test)$/.test(call.slice(-5))) return true
    }
  }
  return false
}

/** The problems with one evidence entry, as plain sentences. */
function listEvidenceProblems(entry, root) {
  if (entry === null || typeof entry !== "object") return ["an evidence entry is not an object"]
  if (typeof entry.test === "string") {
    const file = path.join(root, entry.test)
    if (!existsSync(file)) return [`test file ${entry.test} does not exist`]
    if (typeof entry.title !== "string" || !getHasTitle(readFileSync(file, "utf8"), entry.title)) {
      return [`${entry.test} holds no test titled ${JSON.stringify(entry.title)}`]
    }
    return []
  }
  if (typeof entry.doc === "string") {
    const file = path.join(root, entry.doc)
    if (!existsSync(file)) return [`document ${entry.doc} does not exist`]
    if (!listHeadingSlugs(readFileSync(file, "utf8")).has(createSlug(String(entry.heading ?? "")))) {
      return [`${entry.doc} has no heading ${JSON.stringify(entry.heading)}`]
    }
    return []
  }
  return ["an evidence entry names neither a test nor a document"]
}

/** Whether `value` is text that says something. */
function getIsSentence(value) {
  return typeof value === "string" && value.trim() !== ""
}

/** The problems of the map's seam list: a host row on a seam, a seam that is no row, or no list beside host rows. */
function listSeamProblems(map) {
  const hosts = new Set(map.rows.filter((row) => row.scope === "host").map((row) => row.id))
  if (!Array.isArray(map.seams))
    return hosts.size === 0 ? [] : ["the map has host rows and lists no seams"]
  const ids = new Set(map.rows.map((row) => row.id))
  return map.seams.flatMap((id) => {
    if (!ids.has(id)) return [`${id}: listed as a seam but is no row of the map`]
    return hosts.has(id) ? [`${id}: is a seam row of this package, so it cannot be a host row`] : []
  })
}

/**
 * The problems of one row, as plain sentences. A row passes when it has none.
 * @param row - A row of the map.
 * @param root - The repository root that evidence and pointers are read under.
 */
export function listRowProblems(row, root, options = {}) {
  const problems = []
  const at = (text) => problems.push(`${row.id}: ${text}`)
  if (typeof row.id !== "string" || !ID.test(row.id)) at("id is not v<version>-<x>.<y>.<z>")
  if (!APPLICABILITIES.includes(row.applicability))
    at(`applicability ${row.applicability} is not allowed`)
  if (!STATUSES.includes(row.status)) at(`status ${row.status} is not allowed`)
  if (!LEVELS.includes(row.level)) at("level is not 1, 2 or 3")
  if (typeof row.text !== "string" || row.text === "") at("has no requirement text")
  if (row.applicability === "applies") {
    if (!APPLIES_STATUSES.includes(row.status)) at("applies needs status met, partial or planned")
    const evidence = Array.isArray(row.evidence) ? row.evidence : []
    if (row.status !== "planned" && evidence.length === 0) at(`${row.status} needs evidence`)
    for (const entry of evidence) {
      for (const problem of listEvidenceProblems(entry, root)) at(problem)
    }
  } else if (row.applicability === "consumer") {
    if (row.status !== "consumer") at("consumer needs status consumer")
    for (const entry of Array.isArray(row.evidence) ? row.evidence : []) {
      for (const problem of listEvidenceProblems(entry, root)) at(problem)
    }
    const [file, heading] = String(row.pointer ?? "").split("#")
    if (!file || !existsSync(path.join(root, file))) at(`pointer file ${file} does not exist`)
    else if (
      heading === undefined ||
      !listHeadingSlugs(readFileSync(path.join(root, file), "utf8")).has(createSlug(heading))
    ) {
      at(`${file} has no heading ${JSON.stringify(heading)}`)
    }
  } else if (row.applicability === "not applicable") {
    if (row.status !== "not applicable") at("not applicable needs status not applicable")
    if (!getIsSentence(row.reason)) at("not applicable needs a reason")
    if (!SCOPES.includes(row.scope)) at('not applicable needs a scope of "host" or "none"')
    if (row.scope === "host" && !ANSWERS.every((name) => getIsSentence(row.answers?.[name])))
      at(`a host row needs the four answers: ${ANSWERS.join(", ")}`)
    else if (row.scope === "host" && options.answersQuoted === true)
      for (const name of ANSWERS)
        if (!String(row.reason ?? "").includes(row.answers[name]))
          at(`the ${name} answer is not quoted from the reason`)
  }
  if (row.status === "partial" || row.status === "planned") {
    if (!row.gap || !row.next) at(`${row.status} needs a gap and a next step`)
  }
  return problems
}

/**
 * The problems of the map as a whole: the header, every id once, and the ids matching the lists the map keeps of
 * what the standard holds (`idsByLevel`) and the counts it expects (`expected`). A row removed from `rows` shows up
 * here because the lists still name it.
 */
export function listMapProblems(map) {
  const problems = []
  for (const key of ["standard", "version", "source", "read"]) {
    if (typeof map[key] !== "string" || map[key] === "") problems.push(`the map has no ${key}`)
  }
  if (!Array.isArray(map.rows)) return [...problems, "the map has no rows"]
  const ids = map.rows.map((row) => row.id)
  for (const id of ids.filter((each, index) => ids.indexOf(each) !== index)) {
    problems.push(`${id}: appears more than once`)
  }
  for (const level of LEVELS) {
    const rows = map.rows.filter((row) => row.level === level)
    const listed = map.idsByLevel?.[String(level)]
    if (!Array.isArray(listed)) {
      problems.push(`the map lists no Level ${level} ids`)
      continue
    }
    const held = new Set(rows.map((row) => row.id))
    for (const id of listed.filter((each) => !held.has(each))) {
      problems.push(`${id}: Level ${level} row is missing`)
    }
    for (const id of rows.map((row) => row.id).filter((each) => !listed.includes(each))) {
      problems.push(`${id}: is not in the Level ${level} id list`)
    }
    const expected = map.expected?.[String(level)]
    if (typeof expected !== "number") problems.push(`the map expects no Level ${level} count`)
    else if (listed.length !== expected)
      problems.push(`Level ${level} lists ${listed.length} ids, expected ${expected}`)
  }
  for (const key of ["answersQuoted", "consumerList"]) {
    if (map[key] !== undefined && typeof map[key] !== "boolean") problems.push(`the map's ${key} is not true or false`)
  }
  if (map.aim !== undefined && !LEVELS.includes(map.aim)) problems.push("the map's aim is not 1, 2 or 3")
  if (map.nextDoc !== undefined && !getIsNextDoc(map.nextDoc))
    problems.push("the map's nextDoc needs a title and an href, with no brackets, parentheses or line breaks")
  return [...problems, ...listSeamProblems(map)]
}

/** Whether `value` is a `{ title, href }` a Markdown link can carry as written. */
function getIsNextDoc(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    typeof value.title === "string" &&
    /^[^\[\]\n]+$/.test(value.title) &&
    typeof value.href === "string" &&
    /^[^\s()]+$/.test(value.href)
  )
}

/**
 * What the map leaves unchecked, as plain sentences: warnings, not failures. A map without `answersQuoted: true`
 * gets one, because its host answers are not checked against the reason; every package sets it before release.
 */
export function listMapWarnings(map) {
  return map.answersQuoted === true
    ? []
    : ["answers are not checked against the reason (answersQuoted is off)"]
}

/** Every problem of every row. */
export function listAllProblems(map, root) {
  return [
    ...listMapProblems(map),
    ...map.rows.flatMap((row) => listRowProblems(row, root, { answersQuoted: map.answersQuoted })),
  ]
}

/**
 * Whether a consumer row is assisted: the package ships a helper, setting or default for the duty, a named test fails
 * without it, and a line in README.md or docs/ says what remains the app's duty.
 */
export function getIsAssisted(row) {
  return (
    row.applicability === "consumer" &&
    (row.evidence ?? []).some((entry) => entry.test !== undefined) &&
    /^(README\.md|GUIDE\.md|docs\/[^#]+)#./.test(row.pointer ?? "")
  )
}

/**
 * Everything that stops the public Level 1 line: a missing Level 1 row, a Level 1 row with a problem, and a Level 1
 * row that is partial or planned.
 */
export function listLevel1Failures(map, root) {
  const missing = listMapProblems(map).filter((problem) => / Level 1 row is missing$/.test(problem))
  const rows = map.rows.filter((row) => row.level === 1)
  const open = rows
    .filter((row) => !LEVEL_1_STATUSES.includes(row.status))
    .map((row) => `${row.id}: Level 1 row is ${row.status}`)
  const unassisted = rows
    .filter((row) => row.applicability === "consumer" && !getIsAssisted(row))
    .map(
      (row) =>
        `${row.id}: Level 1 consumer row needs a named test and a README, guide or docs line`,
    )
  return [
    ...missing,
    ...rows.flatMap((row) => listRowProblems(row, root, { answersQuoted: map.answersQuoted })),
    ...open,
    ...unassisted,
  ]
}

/** The claim words a text uses, lower-cased, in the order of the list. */
export function listClaimWords(text) {
  const lower = text.toLowerCase()
  return CLAIM_WORDS.filter((word) => lower.includes(word))
}

/** Counts per level: rows by status and the applicability split. */
export function computeCounts(map) {
  const result = {}
  for (const level of LEVELS) {
    const rows = map.rows.filter((row) => row.level === level)
    const byStatus = Object.fromEntries(STATUSES.map((status) => [status, 0]))
    for (const row of rows) byStatus[row.status] += 1
    const applies = rows.filter((row) => row.applicability === "applies")
    result[level] = {
      total: rows.length,
      byStatus,
      applies: applies.length,
      appliesMet: applies.filter((row) => row.status === "met").length,
    }
  }
  return result
}

/**
 * The figures of each level. Applicable rows are every row not marked not applicable, of either scope. A row is covered
 * when it is met or an assisted consumer row, and open otherwise. `host` rows are the application's duty and `none`
 * rows concern no application of the package; neither is ever counted as met or covered. The share is cut to one
 * decimal, never rounded up.
 */
export function computePercentages(map) {
  const result = {}
  for (const level of LEVELS) {
    const rows = map.rows.filter((row) => row.level === level)
    const applicable = rows.filter((row) => row.applicability !== "not applicable")
    const met = applicable.filter((row) => row.status === "met").length
    const assisted = applicable.filter((row) => getIsAssisted(row)).length
    const covered = met + assisted
    result[level] = {
      applicable: applicable.length,
      met,
      assisted,
      open: applicable.length - covered,
      host: rows.filter((row) => row.scope === "host").length,
      none: rows.filter((row) => row.scope === "none").length,
      covered,
      coveredPercent:
        applicable.length === 0 ? 0 : Math.floor((covered * 1000) / applicable.length) / 10,
    }
  }
  return result
}
