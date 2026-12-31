import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { CONFIG_LINES } from "../../helpers/generated-config-lines.js"
import { runInit } from "../../../bin/init-cli.mjs"

// A cloned repository can hold a link where `init` writes. `init` creates files exclusively, so a
// link, dangling or not, is a file that already exists and is never written through.
describe("repo-contract init next to a hostile link", () => {
  it("does not write through a dangling link at the config path", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "init-link-"))
    const outside = mkdtempSync(path.join(tmpdir(), "init-outside-"))
    const target = path.join(outside, "planted.txt")
    writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "p" }))
    symlinkSync(target, path.join(dir, "repo-contract.config.mts"))
    const out: string[] = []
    const code = await runInit({
      capabilityLines: CONFIG_LINES,
      argv: [],
      cwd: dir,
      stdout: (text: string) => out.push(text),
      stderr: (text: string) => out.push(text),
      loadTiers: () => Promise.reject(new Error("not needed")),
    })
    expect(code).toBe(0)
    expect(existsSync(target)).toBe(false)
    expect(lstatSync(path.join(dir, "repo-contract.config.mts")).isSymbolicLink()).toBe(true)
  })

  it("does not overwrite the file a link at the runner path points to", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "init-link-"))
    const outside = mkdtempSync(path.join(tmpdir(), "init-outside-"))
    const target = path.join(outside, "keep.txt")
    writeFileSync(target, "keep")
    writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "p" }))
    mkdirSync(path.join(dir, "scripts"))
    symlinkSync(target, path.join(dir, "scripts", "contract.mjs"))
    const code = await runInit({
      capabilityLines: CONFIG_LINES,
      argv: [],
      cwd: dir,
      stdout: () => undefined,
      stderr: () => undefined,
      loadTiers: () => Promise.reject(new Error("not needed")),
    })
    expect(code).toBe(0)
    expect(readFileSync(target, "utf8")).toBe("keep")
  })

  it("refuses to scaffold when scripts/ is a link, and writes nothing through it", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "init-link-"))
    const outside = mkdtempSync(path.join(tmpdir(), "init-outside-"))
    writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "p" }))
    symlinkSync(outside, path.join(dir, "scripts"))
    const out: string[] = []
    const err: string[] = []
    const code = await runInit({
      capabilityLines: CONFIG_LINES,
      argv: [],
      cwd: dir,
      stdout: (text: string) => out.push(text),
      stderr: (text: string) => err.push(text),
      loadTiers: () => Promise.reject(new Error("not needed")),
    })
    expect(code).not.toBe(0)
    expect(existsSync(path.join(outside, "contract.mjs"))).toBe(false)
    expect(existsSync(path.join(dir, "repo-contract.config.mts"))).toBe(false)
    expect(err.join("\n")).toMatch(/scripts.*is a link/)
  })

  it("does not write package.json through a link", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "init-link-"))
    const outside = mkdtempSync(path.join(tmpdir(), "init-outside-"))
    const real = path.join(outside, "package.json")
    writeFileSync(real, JSON.stringify({ name: "p" }))
    symlinkSync(real, path.join(dir, "package.json"))
    const err: string[] = []
    const code = await runInit({
      capabilityLines: CONFIG_LINES,
      argv: [],
      cwd: dir,
      stdout: () => undefined,
      stderr: (text: string) => err.push(text),
      loadTiers: () => Promise.reject(new Error("not needed")),
    })
    expect(code).not.toBe(0)
    expect(readFileSync(real, "utf8")).toBe(JSON.stringify({ name: "p" }))
    expect(err.join("\n")).toMatch(/package\.json.*is a link/)
  })
})
