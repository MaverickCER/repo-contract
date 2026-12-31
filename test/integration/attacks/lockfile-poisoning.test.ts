/**
 * Supply chain (SECURITY.md, Runtime security model; the `createLockfileCheck()` preset's promise). The attacker edits
 * `package-lock.json` in a pull request, knowing the preset reads each `resolved` URL and compares its host. They
 * try URLs that look like the registry but are not, and an entry with no URL, which npm fetches from whatever
 * registry its config names. The promise: every package resolves from an https host you allow, and a package with
 * no `resolved` URL fails unless `allowUnresolved` is set.
 */
import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { createLockfileCheck } from "../../../src/presets/lockfile.js"
import { attackFolder } from "./helpers.js"

const root = attackFolder("lockfile")

let counter = 0
/**
 * @param resolved - The `resolved` field of one installed package, or undefined to leave it out.
 * @returns The findings the preset's own script reports.
 */
function findings(resolved: string | undefined): string[] {
  const cwd = path.join(root, `case-${String(counter++)}`)
  mkdirSync(cwd)
  writeFileSync(
    path.join(cwd, "package.json"),
    JSON.stringify({ name: "app", dependencies: { a: "^1" } }),
  )
  const entry = resolved === undefined ? { version: "1.0.0" } : { version: "1.0.0", resolved }
  writeFileSync(
    path.join(cwd, "package-lock.json"),
    JSON.stringify({
      lockfileVersion: 3,
      packages: { "": { name: "app", dependencies: { a: "^1" } }, "node_modules/a": entry },
    }),
  )
  const argv = createLockfileCheck().run as readonly string[]
  const run = spawnSync(argv[0]!, argv.slice(1), { cwd, encoding: "utf8" })
  return (JSON.parse(run.stdout) as { findings: string[] }).findings
}

describe("attack: a poisoned lockfile", () => {
  it("passes the real registry, as the control", () => {
    expect(findings("https://registry.npmjs.org/a/-/a-1.0.0.tgz")).toEqual([])
  })

  it.each([
    "https://registry.npmjs.org@evil.example/a/-/a-1.0.0.tgz",
    "https://registry.npmjs.org.evil.example/a/-/a-1.0.0.tgz",
    "https://evil.example/registry.npmjs.org/a-1.0.0.tgz",
    "https://xn--registry-npmjs-org.example/a-1.0.0.tgz",
    "http://registry.npmjs.org/a/-/a-1.0.0.tgz",
    "git+ssh://git@github.com/evil/a.git#abc",
    "git+https://evil.example/a.git#abc",
    "file:../a",
    "data:application/gzip;base64,AAAA",
    "not a url",
  ])("flags %s", (resolved) => {
    expect(findings(resolved)).toHaveLength(1)
  })

  it("flags an installed package with no resolved URL, which npm would fetch from any configured registry", () => {
    expect(findings(undefined)).toHaveLength(1)
  })

  it("never prints the credentials an attacker's URL carries", () => {
    expect(findings("https://user:hunter2-secret@evil.example/a.tgz").join("")).not.toContain(
      "hunter2",
    )
  })
})
