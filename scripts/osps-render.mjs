/**
 * Renders the OpenSSF OSPS Baseline Level 1 map. Reads `specs/osps.json` and writes `specs/osps.md`: each
 * Level 1 requirement, quoted from the baseline, with the preset that checks it or the reason it is the
 * repository's own duty.
 *
 *   node scripts/osps-render.mjs           write specs/osps.md
 *   node scripts/osps-render.mjs --check   exit 1 when specs/osps.md does not match the map
 */
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { getIsMain } from "./is-main.mjs"

/** What each status means, in the order the counts show them. */
export const STATUSES = {
  checked: "A preset fails while the requirement is unmet.",
  partial: "A preset checks part of it; the rest is the repository's.",
  duty: "No preset can check it; the repository meets it itself.",
  retired: "Retired upstream; listed so the ids match the source.",
}

/**
 * @param {unknown} value - a table cell.
 * @returns {string} the text as Prettier writes it in a cell: line breaks joined, `|` and `\` escaped, and each
 * bare web address in angle brackets, so Markdown reads it as a link (markdownlint MD034).
 */
function formatCellText(value) {
  return String(value)
    .replaceAll(/\s*\n\s*/g, " ")
    .replaceAll("\\", "\\\\")
    .replaceAll("|", "\\|")
    .replaceAll(/(?<![<(])\bhttps?:\/\/[^\s<>()|]+/g, "<$&>")
}

/**
 * @param {readonly string[]} header - the header cells.
 * @param {readonly (readonly string[])[]} body - the rows, already escaped.
 * @returns {string} a Markdown table aligned as Prettier aligns it.
 */
function renderTable(header, body) {
  const cells = [header, ...body]
  const widths = header.map((_, column) =>
    Math.max(3, ...cells.map((row) => [...String(row[column])].length)),
  )
  const line = (row) =>
    `| ${row.map((cell, column) => String(cell) + " ".repeat(widths[column] - [...String(cell)].length)).join(" | ")} |`
  return [
    line(header),
    `| ${widths.map((width) => "-".repeat(width)).join(" | ")} |`,
    ...body.map(line),
  ].join("\n")
}

/**
 * @param {{ standard: string, level: number, source: string, commit: string, read: string, rows: { id: string, control: string, requirement: string, status: string, presets: string[], how: string }[] }} map - the parsed specs/osps.json.
 * @returns {string} the text of specs/osps.md.
 */
export function renderOsps(map) {
  const counts = Object.keys(STATUSES).map((status) => [
    `\`${status}\``,
    String(map.rows.filter((row) => row.status === status).length),
    STATUSES[status],
  ])
  const rows = map.rows.map((row) => [
    row.id,
    `\`${row.status}\``,
    row.presets.map((name) => `\`${name}()\``).join(", "),
    formatCellText(row.requirement),
    formatCellText(row.how),
  ])
  return [
    `# ${map.standard}, Level ${String(map.level)}`,
    "",
    `Each Level 1 requirement of the baseline, quoted from [its source](${map.source}) (commit \`${map.commit.slice(0, 12)}\`, read ${map.read}), with the preset that checks it or the reason it stays the repository's own duty. Generated from \`specs/osps.json\` by \`node scripts/osps-render.mjs\`.`,
    "",
    "This maps presets to requirements. It is not a certification, an audit result or a legal claim, and a preset that checks a requirement does not by itself meet it: a repository meets the baseline by its own settings and documents.",
    "",
    "## Counts",
    "",
    renderTable(["Status", "Rows", "Meaning"], counts),
    "",
    "## Requirements",
    "",
    renderTable(["Id", "Status", "Presets", "Requirement", "How"], rows),
    "",
  ].join("\n")
}

if (getIsMain(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
  const map = JSON.parse(readFileSync(path.join(root, "specs", "osps.json"), "utf8"))
  const target = path.join(root, "specs", "osps.md")
  const text = renderOsps(map)
  if (process.argv.includes("--check")) {
    const current = readFileSync(target, "utf8")
    if (current !== text) console.error("specs/osps.md is stale. Run: node scripts/osps-render.mjs")
    process.exitCode = current === text ? 0 : 1
  } else {
    writeFileSync(target, text)
  }
}
