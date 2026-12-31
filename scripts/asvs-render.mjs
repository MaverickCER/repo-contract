/**
 * Renders the OWASP ASVS map. Reads the map (`specs/asvs.json`), writes `specs/asvs.md` and `specs/asvs-host.md` (the
 * requirements the application meets itself) beside it, and the counts block in the README between `<!-- ASVS:START -->` and `<!-- ASVS:END -->`. Dependency-free ESM: another package copies
 * this file and `asvs-guard.mjs` into its own `scripts/` folder, or calls them from dev tooling, with no runtime
 * dependency.
 *
 *   node scripts/asvs-render.mjs                 write the files
 *   node scripts/asvs-render.mjs --check         say whether the files match the map; exit 1 when they do not
 *   node scripts/asvs-render.mjs --root <dir>    the repository root (default: the folder above scripts/)
 *   node scripts/asvs-render.mjs --map <file>    the map, relative to the root (default: specs/asvs.json)
 *
 * The README block carries the Level 1 line only while every Level 1 row passes `listLevel1Failures`. While one fails,
 * the script prints the failures and renders the block without that line. So the README never states Level 1
 * without the map behind it. The map file is written either way. A README that has no block gets one under the heading
 * `## Security and supply chain`.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { ANSWERS, computePercentages, listLevel1Failures, listMapWarnings } from "./asvs-guard.mjs"

export const START = "<!-- ASVS:START -->"
export const END = "<!-- ASVS:END -->"
export const HEADING = "## Security and supply chain"
export const LINE = "Built to OWASP ASVS 5.0 Level 1, working toward Level 3."
const STATEMENT =
  "This describes engineering practice and the mapped tests, not a certification, audit result or legal claim."

/** Text as Prettier writes it in a table cell: `*` and underscores at a word edge are escaped, `|` and line breaks too. */
function formatCellText(value) {
  return String(value)
    .replaceAll(/\s*\n\s*/g, " ")
    .replaceAll("\\", "\\\\")
    .replaceAll("*", "\\*")
    .replaceAll("|", "\\|")
    .replaceAll(/(^|[^\p{L}\p{N}_])(_+)|(_+)([^\p{L}\p{N}_]|$)/gu, (_, a, b, c, d) =>
      b === undefined ? `\\${c}${d}` : `${a}\\${b}`,
    )
}

/** A code span that text with backticks cannot end early: its backtick run is longer than any inside, padded at a backtick edge. */
function formatCode(value) {
  const text = String(value).replaceAll("|", "\\|")
  const longest = Math.max(0, ...Array.from(text.matchAll(/`+/g), (match) => match[0].length))
  const ticks = "`".repeat(longest + 1)
  const pad = text.startsWith("`") || text.endsWith("`") ? " " : ""
  return `${ticks}${pad}${text}${pad}${ticks}`
}

/** A Markdown table, aligned the way Prettier aligns it. Cells are already escaped. */
function formatTable(header, body) {
  const cells = [header, ...body]
  const widths = header.map((_, column) =>
    Math.max(3, ...cells.map((row) => [...String(row[column])].length)),
  )
  const line = (row) =>
    `| ${row.map((cell, column) => String(cell) + " ".repeat(widths[column] - [...String(cell)].length)).join(" | ")} |`
  return [
    line(cells[0]),
    `| ${widths.map((width) => "-".repeat(width)).join(" | ")} |`,
    ...cells.slice(1).map(line),
  ].join("\n")
}

/**
 * The evidence, pointer or reason cell of a row. A host row adds its four answers after the reason, unless the
 * map's `answersQuoted` is on: the answers are then quoted inside the reason, so the reason alone holds them.
 */
function formatProof(row, options = {}) {
  let text
  if (row.applicability === "applies") {
    text = (row.evidence ?? [])
      .map((entry) =>
        entry.test === undefined
          ? `${formatCode(entry.doc)} "${formatCellText(entry.heading)}"`
          : `${formatCode(entry.test)} "${formatCellText(entry.title)}"`,
      )
      .join("; ")
  } else if (row.applicability === "consumer") {
    text = formatCode(row.pointer)
  } else {
    text = formatCellText(row.reason)
    if (row.scope === "host" && options.answersQuoted !== true)
      text = `${text} ${ANSWERS.map((name) => formatCellText(row.answers?.[name] ?? "")).join(" ")}`
  }
  return row.note === undefined ? text : [text, formatCellText(row.note)].filter(Boolean).join(" ")
}

/** The gap and next step of a row, or an empty cell. */
function formatGap(row) {
  return row.gap === undefined
    ? ""
    : `${formatCellText(row.gap).replace(/\.$/, "")}. Next: ${formatCellText(row.next)}`
}

/** The counts table: one row per level. */
function formatCountsTable(map) {
  const figures = computePercentages(map)
  return formatTable(
    ["Level", "Rows", "Met", "Assisted", "Open", "Your application's duty", "Not applicable"],
    [1, 2, 3].map((level) => {
      const of = figures[level]
      return [
        level,
        map.rows.filter((row) => row.level === level).length,
        of.met,
        of.assisted,
        of.open,
        of.host,
        of.none,
      ]
    }),
  )
}

/** The text of `specs/asvs-host.md`: the requirements the application meets itself, by level. */
export function renderHostList(map) {
  const sections = [1, 2, 3].flatMap((level) => {
    const rows = map.rows.filter((row) => row.level === level && row.scope === "host")
    if (rows.length === 0) return []
    return [
      `## Level ${level}`,
      "",
      formatTable(
        ["Id", "Requirement", "Why the package has no part"],
        rows.map((row) => [row.id, formatCellText(row.text), formatCellText(row.reason)]),
      ),
      "",
    ]
  })
  return [
    "# Requirements your application meets itself",
    "",
    "This file is generated from `specs/asvs.json` by `node scripts/asvs-render.mjs`. Do not edit it by hand.",
    "",
    `The package has no part in the flow of these ${map.standard} ${map.version} requirements. They are not counted as met or covered: they are your application's duty.`,
    "",
    ...sections,
  ]
    .join("\n")
    .replace(/\n+$/, "\n")
}

/**
 * The README's list of what stays with the application, one line per consumer row with its note, else its
 * pointer. Shown only when the map sets `consumerList` and has consumer rows.
 */
function formatConsumerList(map) {
  const rows = map.rows.filter((row) => row.applicability === "consumer")
  if (map.consumerList !== true || rows.length === 0) return []
  return [
    "### What stays with your application",
    "",
    "Each line is a requirement your application meets, with what the package offers for it.",
    "",
    ...rows.map((row) => `- ${row.id.replace(/^v[^-]+-/, "")}: ${formatCellText(row.note ?? row.pointer)}`),
    "",
  ]
}

/** The partly met rows, listed first when the map names an `aim`; nothing otherwise or when there are none. */
function formatPartialSection(map) {
  const rows = map.rows.filter((row) => row.status === "partial")
  if (map.aim === undefined || rows.length === 0) return []
  return [
    "## Partial rows",
    "",
    formatTable(
      ["Id", "Level", "Requirement", "Gap and next"],
      rows.map((row) => [row.id, row.level, formatCellText(row.text), formatGap(row)]),
    ),
    "",
  ]
}

/** The sentence naming the level the package aims at, when the map sets `aim`. */
function formatAimLines(map) {
  if (map.aim === undefined) return []
  const version = String(map.version).split(".").slice(0, 2).join(".")
  const order = map.rows.some((row) => row.status === "partial")
    ? " The rows still partly met come first, then the rows by level."
    : ""
  return [`The aim is OWASP ASVS ${version} Level ${map.aim}.${order}`, ""]
}

/** The closing link, when the map sets `nextDoc`. */
function formatNextDoc(map) {
  return map.nextDoc === undefined ? [] : [`Next: [${map.nextDoc.title}](${map.nextDoc.href})`, ""]
}

/** The text of `specs/asvs.md`. */
export function renderMap(map) {
  const sections = [1, 2, 3].flatMap((level) => {
    const rows = map.rows.filter((row) => row.level === level)
    const chapters = [...new Set(rows.map((row) => row.chapter))]
    return [
      `## Level ${level}`,
      "",
      ...chapters.flatMap((chapter) => [
        `### ${chapter}`,
        "",
        formatTable(
          [
            "Id",
            "Applicability",
            "Status",
            "Requirement",
            "Evidence, pointer or reason",
            "Gap and next",
          ],
          rows
            .filter((row) => row.chapter === chapter)
            .map((row) => [
              row.id,
              row.scope === undefined ? row.applicability : `${row.applicability} (${row.scope})`,
              row.status,
              formatCellText(row.text),
              formatProof(row, { answersQuoted: map.answersQuoted }),
              formatGap(row),
            ]),
        ),
        "",
      ]),
    ]
  })
  return [
    "# OWASP ASVS 5.0 map",
    "",
    "This file is generated from `specs/asvs.json` by `node scripts/asvs-render.mjs`. Do not edit it by hand.",
    "",
    `- Standard: ${map.standard} ${map.version}`,
    `- Source: <${map.source}>`,
    `- Read: ${map.read}`,
    `- Requirements: ${map.rows.length}`,
    "",
    "Applicability: `applies` means this package implements or enforces the requirement itself, and the evidence names the test or the document. `consumer` means the host application does it, and the pointer names the section that says how. `not applicable` carries a reason and a scope. `host` rows are the application's to meet and are listed beside this file. `none` rows concern no application of the package. A `partial` or `planned` row names its gap and the next step.",
    "",
    STATEMENT,
    "",
    ...formatAimLines(map),
    "## Counts",
    "",
    formatCountsTable(map),
    "",
    ...formatPartialSection(map),
    ...sections,
    ...formatNextDoc(map),
  ]
    .join("\n")
    .replace(/\n+$/, "\n")
}

/** The share of applicable rows covered at Level 1 and at Level 2, each on its own. */
function formatPercentageLines(map) {
  const figures = computePercentages(map)
  return [1, 2]
    .map((level) => {
      const of = figures[level]
      return `Level ${level}: ${of.covered} of ${of.applicable} applicable rows covered (${of.coveredPercent}%).`
    })
    .concat(
      "Covered means met, or the app's duty with a helper, a test that checks it and a documented line.",
    )
    .join(" ")
}

/** Where the README links the host list: `hostUrl`, else beside the map's own link. */
function resolveHostLink(map) {
  return map.hostUrl ?? (map.mapUrl ?? "specs/asvs.md").replace(/asvs\.md$/, "asvs-host.md")
}

/**
 * The README block, markers included. The Level 1 line, and the sentence that says what the app must meet itself,
 * appear only when the Level 1 gate passes; otherwise one line links the host list. The counts and the shares
 * always show, and with the map's `consumerList`, each consumer row's note.
 * @param map - The map.
 * @param passes - Whether the Level 1 gate passes.
 */
export function renderBlock(map, passes = true) {
  const rest = computePercentages(map)[1].host
  return [
    START,
    "",
    ...(passes
      ? [
          LINE,
          "",
          `This covers the package's own code. Your application must meet ${rest} further Level 1 requirements itself: [the list](${resolveHostLink(map)}).`,
        ]
      : [
          "Level 1 is not complete: the open rows are listed in the map.",
          "",
          `The requirements your application meets on its own are listed in [the host list](${resolveHostLink(map)}).`,
        ]),
    "",
    formatCountsTable(map),
    "",
    formatPercentageLines(map),
    "",
    ...formatConsumerList(map),
    `${STATEMENT} The full map, with the test or document behind each row, is [specs/asvs.md](${map.mapUrl ?? "specs/asvs.md"}).`,
    END,
  ].join("\n")
}

/**
 * The path from `from` to `to`, written with "/" on every platform, so a message names the same file the same way on
 * Windows. `paths` is the path module to use: the native one, or `path.win32` in a test.
 */
export function formatRelativePath(from, to, paths = path) {
  return paths.relative(from, to).split(paths.sep).join("/")
}

/** The README text with the block in place: replaced between the markers, or inserted under the heading. */
export function renderReadme(readme, block) {
  const start = readme.indexOf(START)
  const end = readme.indexOf(END)
  if (start !== -1 && end > start)
    return readme.slice(0, start) + block + readme.slice(end + END.length)
  const heading = readme.indexOf(HEADING)
  if (heading === -1) throw new Error(`README.md has no "${HEADING}" heading`)
  const after = heading + HEADING.length
  return `${readme.slice(0, after)}\n\n${block}${readme.slice(after)}`
}

/**
 * The controls module: one evidence control per row that applies and has a status of met or partial, as TypeScript an
 * evidence function can import without reading files. Rendered only when the map names it in `controlsModule`, a path
 * relative to the root. A row says `"defaultOn": false` when the feature it rests on is off unless the app turns it on.
 */
export function renderControls(map) {
  const rows = map.rows
    .filter(
      (row) =>
        row.applicability === "applies" && (row.status === "met" || row.status === "partial"),
    )
    .map((row) => {
      const requirement = row.id.replace(/^v[^-]+-/, "")
      const testedBy = (row.evidence ?? [])
        .filter((item) => typeof item.test === "string")
        .map((item) => `${item.test} > ${item.title}`)
        .sort()
      const control = {
        id: `asvs-${requirement}`,
        control: String(row.note ?? row.text)
          .replaceAll(/\s+/g, " ")
          .trim(),
        status: "provided",
        defaultOn: row.defaultOn !== false,
        testedBy,
        standard: { name: map.standard, version: map.version, requirement, level: row.level },
      }
      if (row.status === "partial") control.note = `Partly: ${String(row.gap).replace(/\.?$/, ".")}`
      return control
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return [
    `// Generated by scripts/asvs-render.mjs from the ASVS map. Do not edit: change the map and run the script.`,
    `/** The ASVS rows this package meets or partly meets, as evidence controls. */`,
    `export const ASVS_CONTROLS = /* @__PURE__ */ Object.freeze(${JSON.stringify(rows, null, 2)} as const)`,
    ``,
  ].join("\n")
}

/**
 * Renders the map file, the host list and the README block from the map.
 * @param options.root - The repository root.
 * @param options.map - The map file, relative to the root.
 * @param options.write - Write the files; otherwise only compare.
 * @returns `problems` (the Level 1 failures; the README block is absent while there are any) and `stale` (the files
 * that differ from what the map renders).
 */
export function renderAll({ root, map = "specs/asvs.json", write = false }) {
  const mapFile = path.join(root, map)
  const mdFile = mapFile.replace(/\.json$/, ".md")
  const readmeFile = path.join(root, "README.md")
  const hostFile = mapFile.replace(/\.json$/, "-host.md")
  const data = JSON.parse(readFileSync(mapFile, "utf8"))
  const problems = listLevel1Failures(data, root)
  const generated = [
    [mdFile, renderMap(data)],
    [hostFile, renderHostList(data)],
  ]
  if (typeof data.controlsModule === "string")
    generated.push([path.join(root, data.controlsModule), renderControls(data)])
  const current = readFileSync(readmeFile, "utf8")
  const readme = renderReadme(current, renderBlock(data, problems.length === 0))
  const stale = []
  for (const [file, text] of generated)
    if (!existsSync(file) || readFileSync(file, "utf8") !== text)
      stale.push(formatRelativePath(root, file))
  if (current !== readme) stale.push("README.md")
  if (write) {
    for (const [file, text] of generated) writeFileSync(file, text)
    writeFileSync(readmeFile, readme)
  }
  return { problems, stale, warnings: listMapWarnings(data) }
}

function runCommand() {
  const args = process.argv.slice(2)
  const option = (name, fallback) => {
    const at = args.indexOf(name)
    return at === -1 ? fallback : (args[at + 1] ?? fallback)
  }
  const root = path.resolve(
    option("--root", path.join(path.dirname(fileURLToPath(import.meta.url)), "..")),
  )
  const check = args.includes("--check")
  const { problems, stale, warnings } = renderAll({
    root,
    map: option("--map", "specs/asvs.json"),
    write: !check,
  })
  for (const warning of warnings) console.error(`Warning: ${warning}`)
  if (problems.length > 0) {
    console.error(
      `The Level 1 checks fail, so the Level 1 line is not rendered:\n${problems.join("\n")}`,
    )
  }
  if (check) {
    if (stale.length > 0) {
      console.error(`Out of date: ${stale.join(", ")}. Run: node scripts/asvs-render.mjs`)
      process.exit(1)
    }
    console.log("The ASVS map, the host list and the README block match the JSON")
    return
  }
  console.log(`Wrote the ASVS map, the host list and the README (${stale.length} files changed)`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) runCommand()
