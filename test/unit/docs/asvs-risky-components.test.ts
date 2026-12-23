import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")

/**
 * OWASP ASVS 5.0 15.1.4: SECURITY.md names the third-party libraries that are risky components. Here that means a
 * package that runs code at install time, or the optional peer that runs in the caller's process. The table must
 * name every package `package-lock.json` flags with an install script, and nothing that is no longer there.
 */
const security = readFileSync(path.join(ROOT, "SECURITY.md"), "utf8")
const section = security.split(/^## /m).find((part) => part.startsWith("Risky components")) ?? ""

interface LockPackage {
  readonly hasInstallScript?: boolean
}
const lock = JSON.parse(readFileSync(path.join(ROOT, "package-lock.json"), "utf8")) as {
  readonly packages: Readonly<Record<string, LockPackage>>
}
const manifest = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as {
  readonly dependencies?: Readonly<Record<string, string>>
  readonly peerDependencies?: Readonly<Record<string, string>>
}

/** Each table row's package name, from its first cell's code span. */
function listed(): string[] {
  return section
    .split("\n")
    .map((line) => /^\| `([^`]+)` /.exec(line)?.[1])
    .filter((name): name is string => name !== undefined)
}

/** Every package the lockfile marks with an install script, by its name (the path after the last node_modules/). */
function withInstallScripts(): string[] {
  return Object.entries(lock.packages)
    .filter(([key, entry]) => key !== "" && entry.hasInstallScript === true)
    .map(([key]) => key.slice(key.lastIndexOf("node_modules/") + "node_modules/".length))
}

describe("ASVS 15.1.4: SECURITY.md names the risky components", () => {
  it("lists every package with an install script and every peer, and nothing else", () => {
    const expected = [...withInstallScripts(), ...Object.keys(manifest.peerDependencies ?? {})]
    expect(new Set(listed())).toEqual(new Set(expected))
    expect(listed()).toHaveLength(new Set(listed()).size)
  })

  it("finds the install-script packages, so an empty lockfile read would not pass", () => {
    expect(withInstallScripts().length).toBeGreaterThan(0)
  })

  it("states that the package ships no runtime dependency", () => {
    expect(manifest.dependencies ?? {}).toEqual({})
    expect(section).toContain("The package itself has no runtime dependencies")
  })
})
