import { describe, expect, it } from "vitest"
import { PRESET_SCANS, runPresetScan } from "../../../../bin/scans/run-scan.mjs"
import { expectNonEmpty } from "../../../helpers/expect-non-empty.js"

function run(argv: string[], scan: (input: Record<string, unknown>) => void, arity = 1) {
  const out: string[] = []
  const err: string[] = []
  const code = runPresetScan({
    name: "demo",
    usage: "USAGE TEXT",
    arity,
    scan,
    argv,
    version: "9.9.9",
    cp: { execFileSync: () => "", spawnSync: () => ({}) },
    processEnv: { A: "1" },
    cwd: "/project",
    stdout: (text: string) => out.push(text),
    stderr: (text: string) => err.push(text),
  })
  return { code, out: out.join(""), err: err.join("") }
}

describe("runPresetScan", () => {
  it("prints the help and the version", () => {
    expect(run(["--help"], () => undefined)).toEqual({ code: 0, out: "USAGE TEXT\n", err: "" })
    expect(run(["-V"], () => undefined)).toEqual({ code: 0, out: "9.9.9\n", err: "" })
  })

  it("hands the scan its arguments and the injected capabilities, and exits 0", () => {
    const seen: Record<string, unknown>[] = []
    const result = run(["{}"], (input) => {
      seen.push(input)
      ;(input.stdout as (text: string) => void)('{"findings":[]}')
    })
    expect(result).toEqual({ code: 0, out: '{"findings":[]}', err: "" })
    expect(seen[0]).toMatchObject({ args: ["{}"], processEnv: { A: "1" }, cwd: "/project" })
    expect(Object.keys(seen[0]!.cp as object).sort()).toEqual(["execFileSync", "spawnSync"])
  })

  it("refuses the wrong number of arguments with exit 2 and a pointer", () => {
    expect(run([], () => undefined)).toEqual({
      code: 2,
      out: "",
      err: "repo-contract demo: expected 1 argument(s), got 0\nTry 'repo-contract demo --help' for more information.\n",
    })
    expect(run(["a", "b"], () => undefined, 3).code).toBe(2)
  })

  it("reports a scan that throws as exit 1 with one line, no stack", () => {
    const result = run(["{}"], () => {
      throw new Error("bad options\n    at somewhere")
    })
    expect(result).toEqual({ code: 1, out: "", err: "repo-contract demo: failed: bad options\n" })
  })

  it("lists the five preset scans, each with its usage and scan function", async () => {
    expect(Object.keys(PRESET_SCANS).sort()).toEqual([
      "adr-governance",
      "changeset",
      "codeowners",
      "editorconfig",
      "github-actions",
    ])
    for (const [name, entry] of expectNonEmpty(
      Object.entries(PRESET_SCANS),
      "Object.entries(PRESET_SCANS)",
    )) {
      const loaded = await entry.load()
      expect(loaded.usage).toContain(`Usage: repo-contract ${name} `)
      expect(typeof loaded.scan).toBe("function")
      expect(entry.arity).toBe(name === "adr-governance" ? 3 : 1)
    }
  })
})
