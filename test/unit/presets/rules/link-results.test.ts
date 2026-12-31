import { describe, expect, it, vi } from "vitest"
import { createBrokenLinksCheck } from "../../../../src/presets/broken-links.js"
import {
  type CheckedLink,
  judgeLinks,
  linksToProbe,
} from "../../../../src/presets/rules/link-results.js"
import { fakeCheckEvidence, fakeContext } from "../fixtures.js"

const nothingOnDisk = (): boolean => false

describe("R2 link judgement", () => {
  it("passes when no link is broken", () => {
    const links: CheckedLink[] = [
      { url: "https://a.test", status: 200, state: "OK" },
      { url: "mailto:x", state: "SKIPPED" },
    ]
    const existsLocally = vi.fn(nothingOnDisk)
    expect(judgeLinks({ links, existsLocally })).toEqual({
      outcome: "pass",
      rationale: "linkinator found 0 broken link(s) across 2 checked.",
      counts: { checked: 2, verified: 1, rateLimited: 0, broken: 0, onDisk: 0, skipped: 1 },
    })
    expect(existsLocally).not.toHaveBeenCalled()
  })

  const rateLimitedLinks: CheckedLink[] = [
    { url: "https://github.com/x", status: 429, state: "BROKEN", parent: "README.md" },
    { url: "https://a.test/y", status: 429, state: "BROKEN" },
    { url: "https://a.test/ok", status: 200, state: "OK" },
  ]
  const notVerified = [
    "2 link(s) not verified (rate-limited): each answered HTTP 429, which says nothing about whether the page exists:",
    "- https://github.com/x (linked from README.md)",
    "- https://a.test/y",
  ]

  it("never passes a crawl whose links all answered HTTP 429: it warns, and counts them apart", () => {
    const links: CheckedLink[] = [{ url: "https://a.test/y", status: 429, state: "BROKEN" }]
    expect(judgeLinks({ links, existsLocally: nothingOnDisk })).toEqual({
      outcome: "warn",
      rationale: [
        "linkinator found 0 broken link(s) across 1 checked: 0 verified, 1 not verified (rate-limited).",
        "1 link(s) not verified (rate-limited): each answered HTTP 429, which says nothing about whether the page exists:",
        "- https://a.test/y",
      ].join("\n"),
      counts: { checked: 1, verified: 0, rateLimited: 1, broken: 0, onDisk: 0, skipped: 0 },
    })
  })

  it("warns on HTTP 429 links and lists them, with no maxRateLimited", () => {
    expect(judgeLinks({ links: rateLimitedLinks, existsLocally: nothingOnDisk })).toEqual({
      outcome: "warn",
      rationale: [
        "linkinator found 0 broken link(s) across 3 checked: 1 verified, 2 not verified (rate-limited).",
        ...notVerified,
      ].join("\n"),
      counts: { checked: 3, verified: 1, rateLimited: 2, broken: 0, onDisk: 0, skipped: 0 },
    })
  })

  it("still warns when the HTTP 429 links are within maxRateLimited", () => {
    const result = judgeLinks({
      links: rateLimitedLinks,
      existsLocally: nothingOnDisk,
      maxRateLimited: 2,
    })
    expect(result.outcome).toBe("warn")
  })

  it("fails when more links answered HTTP 429 than maxRateLimited allows, naming how to clear it", () => {
    expect(
      judgeLinks({ links: rateLimitedLinks, existsLocally: nothingOnDisk, maxRateLimited: 1 }),
    ).toEqual({
      outcome: "fail",
      rationale: [
        "linkinator could not verify 2 link(s), more than maxRateLimited allows (1): each answered HTTP 429 after linkinator's retries.",
        ...notVerified,
        "Run the check again later, lower linkinator's --concurrency so the host limits it less, or raise maxRateLimited.",
      ].join("\n"),
      counts: { checked: 3, verified: 1, rateLimited: 2, broken: 0, onDisk: 0, skipped: 0 },
    })
  })

  it("fails a single HTTP 429 link under maxRateLimited 0", () => {
    const links: CheckedLink[] = [{ url: "https://a.test/y", status: 429, state: "BROKEN" }]
    expect(judgeLinks({ links, existsLocally: nothingOnDisk, maxRateLimited: 0 }).outcome).toBe(
      "fail",
    )
  })

  it("counts verified, on-disk and skipped links apart", () => {
    const links: CheckedLink[] = [
      { url: "https://a.test", status: 200, state: "OK" },
      { url: "mailto:x", state: "SKIPPED" },
      { url: "docs/", status: 404, state: "BROKEN" },
    ]
    expect(judgeLinks({ links, existsLocally: () => true }).counts).toEqual({
      checked: 3,
      verified: 2,
      rateLimited: 0,
      broken: 0,
      onDisk: 1,
      skipped: 1,
    })
  })

  it("passes a broken local link that exists on disk as a file or directory", () => {
    const links: CheckedLink[] = [
      { url: "specs/decisions/", status: 404, state: "BROKEN", parent: "README.md" },
      { url: "docs/guide.md", status: 404, state: "BROKEN" },
    ]
    const existsLocally = vi.fn(() => true)
    expect(judgeLinks({ links, existsLocally })).toEqual({
      outcome: "pass",
      rationale: [
        "linkinator found 0 broken link(s) across 2 checked.",
        "2 local link(s) linkinator could not serve exist on disk:",
        "- specs/decisions/ (linked from README.md)",
        "- docs/guide.md",
      ].join("\n"),
      counts: { checked: 2, verified: 2, rateLimited: 0, broken: 0, onDisk: 2, skipped: 0 },
    })
    expect(existsLocally).toHaveBeenCalledWith("specs/decisions/", "README.md")
    expect(existsLocally).toHaveBeenCalledWith("docs/guide.md", undefined)
  })

  it("strips a #fragment and ?query before probing the disk", () => {
    const existsLocally = vi.fn(nothingOnDisk)
    const links: CheckedLink[] = [
      { url: "docs/a.md#install", status: 404, state: "BROKEN" },
      { url: "./docs/b.md?plain=1#x", status: 404, state: "BROKEN" },
      { url: "/docs/my%20file.md", status: 404, state: "BROKEN" },
      { url: "docs/bad%E0%A4%A.md", status: 404, state: "BROKEN" },
    ]
    judgeLinks({ links, existsLocally })
    expect(existsLocally.mock.calls).toEqual([
      ["docs/a.md", undefined],
      ["docs/b.md", undefined],
      ["docs/my file.md", undefined],
      ["docs/bad%E0%A4%A.md", undefined],
    ])
  })

  it("strips only a leading ./ or /", () => {
    const existsLocally = vi.fn(nothingOnDisk)
    judgeLinks({
      links: [{ url: "docs/./x/a.md", status: 404, state: "BROKEN" }],
      existsLocally,
    })
    expect(existsLocally).toHaveBeenCalledWith("docs/./x/a.md", undefined)
  })

  it("fails a link that is only a fragment without probing the disk", () => {
    const existsLocally = vi.fn(() => true)
    const result = judgeLinks({
      links: [{ url: "#missing", status: 404, state: "BROKEN" }],
      existsLocally,
    })
    expect(result.outcome).toBe("fail")
    expect(existsLocally).not.toHaveBeenCalled()
  })

  it.each([
    ["a parent segment", "docs/../../etc/passwd"],
    ["a leading parent segment", "../outside.md"],
    ["a backslash parent segment", "docs\\..\\..\\x"],
    ["an absolute path after the leading slash", "//etc/passwd"],
    ["a backslash root", "\\etc\\passwd"],
    ["a drive letter", "C:/Windows/win.ini"],
    ["an encoded parent segment", "%2E%2E/outside.md"],
  ])("fails a link with %s without probing the disk", (_label, url) => {
    const existsLocally = vi.fn(() => true)
    const result = judgeLinks({ links: [{ url, status: 404, state: "BROKEN" }], existsLocally })
    expect(result.outcome).toBe("fail")
    expect(existsLocally).not.toHaveBeenCalled()
  })

  it("probes a name that only contains two dots", () => {
    const existsLocally = vi.fn(() => true)
    const result = judgeLinks({
      links: [{ url: "docs/a..b.md", status: 404, state: "BROKEN" }],
      existsLocally,
    })
    expect(result.outcome).toBe("pass")
    expect(existsLocally).toHaveBeenCalledWith("docs/a..b.md", undefined)
  })

  it("strips a fragment that runs across a line break", () => {
    expect(linksToProbe([{ url: "docs/a.md#one\ntwo", status: 404, state: "BROKEN" }])).toEqual([
      "docs/a.md",
    ])
  })

  it("probes a path with a drive-letter-like colon after its first segment", () => {
    expect(linksToProbe([{ url: "docs/c:notes.md", status: 404, state: "BROKEN" }])).toEqual([
      "docs/c:notes.md",
    ])
  })

  it.each([
    ["an http link", "http://a.test/docs", []],
    ["an https link, in any case", "HTTPS://a.test/docs", []],
    ["a local path that holds a web address", "docs/https://a.test", ["docs/https://a.test"]],
  ])("for %s, probes only what is local", (_what, url, expected) => {
    expect(linksToProbe([{ url, status: 404, state: "BROKEN" }])).toEqual(expected)
  })

  it("linksToProbe lists each distinct path a broken, non-429 local link names", () => {
    expect(
      linksToProbe([
        { url: "docs/a.md#x", status: 404, state: "BROKEN", parent: "README.md" },
        { url: "./docs/a.md", status: 404, state: "BROKEN", parent: "guide.md" },
        { url: "specs/", status: 404, state: "BROKEN" },
        { url: "ok.md", status: 200, state: "OK" },
        { url: "skipped.md", state: "SKIPPED" },
        { url: "slow.md", status: 429, state: "BROKEN" },
        { url: "https://a.test/gone", status: 404, state: "BROKEN" },
        { url: "#anchor", status: 404, state: "BROKEN" },
        { url: "../up.md", status: 404, state: "BROKEN" },
      ]),
    ).toEqual(["docs/a.md", "specs/"])
  })

  it("fails a broken local link that does not exist on disk", () => {
    const links: CheckedLink[] = [
      { url: "missing.md", status: 404, state: "BROKEN", parent: "README.md" },
      { url: "docs/there.md", status: 404, state: "BROKEN" },
      { url: "https://a.test/slow", status: 429, state: "BROKEN" },
    ]
    expect(judgeLinks({ links, existsLocally: (url) => url === "docs/there.md" })).toEqual({
      outcome: "fail",
      rationale: [
        "linkinator found 1 broken link(s):",
        "- missing.md returned HTTP 404 (linked from README.md)",
        "1 link(s) not verified (rate-limited): each answered HTTP 429, which says nothing about whether the page exists:",
        "- https://a.test/slow",
      ].join("\n"),
      counts: { checked: 3, verified: 1, rateLimited: 1, broken: 1, onDisk: 1, skipped: 0 },
    })
  })

  it("fails a broken external link that did not answer 429, without probing the disk", () => {
    const existsLocally = vi.fn(() => true)
    const links: CheckedLink[] = [
      { url: "https://a.test/gone", status: 404, state: "BROKEN", parent: "README.md" },
      { url: "HTTP://a.test/down", state: "BROKEN" },
    ]
    expect(judgeLinks({ links, existsLocally })).toEqual({
      outcome: "fail",
      rationale: [
        "linkinator found 2 broken link(s):",
        "- https://a.test/gone returned HTTP 404 (linked from README.md)",
        "- HTTP://a.test/down returned no HTTP status",
      ].join("\n"),
      counts: { checked: 2, verified: 0, rateLimited: 0, broken: 2, onDisk: 0, skipped: 0 },
    })
    expect(existsLocally).not.toHaveBeenCalled()
  })
})

describe("R2 createBrokenLinksCheck start points", () => {
  it("createBrokenLinksCheck runs one crawl over every start point, with --markdown when any start is markdown", () => {
    expect(
      createBrokenLinksCheck({ start: [{ path: "README.md", mode: "markdown" }, { path: "docs" }] })
        .run,
    ).toEqual([
      "linkinator",
      "README.md",
      "docs",
      "--recurse",
      "--markdown",
      "--format",
      "json",
      "--skip",
      "node_modules",
    ])
  })

  it("createBrokenLinksCheck leaves out --markdown when every start is html", () => {
    expect(
      createBrokenLinksCheck({ start: [{ path: "docs", mode: "html" }, { path: "site" }] }).run,
    ).toEqual([
      "linkinator",
      "docs",
      "site",
      "--recurse",
      "--format",
      "json",
      "--skip",
      "node_modules",
    ])
  })

  it("createBrokenLinksCheck keeps today's run for a single string start", () => {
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

  it("createBrokenLinksCheck rejects an empty start list when the preset is built", () => {
    expect(() => createBrokenLinksCheck({ start: [] })).toThrow(
      new RangeError("createBrokenLinksCheck: start must name at least one start point."),
    )
  })

  it("createBrokenLinksCheck passes a broken local link that exists on disk and fails one that does not", async () => {
    const check = createBrokenLinksCheck({ start: [{ path: "README.md", mode: "markdown" }] })
    const judge = (links: readonly CheckedLink[]) =>
      check.policy(
        fakeContext(
          fakeCheckEvidence({ output: { format: "json", success: true, value: { links } } }),
        ),
      )

    // The test runs from the package root, where package.json and src/ exist.
    const onDisk = await judge([
      { url: "package.json#name", status: 404, state: "BROKEN", parent: "README.md" },
      { url: "src/", status: 404, state: "BROKEN", parent: "README.md" },
    ])
    expect(onDisk.outcome).toBe("pass")

    const missing = await judge([
      { url: "no-such-file-r2-links.md", status: 404, state: "BROKEN", parent: "README.md" },
    ])
    expect(missing.outcome).toBe("fail")
  })
})
