// `repo-contract editorconfig`: the scan behind the editorconfig preset. The preset runs this command
// rather than a `node -e` script, so the library holds no code that reaches a child process or the
// environment. bin/repo-contract.mjs, the only entry that may, injects `cp`; this scan uses only its
// `execFileSync`, to list files with git. It prints one JSON report on stdout; the preset's policy
// judges it.

import { readRegularNoFollow } from "../no-follow.mjs"
import path from "node:path"
import { createRequire } from "node:module"
import { pathGlobMatches } from "./glob.mjs"
import { getHasPath } from "../fs-present.mjs"

export const EDITORCONFIG_SCAN_USAGE = `Usage: repo-contract editorconfig <options-json>

Check every tracked file against .editorconfig with your project's editorconfig package, for the
editorconfig check. The check runs this command with its options; you do not need to run it
yourself.

Options:
  -h, --help     Show this help
  -V, --version  Print the version`

/**
 * Runs the scan.
 * @param {{ args: readonly string[], cp: { execFileSync: Function }, cwd: string, stdout: (text: string) => void }} input
 *   - The arguments after the command name, the child-process function and the working directory, injected.
 */
/**
 * Whether a space-indented line is indented in whole `size` steps, as editorconfig-checker's
 * `^( {size})*( \* ?|[^ \t]|$)` pattern decides: the leading spaces are a multiple of `size` and no
 * tab follows, or one space more and a block comment's `*`.
 * @param {string} body - The line without its line break.
 * @param {number} size - The indent_size.
 * @returns {boolean} Whether the indent is whole steps.
 */
function wholeSteps(body, size) {
  const spaces = /^ */.exec(body)[0].length
  const rest = spaces % size
  const next = body[spaces]
  return (rest === 0 && next !== "\t") || (rest === 1 && next === "*")
}

export function scanEditorconfig({ args, cp, cwd, stdout }) {
  const { execFileSync } = cp
  const options = JSON.parse(args[0])
  const findings = []
  function report(summary) {
    stdout(JSON.stringify({ findings, summary }))
  }
  let core
  try {
    core = createRequire(path.join(cwd, "package.json"))("editorconfig")
  } catch {
    findings.push(
      "The editorconfig package is not installed. Run: npm install --save-dev editorconfig",
    )
  }
  if (core !== undefined) {
    let listed = []
    try {
      listed = execFileSync(
        "git",
        ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...options.paths],
        { encoding: "utf8", maxBuffer: 1 << 30 },
      )
        .split("\0")
        .filter(Boolean)
    } catch {
      findings.push(
        "git ls-files failed, so no file was checked. Run the check inside a git repository.",
      )
    }
    const cache = new Map()
    const decoder = new TextDecoder("utf-8", { fatal: true })
    // What a file's bytes say about its encoding, without guessing: a byte order mark, else valid UTF-8 (7-bit is
    // "ascii"), else "8-bit", which editorconfig-checker counts as latin1. A UTF-16 file without a byte order mark holds
    // NUL bytes; the loop reads it as the UTF-16 its charset names.
    function encodingOf(bytes) {
      const starts = (...marks) => marks.every((mark, index) => bytes[index] === mark)
      if (starts(0xef, 0xbb, 0xbf)) return "utf-8-bom"
      if (starts(0xff, 0xfe, 0x00, 0x00)) return "utf-32le"
      if (starts(0x00, 0x00, 0xfe, 0xff)) return "utf-32be"
      if (starts(0xff, 0xfe)) return "utf-16le"
      if (starts(0xfe, 0xff)) return "utf-16be"
      try {
        decoder.decode(bytes)
      } catch {
        return "8-bit"
      }
      return bytes.some((byte) => byte >= 0x80) ? "utf-8" : "ascii"
    }
    const FOUND_NAMES = {
      "utf-8-bom": "UTF-8 with a byte order mark",
      "utf-32le": "UTF-32LE",
      "utf-32be": "UTF-32BE",
      "utf-16le": "UTF-16LE",
      "utf-16be": "UTF-16BE",
      "8-bit": "not valid UTF-8",
      "utf-8": "UTF-8 with non-ASCII text",
      ascii: "ASCII",
      "utf-16le-unmarked": "UTF-16LE",
      "utf-16be-unmarked": "UTF-16BE",
    }
    // editorconfig-checker's CharsetsMatch: ASCII is UTF-8, and latin1 accepts ASCII and any 8-bit text, but not
    // UTF-8 with non-ASCII text.
    function charsetMatches(wanted, found) {
      switch (wanted) {
        case "utf-8":
          return found === "utf-8" || found === "ascii"
        case "utf-8-bom":
          return found === "utf-8-bom"
        case "latin1":
          return found === "ascii" || found === "8-bit"
        // Text without a NUL byte or a byte order mark is not UTF-16, as editorconfig-checker's detector also finds;
        // "8-bit" text could be either, so it is not judged.
        case "utf-16le":
        case "utf-16be":
          return found === wanted || found === wanted + "-unmarked" || found === "8-bit"
        default:
          return true
      }
    }
    function decodedText(bytes, found) {
      if (found.startsWith("utf-32")) return undefined
      if (found === "utf-16le" || found === "utf-16be")
        return new TextDecoder(found).decode(bytes.subarray(2))
      if (found.endsWith("-unmarked"))
        return new TextDecoder(found.slice(0, -"-unmarked".length)).decode(bytes)
      if (found === "8-bit") return bytes.toString("latin1")
      return bytes.toString("utf8").replace(/^\uFEFF/, "")
    }
    let checked = 0
    const excluded = [
      ...(options.ignoreDefaults ? [] : options.defaultExcludes),
      ...options.exclude,
    ]
    for (const file of [...new Set(listed)].sort()) {
      if (excluded.some((glob) => pathGlobMatches(file, glob))) continue
      // A link could point outside the repository, and a deleted tracked file has nothing to read. The open itself
      // refuses a link and the bytes come through that handle, so a link swapped in after the listing is never read.
      const opened = readRegularNoFollow(file)
      if (opened.kind !== "file") continue
      const bytes = opened.bytes
      const props = core.parseSync(path.resolve(file), { cache, unset: true })
      let found = encodingOf(bytes)
      // A NUL byte in the first 8000 bytes marks a binary file, as git decides, unless a UTF-16 or UTF-32 byte order
      // mark, or a charset of utf-16be or utf-16le, says the NULs are text.
      if (
        bytes.subarray(0, 8000).includes(0) &&
        !found.startsWith("utf-16") &&
        !found.startsWith("utf-32")
      ) {
        if (props.charset !== "utf-16le" && props.charset !== "utf-16be") continue
        found = props.charset + "-unmarked"
      }
      const text = decodedText(bytes, found)
      if (/^[^\r\n]*editorconfig-checker-disable-file/.test(text ?? "")) continue
      checked += 1
      if (typeof props.charset === "string" && !charsetMatches(props.charset, found)) {
        findings.push(file + ": is " + FOUND_NAMES[found] + "; charset is " + props.charset + ".")
      }
      // A UTF-32 file is judged on its charset alone: Node has no UTF-32 decoder.
      if (text === undefined) continue
      const endsWithNewline = /[\r\n]$/.test(text)
      if (props.insert_final_newline === true && text !== "" && !endsWithNewline)
        findings.push(file + ": has no final newline; insert_final_newline is true.")
      if (props.insert_final_newline === false && endsWithNewline)
        findings.push(file + ": ends with a newline; insert_final_newline is false.")
      const lines = []
      const pattern = /([^\r\n]*)(\r\n|\n|\r|$)/g
      for (
        let match = pattern.exec(text);
        match !== null && match.index < text.length;
        match = pattern.exec(text)
      ) {
        lines.push({ body: match[1], end: match[2] })
      }
      // The same inline directives editorconfig-checker reads: a line, the next line, or a block until enable.
      let blocked = false
      let skipNext = false
      for (const line of lines) {
        const body = line.body
        line.skip = blocked || skipNext || body.includes("editorconfig-checker-disable-line")
        skipNext = body.includes("editorconfig-checker-disable-next-line")
        if (/editorconfig-checker-disable(?![-\w])/.test(body)) blocked = true
        if (/editorconfig-checker-enable(?![-\w])/.test(body)) {
          blocked = false
          line.skip = true
        }
        if (blocked) line.skip = true
      }
      const breaks = {
        lf: (end) => end === "\r\n" || end === "\r",
        crlf: (end) => end === "\n" || end === "\r",
        cr: (end) => end === "\n" || end === "\r\n",
      }
      const endNames = { "\r\n": "CRLF", "\n": "LF", "\r": "CR" }
      const width = typeof props.max_line_length === "number" ? props.max_line_length : undefined
      const countsCharacters = props.charset === "utf-8" || props.charset === "utf-8-bom"
      const lengthOf = (body) =>
        countsCharacters ? [...body].length : Buffer.byteLength(body, "utf8")
      const rules = [
        breaks[props.end_of_line] && {
          test: (line) => breaks[props.end_of_line](line.end),
          say: (line) =>
            "ends in " + endNames[line.end] + "; end_of_line is " + props.end_of_line + ".",
        },
        props.trim_trailing_whitespace === true && {
          test: (line) => /[ \t]$/.test(line.body),
          say: () => "ends in whitespace; trim_trailing_whitespace is true.",
        },
        // editorconfig-checker's own patterns. With spaces, a tab may not follow them; with tabs, only " *" (a block
        // comment's star line) may follow them. Its indent_size check runs only on a line the style check passed.
        props.indent_style === "space" && {
          test: (line) => !/^( )*([^ \t]|$)/.test(line.body),
          say: () => "is indented with a tab; indent_style is space.",
        },
        props.indent_style === "tab" && {
          test: (line) => !/^(\t)*( \* ?|[^ \t]|$)/.test(line.body),
          say: () => "is indented with spaces; indent_style is tab.",
        },
        props.indent_style === "space" &&
          typeof props.indent_size === "number" &&
          props.indent_size > 0 && {
            test: (line) =>
              /^( )*([^ \t]|$)/.test(line.body) && !wholeSteps(line.body, props.indent_size),
            say: (line) =>
              "is indented " +
              /^ */.exec(line.body)[0].length +
              " spaces; indent_size is " +
              props.indent_size +
              ".",
          },
        // As editorconfig-checker counts: characters when charset is utf-8 or utf-8-bom, else UTF-8 bytes.
        width !== undefined && {
          test: (line) => lengthOf(line.body) > width,
          say: (line) =>
            "is " +
            lengthOf(line.body) +
            (countsCharacters ? " characters" : " bytes") +
            "; max_line_length is " +
            width +
            ".",
        },
      ].filter(Boolean)
      for (const rule of rules) {
        const hits = []
        lines.forEach((line, index) => {
          if (!line.skip && rule.test(line)) hits.push(index)
        })
        if (hits.length === 0) continue
        const more = hits.length > 1 ? " (" + (hits.length - 1) + " more line(s))" : ""
        findings.push(
          file + ":" + (hits[0] + 1) + ": " + rule.say(lines[hits[0]]).replace(/\.$/, more + "."),
        )
      }
    }
    if (!getHasPath(".editorconfig"))
      findings.push("There is no .editorconfig at the repository root, so no rule applies.")
    findings.sort()
    report(checked + " file(s) follow .editorconfig.")
  } else {
    report("No file was checked.")
  }
}
