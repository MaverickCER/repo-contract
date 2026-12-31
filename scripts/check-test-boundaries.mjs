// Static, permanent guardrail that each Vitest verification category's
// execution boundary is mutually exclusive. It never executes the
// test suite or spawns Vitest to discover this. It only walks the
// filesystem and reads each category's vitest.<name>.config.ts as text.
//
// Two checks:
//   1. Every *.test.ts file under test/ belongs to exactly one of the four
//      categories, by the directories each category owns.
//   2. Each category's vitest config `include` array only references that
//      category's directories.
//
// `unit` also owns two folders the fleet shares between packages: test/helpers (each shared helper
// sits beside its own test) and test/meta (meta tests copied byte for byte from the fleet reference,
// such as skip-list.test.ts). Keeping their fleet paths lets each copy be diffed against its reference.
//
// Invoked by scripts/check-architecture.mjs as a second, clearly separate
// section of the `architecture` check's evidence. Test-category boundaries
// are not architecture in the production-dependency-graph sense. They live
// there because both are cheap, static, no-execution checks about the shape
// of the repository.

import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { getIsMain } from "./is-main.mjs"

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const CATEGORY_DIRS = {
  unit: ["test/unit", "test/helpers", "test/meta"],
  integration: ["test/integration"],
  property: ["test/property"],
  e2e: ["test/e2e"],
}

/**
 * @param {readonly string[]} dirs - a category's directories.
 * @returns {string} them for a message: `a/`, `a/ or b/`, `a/, b/ or c/`.
 */
function describeDirs(dirs) {
  const named = dirs.map((dir) => `${dir}/`)
  return named.length === 1 ? named[0] : `${named.slice(0, -1).join(", ")} or ${named.at(-1)}`
}

function walkTestFiles(root) {
  const testRoot = path.join(root, "test")
  const entries = readdirSync(testRoot, { recursive: true, withFileTypes: true })
  const files = []

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".test.ts")) continue

    // `entry.parentPath` (Node >=20.12) falls back to `entry.path` on older
    // Node 20.x patch releases where only the deprecated alias exists.
    const parentPath = entry.parentPath ?? entry.path
    const absolute = path.join(parentPath, entry.name)

    files.push(path.relative(root, absolute).split(path.sep).join("/"))
  }

  return files
}

function checkFileOwnership(files) {
  const violations = []

  for (const file of files) {
    const owners = Object.entries(CATEGORY_DIRS).filter(([, dirs]) =>
      dirs.some((dir) => file.startsWith(`${dir}/`)),
    )

    if (owners.length !== 1) {
      violations.push(
        `${file} belongs to ${owners.length} category director${owners.length === 1 ? "y" : "ies"} (expected exactly 1): ${owners.map(([name]) => name).join(", ") || "none"}`,
      )
    }
  }

  return violations
}

function checkConfigIncludes(root) {
  const violations = []

  for (const [name, dirs] of Object.entries(CATEGORY_DIRS)) {
    const configPath = path.join(root, `vitest.${name}.config.ts`)
    const text = readFileSync(configPath, "utf8")
    const match = /include:\s*\[([^\]]*)\]/.exec(text)

    if (!match) {
      violations.push(`vitest.${name}.config.ts has no readable "include" array`)
      continue
    }

    const patterns = [...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1])

    if (patterns.length === 0) {
      violations.push(`vitest.${name}.config.ts's "include" array is empty`)
      continue
    }

    for (const pattern of patterns) {
      // A `..` segment lets a pattern that *starts* with `${dir}/` still climb
      // back out (`test/unit/../integration/**`), so reject traversal outright.
      const escapesViaTraversal = pattern.split("/").includes("..")
      if (escapesViaTraversal || !dirs.some((dir) => pattern.startsWith(`${dir}/`))) {
        violations.push(
          `vitest.${name}.config.ts's "include" pattern "${pattern}" does not stay within ${describeDirs(dirs)}`,
        )
      }
    }
  }

  return violations
}

export function checkTestBoundaries(root = DEFAULT_ROOT) {
  try {
    const files = walkTestFiles(root)
    const violations = [...checkFileOwnership(files), ...checkConfigIncludes(root)]

    return {
      ok: true,
      filesScanned: files.length,
      violations,
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

if (getIsMain(import.meta.url)) {
  const result = checkTestBoundaries()

  if (!result.ok) {
    console.error(`[check-test-boundaries] ERROR: ${result.error}`)
    process.exitCode = 1
  } else {
    console.log(`[check-test-boundaries] scanned ${String(result.filesScanned)} test file(s)`)

    for (const violation of result.violations) {
      console.error(`[check-test-boundaries] VIOLATION: ${violation}`)
    }

    process.exitCode = result.violations.length > 0 ? 1 : 0
  }
}
