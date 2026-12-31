/**
 * Renders `docs/llms.txt` (the llmstxt.org format) from what the repository already says about itself, so the
 * file cannot drift: the title and summary from `docs/site.json`, one link per `##` section of GUIDE.md, the agent
 * skill, the schemas and the error catalog. The site publishes `docs/`, so the file is served beside `robots.txt`.
 *
 *   node scripts/render-llms-txt.mjs                 write docs/llms.txt
 *   node scripts/render-llms-txt.mjs --check         exit 1 when docs/llms.txt is not current
 *   node scripts/render-llms-txt.mjs --root <dir>    the repository root (default: the folder above scripts/)
 */
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createSlug } from "./asvs-guard.mjs"
import { getIsMain } from "./is-main.mjs"

const PAGE = "docs/llms.txt"
const BLOB = "https://github.com/MaverickCER/repo-contract/blob/main/"
const RAW = "https://raw.githubusercontent.com/MaverickCER/repo-contract/main/"

/** The text of each `## ` heading in a Markdown text, outside fenced code. */
export function listSectionHeadings(markdown) {
  const headings = []
  let fenced = false
  for (const line of markdown.split("\n")) {
    if (/^(?:```|~~~)/.test(line)) fenced = !fenced
    else if (!fenced && line.startsWith("## ")) headings.push(line.slice(3).trim())
  }
  return headings
}

/** The llms.txt text for a site description and the Guide's section headings. */
export function renderLlmsTxt({ title, description, headings }) {
  const name = title.split(":")[0]?.trim() ?? title
  const link = (label, url, note) => `- [${label}](${url})${note === undefined ? "" : `: ${note}`}`
  return [
    `# ${name}`,
    "",
    `> ${description}`,
    "",
    "Run the contract with `npm run --silent contract -- --json` for the evidence and verdict as JSON. Each `fail`",
    "and `warn` in `verdict.checks` has a rationale, and a preset's `fail` also names a next step in `fix`.",
    "",
    "## Start",
    "",
    link("README", `${RAW}README.md`, "what it is, how to install it and where it fits"),
    link("Guide", `${RAW}GUIDE.md`, "the whole manual as one Markdown file"),
    link(
      "Agent skill",
      `${RAW}skills/repo-contract/SKILL.md`,
      "how an agent writes checks and reads a verdict",
    ),
    link(
      "API summary",
      `${RAW}skills/repo-contract/references/api.md`,
      "every export with its signature",
    ),
    "",
    "## Guide sections",
    "",
    ...headings.map((heading) =>
      link(heading.replaceAll("`", ""), `${BLOB}GUIDE.md#${createSlug(heading)}`),
    ),
    "",
    "## Documents and errors",
    "",
    link(
      "Evidence schema",
      `${RAW}schemas/evidence.schema.json`,
      "JSON Schema for the evidence document",
    ),
    link(
      "Verdict schema",
      `${RAW}schemas/verdict.schema.json`,
      "JSON Schema for the verdict document",
    ),
    link(
      "Error codes",
      `${RAW}docs/errors.md`,
      "every error `code`, what causes it and what to do",
    ),
    "",
  ].join("\n")
}

/** Writes `docs/llms.txt`, or with `check` says whether it is current. */
export function writeLlmsTxt({ root, check = false }) {
  const site = JSON.parse(readFileSync(path.join(root, "docs/site.json"), "utf8"))
  const headings = listSectionHeadings(readFileSync(path.join(root, "GUIDE.md"), "utf8"))
  const text = renderLlmsTxt({ title: site.title, description: site.description, headings })
  const page = path.join(root, PAGE)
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

if (getIsMain(import.meta.url)) {
  const args = process.argv.slice(2)
  const rootAt = args.indexOf("--root")
  const root =
    rootAt === -1
      ? path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
      : path.resolve(args[rootAt + 1] ?? ".")
  const { stale } = writeLlmsTxt({ root, check: args.includes("--check") })
  if (stale) {
    process.stderr.write(`${PAGE} is out of date. Run: node scripts/render-llms-txt.mjs\n`)
    process.exitCode = 1
  }
}
