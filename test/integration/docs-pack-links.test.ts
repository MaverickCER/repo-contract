import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { listPublishedFiles } from "../helpers/published-files.js"

/**
 * The README and every document it links to are read from `node_modules`, from the published tarball and
 * from offline mirrors, where the repository does not exist. A relative link therefore only works when its
 * target is itself in the published package. A link to anything that is not published (source, tests,
 * examples, workflows) must be an absolute URL.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

/** The link target with percent-encoding decoded, or `undefined` when the encoding is malformed. */
function decodeTarget(target: string): string | undefined {
  try {
    return decodeURI(target)
  } catch {
    return undefined
  }
}

const LINK = /\]\(([^)\s]+)(?:\s+"[^"]*")?\)|^ {0,3}\[[^\]]+\]:\s*(\S+)/g

/**
 * CommonMark code spans: a run of backticks opens one, and the next run of the same length closes
 * it. Markdown makes no link inside a span, so each span is blanked to spaces of the same length.
 * A run with no matching closer stays as text.
 * @param text - One line of Markdown.
 * @returns The line with every code span blanked.
 */
function withoutCodeSpans(text: string): string {
  let out = ""
  let index = 0
  while (index < text.length) {
    if (text[index] !== "`") {
      out += text.charAt(index)
      index += 1
      continue
    }
    let run = 0
    while (text[index + run] === "`") run += 1
    let close = -1
    for (let at = index + run; at < text.length;) {
      if (text[at] !== "`") {
        at += 1
        continue
      }
      let length = 0
      while (text[at + length] === "`") length += 1
      if (length === run) {
        close = at
        break
      }
      at += length
    }
    if (close === -1) {
      out += text.slice(index, index + run)
      index += run
      continue
    }
    out += " ".repeat(close + run - index)
    index = close + run
  }
  return out
}

/** Relative link targets (anchor stripped) with the 1-based line they appear on; code fences and code spans are skipped. */
function relativeLinks(markdown: string): { line: number; target: string }[] {
  const links: { line: number; target: string }[] = []
  // CommonMark: a fence opens with three or more backticks or tildes and closes only with the same
  // character, at least as many of them, and nothing else on the line.
  let fence: { char: string; length: number } | undefined
  for (const [index, text] of markdown.split("\n").entries()) {
    const [, opener = "", info = ""] = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(text) ?? []
    if (fence !== undefined) {
      const closes =
        opener !== "" &&
        opener.startsWith(fence.char) &&
        opener.length >= fence.length &&
        info.trim() === ""
      if (closes) fence = undefined
      continue
    }
    if (opener !== "") {
      fence = { char: opener.slice(0, 1), length: opener.length }
      continue
    }
    for (const match of withoutCodeSpans(text).matchAll(LINK)) {
      const target = (match[1] ?? match[2] ?? "").split("#")[0] ?? ""
      if (target === "" || /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//")) continue
      links.push({ line: index + 1, target })
    }
  }
  return links
}

describe("decodeTarget", () => {
  it("decodes valid percent-encoding and refuses a malformed sequence", () => {
    expect(decodeTarget("./a%20b.md")).toBe("./a b.md")
    expect(decodeTarget("./%E0%A4%A.md")).toBeUndefined()
  })
})

describe("relativeLinks", () => {
  it("skips links inside backtick and tilde fences, honouring the opening length", () => {
    const markdown = [
      "[a](./a.md)",
      "````md",
      "```",
      "[inner](./inner.md)",
      "```",
      "[still inside](./inside.md)",
      "````",
      "~~~",
      "[tilde](./tilde.md)",
      "~~~",
      "[b](./b.md)",
    ].join("\n")
    expect(relativeLinks(markdown)).toEqual([
      { line: 1, target: "./a.md" },
      { line: 11, target: "./b.md" },
    ])
  })
  it("does not close a fence on a different character or on a line with text after the marker", () => {
    const markdown = ["```", "~~~", "``` text", "[x](./x.md)", "```", "[y](./y.md)"].join("\n")
    expect(relativeLinks(markdown)).toEqual([{ line: 6, target: "./y.md" }])
  })
  it("reads reference definitions indented by up to three spaces, but not four", () => {
    expect(relativeLinks("  [details]: ./missing.md")).toEqual([
      { line: 1, target: "./missing.md" },
    ])
    expect(relativeLinks("    [code]: ./code.md")).toEqual([])
  })
  it("reads no link inside a code span, and still reads one beside it", () => {
    expect(relativeLinks("`[\"'](./chunk.js)` and [real](./real.md)")).toEqual([
      { line: 1, target: "./real.md" },
    ])
    expect(relativeLinks("``a ` [x](./in.md)`` [y](./out.md)")).toEqual([
      { line: 1, target: "./out.md" },
    ])
    // A backtick run with no closing run of the same length is plain text, not a span.
    expect(relativeLinks("` [z](./z.md)")).toEqual([{ line: 1, target: "./z.md" }])
  })
})

describe("published documentation links", () => {
  const published = listPublishedFiles(root)
  const documents = published.filter((file) => file.endsWith(".md"))

  it("publishes a meaningful number of documents", () => {
    expect(documents).toContain("README.md")
    expect(documents.length).toBeGreaterThan(20)
  })

  // An agent working in a consumer project reads the skill from node_modules, not from GitHub.
  it("publishes the agent skill and its references", () => {
    expect(documents).toContain("skills/repo-contract/SKILL.md")
    expect(documents).toContain("skills/repo-contract/references/api.md")
  })

  it("publishes Markdown only from the folders meant to ship documentation", () => {
    const unexpected = documents.filter(
      (file) =>
        !file.startsWith("node_modules/") &&
        !/^(?:[^/]+\.md|docs\/(?:concepts|errors)\.md|(?:specs|skills|benchmarks|examples|docs\/(?:api-report|compare|migrations|recipes))\/.+\.md)$/.test(
          file,
        ),
    )
    expect(
      unexpected,
      "Markdown outside the documentation folders, such as a generated file",
    ).toEqual([])
  })

  it("only links, by relative path, to files that are published", () => {
    const offenders: string[] = []
    for (const file of documents) {
      for (const { line, target } of relativeLinks(readFileSync(path.join(root, file), "utf8"))) {
        const decoded = decodeTarget(target)
        if (decoded === undefined) {
          offenders.push(`${file}:${String(line)}: ${target} (malformed percent-encoding)`)
          continue
        }
        const resolved = path.posix
          .normalize(path.posix.join(path.posix.dirname(file), decoded))
          .replace(/\/$/, "")
        const found =
          published.includes(resolved) ||
          published.some((entry) => entry.startsWith(`${resolved}/`))
        if (!found) offenders.push(`${file}:${String(line)}: ${target}`)
      }
    }
    expect(
      offenders,
      "relative links to unpublished files; publish the target or use an absolute URL",
    ).toEqual([])
  })
})
