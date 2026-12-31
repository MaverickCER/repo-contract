// Entry point for repo-contract's `lint` check (see repo-contract.config.ts).
// Runs two independent static-analysis tools against the same source tree
// and combines their evidence into one JSON object:
//   - eslint: this repository's full, configured rule set (eslint.config.js).
//   - oxlint: oxc's Rust-based linter, a pinned devDependency (see
//     package.json) invoked via its bin. It is a second, independent
//     opinion using a different rule engine, not a replacement for ESLint's
//     project-specific config.
// Both auto-fix (`--fix`) before reporting; each tool reports only its
// unfixed issues. Prints combined JSON evidence to stdout for the `lint`
// check's `output: { format: "json" }` to parse; everything else goes to
// stderr.
//
// Report-only: lint findings from either tool never fail this script's
// process. That judgment belongs to the `lint` check's policy,
// which reads this same JSON evidence. Only a tool-infrastructure
// failure (a tool crashing or producing unparseable output) fails it.

import spawn from "cross-spawn"

function runJsonTool(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "inherit"] })

    let stdout = ""
    // Decode once on the stream, not per-chunk: a multi-byte UTF-8 sequence
    // split across two `data` chunks would otherwise be mangled by each
    // `chunk.toString()`.
    child.stdout.setEncoding("utf8")
    child.stdout.on("data", (chunk) => {
      stdout += chunk
    })

    child.once("error", (error) => {
      resolve({ ok: false, error: error.message })
    })
    child.once("close", () => {
      try {
        resolve({ ok: true, value: JSON.parse(stdout) })
      } catch (error) {
        resolve({ ok: false, error: `${command} did not produce valid JSON: ${error.message}` })
      }
    })
  })
}

// Sequential, NOT Promise.all: both tools run with `--fix`, so both hold write ownership of the
// same working tree. Run concurrently, one rewrites a file while the other is mid-read of it.
// ESLint then aborts without emitting any JSON, and the check reports "eslint did not produce
// valid JSON: Unexpected end of JSON input". The race is timing-dependent: it fails CI at random.
// Serializing the two fixers removes the race entirely. The extra few seconds is not worth the
// nondeterminism. The test in test/integration/lint/no-concurrent-fixers.test.ts guards this
// ordering.
const eslint = await runJsonTool("eslint", [".", "--format", "json", "--fix"])
const oxlint = await runJsonTool("oxlint", [
  "--format",
  "json",
  "--fix",
  "--ignore-pattern=test/e2e/*/fixtures",
  // The examples/ tree is a self-contained demonstration workspace with its own
  // toolchain (see examples/README.md and eslint.config.js's `ignores`).
  // It is not this package's source, and is never linted here.
  "--ignore-pattern=examples",
  // Copied fleet tools, each pinned by sha in a test: a fix here would break the pin. The same files are
  // in eslint.config.js's `ignores`.
  "--ignore-pattern=scripts/asvs-*",
  "--ignore-pattern=test/helpers/polluted-prototype.ts",
  "--ignore-pattern=test/helpers/prototype-writes.ts",
  "--ignore-pattern=test/support/naming/check-verb-first.mjs",
  "--ignore-pattern=test/support/peer-floors.cjs",
  "--ignore-pattern=test/support/pollution-sites.cjs",
  ".",
])

process.stdout.write(JSON.stringify({ eslint, oxlint }))

process.exitCode = eslint.ok && oxlint.ok ? 0 : 1
