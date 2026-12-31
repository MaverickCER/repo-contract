// The installed tree's invalid peer edges are exactly the accepted set below (coordinator ruling 2026-12-28, a peer
// range, not a security or licence finding). @rnx-kit/eslint-plugin 0.9.9 depends on eslint-plugin-react 7.37.5 and
// eslint-plugin-react-hooks 5, whose peer ranges stop at eslint 9; this repository runs eslint 10. Neither plugin's
// rules are registered (eslint.config.js registers only rnx-kit's own rules). Revisit when either plugin or
// @rnx-kit/eslint-plugin publishes a release: this test fails as soon as the set changes, in either direction.
import { spawnSync } from "node:child_process"
import path from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = path.resolve(import.meta.dirname, "../..")

const ACCEPTED = [
  "eslint@10.14.0 <- node_modules/@rnx-kit/eslint-plugin/node_modules/eslint-plugin-react",
  "eslint@10.14.0 <- node_modules/@rnx-kit/eslint-plugin/node_modules/eslint-plugin-react-hooks",
]

/**
 * @param output - `npm ls --all` text.
 * @returns each invalid edge as "name@version <- requester", once each, sorted.
 */
function listInvalidEdges(output: string): string[] {
  const edges = new Set<string>()
  for (const line of output.split("\n")) {
    const match = /\s(\S+@\S+)(?: deduped)? invalid: (.*)$/.exec(line)
    if (match === null) continue
    const [, dependency, ranges] = match
    for (const [, requester] of (ranges ?? "").matchAll(/" from (\S+?)(?:,|$)/g)) {
      edges.add(`${dependency ?? ""} <- ${requester ?? ""}`)
    }
  }
  return [...edges].sort()
}

describe("npm ls peer edges", () => {
  it("parses a requester list with two ranges", () => {
    expect(
      listInvalidEdges(
        '│ ├── a@2.0.0 deduped invalid: "^1" from node_modules/x, "^1.5" from node_modules/y\n└── b@1.0.0 invalid: "^2" from node_modules/z',
      ),
    ).toEqual([
      "a@2.0.0 <- node_modules/x",
      "a@2.0.0 <- node_modules/y",
      "b@1.0.0 <- node_modules/z",
    ])
  })

  it("has exactly the accepted invalid edges in the installed tree", () => {
    const result = spawnSync("npm", ["ls", "--all"], {
      cwd: ROOT,
      encoding: "utf8",
      // npm_* variables from an enclosing `npm run` could change what npm reads.
      env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^npm_/i.test(name))),
      shell: process.platform === "win32",
      timeout: 60_000,
    })
    expect(result.error).toBeUndefined()
    expect(listInvalidEdges(result.stdout)).toEqual(ACCEPTED)
  }, 90_000)
})
