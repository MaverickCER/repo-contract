// Mutation leaves out, by path, only the suites that read this repository's own committed tree, which Stryker's
// sandbox copy does not hold (vitest.mutation.config.ts). The list cannot grow, shrink or point at a moved file
// without this failing, and Stryker must actually use that config.
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import mutationConfig, { OUTSIDE_SANDBOX_SUITES } from "../../../vitest.mutation.config.ts"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")

// Each reads the real tree: knip over the repository, the preset-command and network scans of src/ and bin/, the
// suppression registry against the real source, and the API site's page list from `git ls-files` (the sandbox sits in
// the git-ignored .stryker-tmp/, so git lists nothing there), and docs/errors.md against src/errors.ts read as text (the
// sandbox holds that file instrumented). Adding a suite here needs the same reason.
const EXPECTED = [
  "test/integration/dead-code/check.integration.test.ts",
  "test/integration/preset-commands/scan.integration.test.ts",
  "test/integration/security-network/scan.integration.test.ts",
  "test/integration/suppression-governance/real-source.integration.test.ts",
  "test/unit/docs/error-catalog-current.test.ts",
  "test/unit/docs/project-documents.test.ts",
]

describe("the suites mutation leaves out", () => {
  it("are exactly the six that read this repository's own tree", () => {
    const listed = [...OUTSIDE_SANDBOX_SUITES].sort()
    const extra = listed.filter((file) => !EXPECTED.includes(file))
    const absent = EXPECTED.filter((file) => !listed.includes(file))
    expect(
      [
        ...extra.map((file) => `listed, not expected: ${file}`),
        ...absent.map((file) => `expected, not listed: ${file}`),
      ],
      `The suites mutation leaves out differ from the six:\n${[...extra, ...absent].join("\n")}`,
    ).toEqual([])
  })

  it("each exist", () => {
    const missing = OUTSIDE_SANDBOX_SUITES.filter((file) => !existsSync(path.join(root, file)))
    expect(missing, `listed but missing:\n${missing.join("\n")}`).toEqual([])
  })

  it("are what the mutation config excludes, and Stryker runs that config", () => {
    const test: unknown = Reflect.get(mutationConfig, "test")
    const exclude: unknown =
      typeof test === "object" && test !== null ? Reflect.get(test, "exclude") : undefined
    expect(exclude).toEqual(expect.arrayContaining(EXPECTED))
    const stryker = readFileSync(path.join(root, "stryker.config.mjs"), "utf8")
    expect(stryker).toContain('vitest: { configFile: "vitest.mutation.config.ts" }')
  })
})
