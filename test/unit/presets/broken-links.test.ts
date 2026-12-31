import { describe, expect, it } from "vitest"
import { createBrokenLinksCheck } from "../../../src/presets/broken-links.js"
import { enoentEvidence, fakeContext, fakeCheckEvidence } from "./fixtures.js"

describe("createBrokenLinksCheck preset", () => {
  it("defaults to start '.'", () => {
    expect(createBrokenLinksCheck().run).toEqual([
      "linkinator",
      ".",
      "--recurse",
      "--format",
      "json",
      "--skip",
      "node_modules",
    ])
  })

  it("threads a custom start option into the run command", () => {
    expect(createBrokenLinksCheck({ start: "docs" }).run).toEqual([
      "linkinator",
      "docs",
      "--recurse",
      "--format",
      "json",
      "--skip",
      "node_modules",
    ])
  })

  it("turns on linkinator's bounded retries, never --retry, once maxRateLimited is set", () => {
    const run = createBrokenLinksCheck({ maxRateLimited: 0 }).run as string[]
    expect(run.slice(-3)).toEqual(["--retry-errors", "--retry-errors-count", "3"])
    expect(run).not.toContain("--retry")
    expect(createBrokenLinksCheck().run).not.toContain("--retry-errors")
  })

  it.each([-1, 1.5, Number.NaN, "2", null])("refuses maxRateLimited %j", (bad) => {
    expect(() => createBrokenLinksCheck({ maxRateLimited: bad as never })).toThrow(
      /^createBrokenLinksCheck: maxRateLimited must be a whole number from 0, got /,
    )
  })

  it("fails a crawl with more HTTP 429 links than maxRateLimited allows, and warns without it", async () => {
    const context = fakeContext(
      fakeCheckEvidence({
        exitCode: 1,
        output: {
          format: "json",
          success: true,
          value: { links: [{ url: "https://a.test/y", status: 429, state: "BROKEN" }] },
        },
      }),
    )
    expect((await createBrokenLinksCheck({ maxRateLimited: 0 }).policy(context)).outcome).toBe(
      "fail",
    )
    expect((await createBrokenLinksCheck().policy(context)).outcome).toBe("warn")
  })

  it("fails with an actionable message when linkinator is not installed", async () => {
    const result = await createBrokenLinksCheck().policy(fakeContext(enoentEvidence("linkinator")))
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("`linkinator`")
  })

  it("fails when output could not be parsed as JSON", async () => {
    const result = await createBrokenLinksCheck().policy(
      fakeContext(fakeCheckEvidence({ output: { format: "json", success: false, error: "bad" } })),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "linkinator output could not be parsed as JSON.",
    })
  })

  it("fails when output is entirely absent (not just success: false)", async () => {
    const result = await createBrokenLinksCheck().policy(
      fakeContext(fakeCheckEvidence({ output: undefined })),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "linkinator output could not be parsed as JSON.",
    })
  })

  it("passes when there are 0 broken links", async () => {
    const result = await createBrokenLinksCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: { links: [{ url: "https://a.test", status: 200, state: "OK" }] },
          },
        }),
      ),
    )
    expect(result).toEqual({
      outcome: "pass",
      rationale: "linkinator found 0 broken link(s) across 1 checked.",
      counts: { checked: 1, verified: 1, rateLimited: 0, broken: 0, onDisk: 0, skipped: 0 },
    })
  })

  it("fails cleanly (does not throw) when the parsed report has no links array", async () => {
    const result = await createBrokenLinksCheck().policy(
      fakeContext(
        fakeCheckEvidence({ output: { format: "json", success: true, value: { total: 3 } } }),
      ),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "linkinator produced invalid JSON report data.",
    })
  })

  it.each([
    ["a null link", [null]],
    ["a link without a url", [{ state: "OK" }]],
    ["a state linkinator does not report", [{ url: "https://a.test", state: "LOST" }]],
    ["a status that is not a number", [{ url: "https://a.test", state: "OK", status: "200" }]],
    ["a parent that is not text", [{ url: "https://a.test", state: "OK", parent: 3 }]],
  ])("fails cleanly (does not throw) on %s", async (_label, links) => {
    const result = await createBrokenLinksCheck().policy(
      fakeContext(
        fakeCheckEvidence({ output: { format: "json", success: true, value: { links } } }),
      ),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "linkinator produced invalid JSON report data.",
    })
  })

  it.each([
    ["null", null],
    ["a primitive", 42],
  ])("fails cleanly (does not throw) when the parsed value is %s", async (_label, value) => {
    const result = await createBrokenLinksCheck().policy(
      fakeContext(fakeCheckEvidence({ output: { format: "json", success: true, value } })),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "linkinator produced invalid JSON report data.",
    })
  })

  it("fails and lists each broken link, ignoring OK/SKIPPED ones, joined by newline", async () => {
    const result = await createBrokenLinksCheck().policy(
      fakeContext(
        fakeCheckEvidence({
          output: {
            format: "json",
            success: true,
            value: {
              links: [
                { url: "https://a.test/gone", status: 404, state: "BROKEN", parent: "README.md" },
                { url: "https://a.test/ok", status: 200, state: "OK" },
                { url: "mailto:x", status: 0, state: "SKIPPED" },
                { url: "https://a.test/missing", status: 500, state: "BROKEN" },
              ],
            },
          },
        }),
      ),
    )
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toBe(
      [
        "linkinator found 2 broken link(s):",
        "- https://a.test/gone returned HTTP 404 (linked from README.md)",
        "- https://a.test/missing returned HTTP 500",
      ].join("\n"),
    )
  })
})
