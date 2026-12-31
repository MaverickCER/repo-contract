/**
 * Renders the error code catalog, `docs/errors.md`, from the error classes in `src/errors.ts`, so the
 * page cannot drift from the code. Each class with a `code` becomes one section: its code, its class,
 * when it is thrown (the class's TSDoc summary) and what to do (its TSDoc `@remarks`).
 *
 *   node scripts/render-error-catalog.mjs                 write docs/errors.md
 *   node scripts/render-error-catalog.mjs --check         exit 1 when docs/errors.md is not current
 *   node scripts/render-error-catalog.mjs --root <dir>    the repository root (default: the folder above scripts/)
 *   node scripts/render-error-catalog.mjs --pages <dir>   write one HTML page per code of errors/catalog.json, and an
 *                                                         index, under <dir>/errors/ (the deploy writes them into the
 *                                                         Pages content; they are never committed)
 *
 * Each page sits at <docsBase>/<NAMESPACE>.<CODE>/, the link every error's `docs` field carries.
 *
 * Reads the source with the TypeScript compiler from this repository's own devDependency.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"
import { getIsMain } from "./is-main.mjs"

const PAGE = "docs/errors.md"
const CATALOG = "errors/catalog.json"
const PAGES_DIR = "errors"

/** TSDoc comment text as one line of prose: a line break inside a paragraph becomes a space. */
function readProse(comment) {
  const text =
    typeof comment === "string" ? comment : (comment ?? []).map((part) => part.text).join("")
  // Emphasis as Prettier writes it, so the page stays formatted.
  return text
    .replaceAll(/\s*\n\s*/g, " ")
    .replaceAll(/(?<![\w*])\*([^*\s][^*]*?)\*(?![\w*])/g, "_$1_")
    .trim()
}

/** The string a class's `code` field is initialised with, or `undefined`. */
function getCodeOf(node) {
  for (const member of node.members) {
    if (
      ts.isPropertyDeclaration(member) &&
      member.name.getText() === "code" &&
      member.initializer !== undefined &&
      ts.isStringLiteralLike(member.initializer)
    ) {
      return member.initializer.text
    }
  }
  return undefined
}

export function parseErrors(source) {
  const file = ts.createSourceFile("errors.ts", source, ts.ScriptTarget.Latest, true)
  const entries = []
  for (const node of file.statements) {
    if (!ts.isClassDeclaration(node) || node.name === undefined) continue
    const exported = node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) === true
    const code = getCodeOf(node)
    if (!exported || code === undefined) continue
    const doc = node.jsDoc?.at(-1)
    const remarks = doc?.tags?.find((tag) => tag.tagName.text === "remarks")
    entries.push({
      name: node.name.text,
      code,
      when: readProse(doc?.comment),
      todo: readProse(remarks?.comment),
    })
  }
  return entries
}

export function renderCatalog(entries) {
  const sections = entries.map((entry) =>
    [
      // A plain heading, not a code span: TypeDoc builds no anchor from a code span, so on the
      // API site every `docs/errors.md#<code>` link would miss. Plain text gives the same
      // lower-case anchor on GitHub and on the site, which is what each error's `docs` link uses.
      `## ${entry.code}`,
      `Class: \`${entry.name}\`.`,
      `**When it is thrown.** ${entry.when}`,
      `**What to do.** ${entry.todo}`,
    ].join("\n\n"),
  )
  return [
    "# Error codes",
    "Every error repo-contract throws carries a stable `code`. This page is generated from `src/errors.ts`; each section is one code, what causes it and what to do.",
    ...sections,
    "Next: [Troubleshooting](../GUIDE.md#troubleshooting)",
  ]
    .join("\n\n")
    .concat("\n")
}

export function renderErrorCatalog({ root, check = false }) {
  const page = path.join(root, PAGE)
  const text = renderCatalog(parseErrors(readFileSync(path.join(root, "src/errors.ts"), "utf8")))
  if (check) {
    let current
    try {
      current = readFileSync(page, "utf8")
    } catch {
      // A missing page is stale.
      current = ""
    }
    return { stale: current !== text }
  }
  writeFileSync(page, text)
  return { stale: false }
}

/** Text escaped for HTML element content and double-quoted attribute values. */
function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

/** Prose escaped for HTML, with each `code span` as a code element. */
function renderProseHtml(text) {
  return escapeHtml(text).replaceAll(/`([^`]+)`/g, "<code>$1</code>")
}

/** One HTML document: English, one h1, one main landmark, no script. */
function renderHtmlPage({ title, heading, body }) {
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(title)}</title>`,
    "</head>",
    "<body>",
    "<main>",
    `<h1>${escapeHtml(heading)}</h1>`,
    ...body,
    "</main>",
    "</body>",
    "</html>",
    "",
  ].join("\n")
}

/**
 * @param catalog - errors/catalog.json, parsed.
 * @param entries - the error classes from src/errors.ts (parseErrors), matched to a catalog entry by `alias`.
 * @returns a map from each file path under errors/ to its HTML: `index.html` and `<NAMESPACE>.<CODE>/index.html`.
 */
export function renderErrorPages(catalog, entries) {
  const byCode = new Map(entries.map((entry) => [entry.code, entry]))
  const pages = new Map()
  const rows = []
  for (const [code, entry] of Object.entries(catalog.errors)) {
    const id = `${catalog.namespace}.${code}`
    const thrown = entry.alias === undefined ? undefined : byCode.get(entry.alias)
    const facts = [
      ["Category", entry.category],
      ["Thrown as", entry.alias],
      ["Class", thrown?.name],
      ["Retry", entry.retry === undefined ? undefined : String(entry.retry.retryable)],
    ].filter(([, value]) => value !== undefined)
    const body = [
      `<p>${renderProseHtml(entry.publicMessage ?? "")}</p>`,
      "<dl>",
      ...facts.flatMap(([term, value]) => [
        `<dt>${escapeHtml(term)}</dt>`,
        `<dd>${escapeHtml(value)}</dd>`,
      ]),
      "</dl>",
      ...(thrown === undefined || thrown.when === ""
        ? []
        : ["<h2>When it is thrown</h2>", `<p>${renderProseHtml(thrown.when)}</p>`]),
      "<h2>What to do</h2>",
      ...(entry.troubleshooting === null || entry.troubleshooting === undefined
        ? []
        : [`<p>${renderProseHtml(entry.troubleshooting.text)}</p>`]),
      `<p>${renderProseHtml(entry.developerFix)}</p>`,
      ...(thrown === undefined || thrown.todo === ""
        ? []
        : [`<p>${renderProseHtml(thrown.todo)}</p>`]),
      '<p><a href="../">All error codes</a></p>',
    ]
    pages.set(
      `${id}/index.html`,
      renderHtmlPage({ title: `${id}: repo-contract error`, heading: id, body }),
    )
    rows.push(
      `<li><a href="${escapeHtml(id)}/">${escapeHtml(id)}</a>: ${escapeHtml(entry.publicMessage ?? "")}</li>`,
    )
  }
  pages.set(
    "index.html",
    renderHtmlPage({
      title: "repo-contract error codes",
      heading: "Error codes",
      body: [
        `<p>Every error repo-contract reports has a stable code. Each page says what causes it and what to do.</p>`,
        "<ul>",
        ...rows,
        "</ul>",
      ],
    }),
  )
  return pages
}

/**
 * Writes every page renderErrorPages makes under <outDir>/errors/.
 * @param options - `root`, the repository root, and `outDir`, the folder that gets `errors/`.
 * @returns the paths written, relative to outDir.
 */
export function writeErrorPages({ root, outDir }) {
  const catalog = JSON.parse(readFileSync(path.join(root, CATALOG), "utf8"))
  const entries = parseErrors(readFileSync(path.join(root, "src/errors.ts"), "utf8"))
  const written = []
  for (const [file, html] of renderErrorPages(catalog, entries)) {
    const target = path.join(outDir, PAGES_DIR, file)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, html)
    written.push(path.join(PAGES_DIR, file))
  }
  return written
}

/**
 * Checks a written errors/ folder against the catalog: exactly one page per code plus the index, nothing else,
 * each page English with one h1 and one main landmark and no script, and the index linking every page once.
 * @param options - `catalog`, parsed, and `outDir`, the folder holding `errors/`.
 * @returns the problems found, empty when the folder is right.
 */
export function verifyErrorPages({ catalog, outDir }) {
  const dir = path.join(outDir, PAGES_DIR)
  const problems = []
  const expected = new Set(
    Object.keys(catalog.errors).map((code) => `${catalog.namespace}.${code}`),
  )
  let names
  try {
    names = readdirSync(dir)
  } catch {
    return [`no ${PAGES_DIR}/ folder in ${outDir}`]
  }
  for (const name of names) {
    if (name !== "index.html" && !expected.has(name))
      problems.push(`extra entry: ${PAGES_DIR}/${name}`)
  }
  const read = (file) => {
    try {
      return readFileSync(path.join(dir, file), "utf8")
    } catch {
      return undefined
    }
  }
  const index = read("index.html")
  if (index === undefined) problems.push(`missing page: ${PAGES_DIR}/index.html`)
  for (const id of expected) {
    const page = read(path.join(id, "index.html"))
    if (page === undefined) {
      problems.push(`missing page: ${PAGES_DIR}/${id}/index.html`)
      continue
    }
    const extra = readdirSync(path.join(dir, id)).filter((name) => name !== "index.html")
    for (const name of extra) problems.push(`extra entry: ${PAGES_DIR}/${id}/${name}`)
    problems.push(...checkPage(`${PAGES_DIR}/${id}/index.html`, page))
    if (index !== undefined) {
      const links = index.split(`<a href="${id}/">`).length - 1
      if (links !== 1) problems.push(`index links ${id}/ ${String(links)} times, not once`)
    }
  }
  if (index !== undefined) {
    problems.push(...checkPage(`${PAGES_DIR}/index.html`, index))
    const hrefs = [...index.matchAll(/<a href="([^"]*)">/g)].map((match) => match[1])
    for (const href of hrefs) {
      if (!expected.has(href.replace(/\/$/, "")))
        problems.push(`index links an unknown page: ${href}`)
    }
  }
  return problems
}

/** The structure every page must have. */
function checkPage(name, html) {
  const problems = []
  if (!html.includes('<html lang="en">')) problems.push(`${name}: no <html lang="en">`)
  const h1 = html.split("<h1>").length - 1
  if (h1 !== 1) problems.push(`${name}: ${String(h1)} h1 headings, not 1`)
  const main = html.split("<main>").length - 1
  if (main !== 1) problems.push(`${name}: ${String(main)} main landmarks, not 1`)
  if (/<script\b/i.test(html)) problems.push(`${name}: has a script`)
  return problems
}

if (getIsMain(import.meta.url)) {
  const args = process.argv.slice(2)
  const rootAt = args.indexOf("--root")
  const root =
    rootAt === -1
      ? path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
      : path.resolve(args[rootAt + 1] ?? ".")
  const pagesAt = args.indexOf("--pages")
  if (pagesAt !== -1) {
    const outDir = args[pagesAt + 1]
    if (outDir === undefined || outDir.startsWith("--")) {
      process.stderr.write(
        "--pages needs a folder: node scripts/render-error-catalog.mjs --pages docs\n",
      )
      process.exit(2)
    }
    const written = writeErrorPages({ root, outDir: path.resolve(outDir) })
    const catalog = JSON.parse(readFileSync(path.join(root, CATALOG), "utf8"))
    const problems = verifyErrorPages({ catalog, outDir: path.resolve(outDir) })
    for (const problem of problems) process.stderr.write(`${problem}\n`)
    process.stdout.write(
      `wrote ${String(written.length)} error pages under ${path.join(outDir, PAGES_DIR)}\n`,
    )
    process.exit(problems.length === 0 ? 0 : 1)
  }
  const check = args.includes("--check")
  const { stale } = renderErrorCatalog({ root, check })
  if (stale) {
    process.stderr.write(`${PAGE} is out of date. Run: node scripts/render-error-catalog.mjs\n`)
    process.exitCode = 1
  }
}
