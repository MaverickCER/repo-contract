import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"
import { CONFIG_LINES } from "../../helpers/generated-config-lines.js"
import {
  buildConfigTemplate,
  buildTierConfigTemplate,
  CONTRACT_RUNNER_TEMPLATE,
  spreadTierOf,
  tierInitHeadline,
} from "../../../bin/templates.mjs"

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..")

/**
 * Extracts the fenced ```ts code block in GUIDE.md that contains `marker` as its first line:
 * the single source of truth this test pins CONTRACT_RUNNER_TEMPLATE against, so the generated
 * runner and GUIDE.md's documented runner example can never silently drift apart.
 */
function extractFencedBlock(documentText: string, marker: string): string {
  const markerIndex = documentText.indexOf(marker)
  if (markerIndex === -1) {
    throw new Error(`GUIDE.md does not contain the expected marker: ${marker}`)
  }
  const fenceStart = documentText.lastIndexOf("```ts", markerIndex)
  const contentStart = documentText.indexOf("\n", fenceStart) + 1
  const fenceEnd = documentText.indexOf("\n```", contentStart)
  return documentText.slice(contentStart, fenceEnd + 1)
}

describe("CONTRACT_RUNNER_TEMPLATE", () => {
  it("matches GUIDE.md's runner fenced code block for scripts/contract.mjs byte-for-byte", () => {
    const guide = readFileSync(path.join(repoRoot, "GUIDE.md"), "utf8")
    const block = extractFencedBlock(guide, "// scripts/contract.mjs")
    expect(block).toBe(CONTRACT_RUNNER_TEMPLATE)
  })

  it("defuses a rationale line that would start a workflow command when it prints grouped", () => {
    const defuse = 'result.rationale.replace(/^(\\s*)::/gm, "$1: :")'
    expect(CONTRACT_RUNNER_TEMPLATE).toContain(defuse)
    const text = "ok\n::add-mask::x\n  ::stop-commands::y\nkeep :: inside"
    expect(text.replace(/^(\s*)::/gm, "$1: :")).toBe(
      "ok\n: :add-mask::x\n  : :stop-commands::y\nkeep :: inside",
    )
  })

  it("passes the working directory as root, so annotations land on the diff", () => {
    expect(CONTRACT_RUNNER_TEMPLATE).toContain("renderReport(run, name, { location, root })")
  })
})

describe("buildConfigTemplate", () => {
  it("imports each detected preset's factory and keeps the preset id as the check id", () => {
    const content = buildConfigTemplate(["typecheck", "securityDeps"], CONFIG_LINES)
    expect(content).toContain(
      'import { createTypecheckCheck, createSecurityDepsCheck } from "repo-contract/presets"',
    )
    expect(content).toContain("    typecheck: createTypecheckCheck(),")
    expect(content).toContain("    securityDeps: createSecurityDepsCheck(),")
  })

  it("puts each check on its own line", () => {
    const content = buildConfigTemplate(["typecheck", "lint", "securityDeps"], CONFIG_LINES)
    expect(content).toContain(
      "  checks: {\n    typecheck: createTypecheckCheck(),\n    lint: createLintCheck(),\n    securityDeps: createSecurityDepsCheck(),\n  },\n",
    )
  })

  it("calls every preset's factory, never spreading or naming it bare", () => {
    const content = buildConfigTemplate(["arethetypeswrong", "e2e", "format"], CONFIG_LINES)
    expect(content).toContain("    arethetypeswrong: createArethetypeswrongCheck(),")
    expect(content).toContain("    e2e: createE2eCheck(),")
    expect(content).toContain("    format: createFormatCheck(),")
    expect(content).not.toMatch(/^ {4}\w+,$/m)
  })

  it("produces content that never spells the ambient-capability scanner's forbidden substrings verbatim as its own bin/templates.mjs source, only as this function's runtime output", () => {
    // This test only proves the *output* is correct: the source-level constant-splitting that
    // keeps bin/templates.mjs itself scanner-clean is covered by
    // the `AmbientCapabilities` check directly, not by unit tests of its output.
    const content = buildConfigTemplate(["securityDeps"], CONFIG_LINES)
    expect(content).toContain('import { spawn } from "node:child_process"')
    expect(content).toContain("env: withholdStepFiles(process.env),")
  })
})

describe("buildTierConfigTemplate", () => {
  it.each(["basic", "app", "library", "strict"] as const)(
    "spreads the %s tier's factory from repo-contract/tiers into defineRepoContract",
    (tier) => {
      const content = buildTierConfigTemplate(tier, CONFIG_LINES)
      const factory = `create${tier.charAt(0).toUpperCase()}${tier.slice(1)}Tier`
      expect(content).toContain(`import { ${factory} } from "repo-contract/tiers"`)
      expect(content).toContain(
        'import { defineRepoContract, withholdStepFiles } from "repo-contract"',
      )
      expect(content).toMatch(new RegExp(`^ {2}\\.\\.\\.${factory}\\(\\),$`, "m"))
      expect(content).toContain(`repo-contract init --preset ${tier}`)
      expect(content).toContain("repo-contract explain")
      expect(content).not.toContain("repo-contract/presets")
    },
  )

  it("supplies spawn and the environment, as the flat config does", () => {
    const content = buildTierConfigTemplate("app", CONFIG_LINES)
    expect(content).toContain('import { spawn } from "node:child_process"')
    expect(content).toContain("env: withholdStepFiles(process.env),")
  })

  it("throws a RangeError for a name that is not a tier", () => {
    expect(() => buildTierConfigTemplate("fleet" as never, CONFIG_LINES)).toThrow(RangeError)
    expect(() => buildTierConfigTemplate("fleet" as never, CONFIG_LINES)).toThrow(
      "basic, app, library, strict",
    )
  })
})

describe("spreadTierOf", () => {
  it.each(["basic", "app", "library", "strict"] as const)(
    "reads %s from the config init --preset writes",
    (tier) => {
      expect(spreadTierOf(buildTierConfigTemplate(tier, CONFIG_LINES))).toBe(tier)
    },
  )

  it("reads a spread with options and spaces", () => {
    expect(spreadTierOf("  ... createStrictTier ({ Typecheck: false }),")).toBe("strict")
    expect(spreadTierOf("...createAppTier(),\n...createStrictTier(),")).toBe("app")
    expect(spreadTierOf("...ownChecks(),\n...createStrictTier(),")).toBe("strict")
  })

  it("finds no tier in a flat config, a call without a spread or a longer name", () => {
    expect(spreadTierOf(buildConfigTemplate(["securityDeps"], CONFIG_LINES))).toBeUndefined()
    expect(spreadTierOf("// mine\n")).toBeUndefined()
    expect(spreadTierOf("createStrictTier({ Typecheck: false })")).toBeUndefined()
    expect(
      spreadTierOf("...createMyappTier(), ...createStrictestTier(), ...createAppTier"),
    ).toBeUndefined()
  })

  it("skips a commented-out spread of another tier", () => {
    expect(spreadTierOf("  // ...createStrictTier(),\n  ...createLibraryTier(),")).toBe("library")
    expect(spreadTierOf("/* was:\n  ...createStrictTier()\n */\n...createAppTier()")).toBe("app")
    expect(spreadTierOf("// ...createStrictTier(")).toBeUndefined()
    expect(spreadTierOf("/* never closed ...createStrictTier(")).toBeUndefined()
  })

  it("reads a comment as a gap between tokens, as JavaScript does", () => {
    expect(spreadTierOf("...createSt/* */rictTier(), ...createAppTier()")).toBe("app")
  })

  it("keeps a // or /* inside a string, such as a URL", () => {
    expect(spreadTierOf('{ docs: "https://example.test/a", ...createAppTier() }')).toBe("app")
    expect(spreadTierOf("{ docs: 'https://example.test/a', ...createAppTier() }")).toBe("app")
    expect(spreadTierOf("{ docs: `https://example.test/a`, ...createAppTier() }")).toBe("app")
    expect(spreadTierOf('{ glob: "src/*", ...createAppTier(), end: "*/" }')).toBe("app")
    expect(spreadTierOf('{ note: "say \\"//\\"", ...createAppTier() }')).toBe("app")
  })

  it("skips a spread written inside a string", () => {
    expect(
      spreadTierOf('const note = "...createStrictTier()"\nexport default { ...createAppTier() }'),
    ).toBe("app")
    expect(
      spreadTierOf("const note = '...createStrictTier()', other = `...createBasicTier()`"),
    ).toBeUndefined()
  })

  it("keeps an escaped line break inside a string", () => {
    expect(spreadTierOf('"\\\n...createStrictTier()" ...createAppTier()')).toBe("app")
    expect(spreadTierOf("'\\ ...createStrictTier()' ...createAppTier()")).toBe("app")
  })

  it.each(['"', "'", "`"])("ends a %s string at the quote after an escaped backslash", (quote) => {
    expect(spreadTierOf(`${quote}a\\\\${quote} ...createAppTier()`)).toBe("app")
  })

  it.each(['"', "'", "`"])("reads an unclosed %s string as running to the end", (quote) => {
    expect(spreadTierOf(`${quote} ...createStrictTier()`)).toBeUndefined()
    expect(spreadTierOf(`...createAppTier() ${quote} ...createStrictTier()`)).toBe("app")
    expect(spreadTierOf(`${quote}\\${quote} ...createStrictTier()\\`)).toBeUndefined()
  })

  // An unclosed string that failed to match used to be retried from each escaped quote inside it,
  // which made the scan quadratic: 37 s for 100,000 escaped quotes. These run after the cases
  // above, so a mutant that brings the retry back fails on them first instead of timing out here.
  // The 5 s bound leaves room for a loaded CI runner and still sits far below the quadratic 37 s.
  it.each(['"', "'", "`"])("reads 200,000 escaped %s quotes in linear time", (quote) => {
    for (const tail of ["", "\\"]) {
      const text = `${quote}${`\\${quote}`.repeat(200_000)}${tail} ...createStrictTier()`
      const started = performance.now()
      expect(spreadTierOf(text)).toBeUndefined()
      expect(performance.now() - started).toBeLessThan(5_000)
    }
  })
})

describe("tierInitHeadline", () => {
  const kept = "repo-contract init: kept the existing repo-contract.config.mts"

  it("names the tier it wrote", () => {
    expect(tierInitHeadline("strict", undefined)).toEqual({
      lines: ["repo-contract initialized: tier strict"],
      tier: "strict",
    })
  })

  it("says a kept config already spreads the tier asked for", () => {
    expect(tierInitHeadline("app", buildTierConfigTemplate("app", CONFIG_LINES))).toEqual({
      lines: [`${kept}, which already spreads tier app.`],
      tier: "app",
    })
  })

  it("names the other tier a kept config spreads, and how to move", () => {
    expect(tierInitHeadline("strict", buildTierConfigTemplate("app", CONFIG_LINES))).toEqual({
      lines: [
        `${kept}, which spreads tier app, not strict.`,
        "To move to strict, spread createStrictTier() in place of createAppTier(), or delete the file and run init again.",
      ],
      tier: "app",
    })
  })

  it("says a kept config spreads no tier, and how to add one", () => {
    expect(tierInitHeadline("library", "// mine\n")).toEqual({
      lines: [
        `${kept}, which spreads no tier.`,
        "To use library, spread createLibraryTier() in it, or delete the file and run init again.",
      ],
      tier: undefined,
    })
  })
})

describe("generated configs withhold GitHub Actions step files", () => {
  const configs = [
    ["flat", buildConfigTemplate(["typecheck", "securityDeps"], CONFIG_LINES)],
    ["tier", buildTierConfigTemplate("basic", CONFIG_LINES)],
  ] as const

  it.each(configs)("the %s config imports withholdStepFiles from repo-contract", (_, text) => {
    expect(text).toMatch(
      /^import \{ defineRepoContract, withholdStepFiles \} from "repo-contract"$/m,
    )
  })

  it.each(configs)("the %s config passes the environment through withholdStepFiles", (_, text) => {
    expect(text).toContain("  env: withholdStepFiles(process.env),\n")
    expect(text).toContain('withholdStepFiles(process.env, { stepFiles: ["GITHUB_OUTPUT"] })')
  })

  it("uses the same env lines bin/repo-contract.mjs hands init", () => {
    const entry = readFileSync(path.join(repoRoot, "bin", "repo-contract.mjs"), "utf8")
    for (const line of expectNonEmpty(CONFIG_LINES.envEntry.split("\n"), "the env lines"))
      expect(entry).toContain(line)
  })
})
