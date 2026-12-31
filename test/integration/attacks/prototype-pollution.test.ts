/**
 * Threat model row 8 (SECURITY.md, Shared process, tampering). Another library in the same process has polluted
 * `Object.prototype`, so every object without its own field reads the attacker's value. The attacker knows which
 * fields repo-contract reads: a check's `shell`, `cwd`, `env` and `inheritEnv`, the config's `redact` and
 * `killProcessTree`, a tier override such as `Lint: false`, and every preset option, an allow list included. The
 * promise: repo-contract reads only fields the caller set, so a polluted prototype changes nothing it builds or runs.
 */
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { ownFields, parseOwnJson } from "../../../src/parsing/own-fields.js"
import { InvalidCheckConfigError, UnknownCheckIdError } from "../../../src/errors.js"
import * as presets from "../../../src/presets/index.js"
import { runRepoContract } from "../../../src/run-repo-contract.js"
import * as tiers from "../../../src/tiers/index.js"
import type { CheckDefinitionConfig, RepoContractConfig } from "../../../src/types.js"
import { createHiddenMembers, runWithPollutedPrototype } from "../../helpers/polluted-prototype.js"
import type { PollutedOutcome } from "../../helpers/polluted-prototype.js"
import { testEnv } from "../../helpers/test-env.js"
import { testSpawn } from "../../helpers/test-spawn.js"
import { attackFolder, SECRET } from "./helpers.js"

const cwd = attackFolder("pollution")
const root = fileURLToPath(new URL("../../..", import.meta.url))

/** Values an attacker would plant: each turns something on or off, names another target, or widens a list. */
const PLANTED: readonly unknown[] = [true, false, 1, "attacker", ["attacker"], { attacker: true }]

/**
 * What ran while the prototype was polluted, as one comparable value: the result, or what it threw.
 * @param outcome - from runWithPollutedPrototype.
 * @returns the result, or "threw " and the error.
 */
function settled<T>(outcome: PollutedOutcome<T>): T | string {
  return outcome.ok ? outcome.value : `threw ${String(outcome.error)}`
}

/**
 * The fields of a built check that decide what runs and how, as JSON, or the message it threw.
 * @param build - Builds the check.
 * @returns A comparable description.
 */
function describeBuild(build: () => unknown): string {
  try {
    return JSON.stringify(build(), (_key, value: unknown) =>
      typeof value === "function" ? "[function]" : value,
    )
  } catch (error) {
    return `threw ${error instanceof Error ? error.message : String(error)}`
  }
}

/** Every option name a preset's options interface declares, read from the source. */
const OPTION_NAMES = [
  ...new Set(
    readdirSync(path.join(root, "src/presets"))
      .filter((file) => file.endsWith(".ts"))
      .flatMap((file) => [
        ...readFileSync(path.join(root, "src/presets", file), "utf8").matchAll(
          /^\s+readonly (\w+)\??:/gm,
        ),
      ])
      .map((match) => match[1]!),
  ),
].sort()

/** The fields of a config and a check that the runner reads. */
const CONFIG_NAMES = [
  "checks",
  "concurrency",
  "cwd",
  "dedupe",
  "dependsOn",
  "env",
  "expensive",
  "failFast",
  "inheritEnv",
  "isolated",
  "killProcessTree",
  "output",
  "redact",
  "shell",
  "timeoutMs",
]

/** The options a factory needs, as the GUIDE table builds it. */
const REQUIRED: Readonly<Record<string, unknown>> = {
  createAiReviewCheck: { agent: ["agent"] },
  command: { id: "x", run: ["node", "-e", "1"] },
  createNpmScriptCheck: { script: "build" },
}

const factories = Object.entries(presets).filter(
  (entry): entry is [string, (options?: unknown) => CheckDefinitionConfig] =>
    typeof entry[1] === "function",
)

describe("attack: a polluted Object.prototype", () => {
  it("finds the option names to plant", () => {
    expect(OPTION_NAMES.length).toBeGreaterThan(50)
    expect(OPTION_NAMES).toEqual(expect.arrayContaining(["allowedHosts", "paths", "skipEnv"]))
    // A floor that catches a broken import: the presets module exports 29 factories.
    expect(factories.length).toBeGreaterThanOrEqual(29)
  })

  it("changes no preset's run, output or settings, for any option name and value", async () => {
    const changed: string[] = []
    for (const [name, factory] of factories) {
      // Read before planting: REQUIRED is a plain object, so a planted name would read as a factory's options.
      const required = Object.hasOwn(REQUIRED, name) ? REQUIRED[name] : undefined
      const clean = describeBuild(() => factory(required))
      for (const option of OPTION_NAMES) {
        for (const value of PLANTED) {
          const dirty = settled(
            runWithPollutedPrototype(createHiddenMembers(option, value), () =>
              describeBuild(() => factory(required)),
            ),
          )
          if (dirty !== clean) changed.push(`${name}: ${option} = ${JSON.stringify(value)}`)
        }
      }
    }
    expect(changed).toEqual([])
  })

  it("turns off no tier check and changes none, for any check id and value", async () => {
    const changed: string[] = []
    const builders: [string, () => { readonly checks: object }][] = [
      ["basic", () => tiers.createBasicTier()],
      ["app", () => tiers.createAppTier()],
      ["library", () => tiers.createLibraryTier()],
      ["strict", () => tiers.createStrictTier()],
      ["defineTier", () => tiers.defineTier({ name: "house", extends: "basic" })()],
    ]
    for (const [tierName, build] of builders) {
      const clean = describeBuild(build)
      const ids = Object.keys(build().checks)
      for (const id of ids) {
        for (const value of [false, { attacker: true }]) {
          const dirty = settled(
            runWithPollutedPrototype(createHiddenMembers(id, value), () => describeBuild(build)),
          )
          if (dirty !== clean) changed.push(`${tierName}: ${id} = ${JSON.stringify(value)}`)
        }
      }
    }
    expect(changed).toEqual([])
  })

  // It runs every check once per planted field and value: about 12 s alone, past the 20 s default when the
  // machine is busy.
  it("runs every check the same way, for any config field and value", async () => {
    const spawned: string[] = []
    const recording: RepoContractConfig["spawn"] = (command, args, options) => {
      spawned.push(JSON.stringify({ command, args, cwd: options.cwd, shell: options.shell }))
      return testSpawn(command, args, options)
    }
    let killed = 0
    const config = (): RepoContractConfig => ({
      spawn: recording,
      env: { ...testEnv, ATTACK_TOKEN: SECRET },
      checks: {
        x: {
          run: [process.execPath, "-e", "console.log(process.cwd(), process.env.ATTACK_TOKEN)"],
          cwd,
          policy: ({ result }) => ({ outcome: "pass", rationale: result.stdout }),
        },
      },
    })
    const observe = async (): Promise<string> => {
      spawned.length = 0
      const { evidence, verdict } = await runRepoContract(config())
      return JSON.stringify({
        spawned,
        stdout: evidence.checks.x?.stdout,
        exitCode: evidence.checks.x?.exitCode,
        rationale: verdict.checks.x?.rationale,
        passed: verdict.passed,
      })
    }

    const clean = await observe()
    // The secret is redacted in what the policy reports.
    expect(clean).not.toContain(SECRET)
    const changed: string[] = []
    for (const field of CONFIG_NAMES) {
      const values = field === "killProcessTree" ? [() => (killed += 1)] : PLANTED
      for (const value of values) {
        const dirty = settled(
          await runWithPollutedPrototype(createHiddenMembers(field, value), observe),
        )
        if (dirty !== clean) changed.push(`${field} = ${JSON.stringify(value)}: ${dirty}`)
      }
    }
    expect(changed).toEqual([])
    expect(killed).toBe(0)
  }, 60_000)

  it("copies nested option objects and lists deep, keeping functions, class instances and cycles", async () => {
    const pattern = /x/
    const when = new Date(0)
    const policy = () => 1
    const given: Record<string, unknown> = { a: { b: [{ c: 1 }] }, pattern, when, policy }
    given.self = given
    const copy = ownFields(given)
    const read = runWithPollutedPrototype(createHiddenMembers("d", "attacker"), () => [
      (copy.a as { b: { d?: unknown }[] }).b[0]!.d,
      (copy.a as { d?: unknown }).d,
    ])
    expect(read).toEqual({ ok: true, value: [undefined, undefined] })
    expect(copy.pattern).toBe(pattern)
    expect(copy.when).toBe(when)
    expect(copy.policy).toBe(policy)
    expect(copy.self).toBe(copy)
    const schema = { "~standard": { version: 1, vendor: "x", validate: () => ({ value: 1 }) } }
    expect(ownFields({ schema }).schema).toBe(schema)
  })

  describe("ids named after Object.prototype members, with no pollution at all", () => {
    const MEMBERS = ["toString", "constructor", "valueOf", "hasOwnProperty", "__proto__"]
    const ok = () => ({ outcome: "pass" as const, rationale: "ran" })
    const one = (extra: Record<string, unknown> = {}): RepoContractConfig => ({
      spawn: testSpawn,
      env: testEnv,
      checks: { x: { run: [process.execPath, "-e", "1"], cwd, policy: ok, ...extra } },
    })

    it.each([...MEMBERS, "then", "toJSON"])(
      "a run limited to %s finds no such check",
      async (id) => {
        await expect(runRepoContract(one(), { checks: [id] })).rejects.toBeInstanceOf(
          UnknownCheckIdError,
        )
      },
    )

    it.each([...MEMBERS, "then", "toJSON"])("dependsOn %s is an unknown id", (id) => {
      expect(() => runRepoContract(one({ dependsOn: [id] }))).toThrow(
        /dependsOn references unknown check id/,
      )
    })

    it.each(MEMBERS)("a check named %s is refused as config", (id) => {
      const checks = Object.fromEntries([
        [id, { run: [process.execPath, "-e", "1"], cwd, policy: ok }],
      ])
      expect(() => runRepoContract({ spawn: testSpawn, env: testEnv, checks })).toThrow(
        InvalidCheckConfigError,
      )
    })

    it.each(["then", "toJSON"])("a check named %s runs like any other", async (id) => {
      const checks = Object.fromEntries([
        [id, { run: [process.execPath, "-e", "1"], cwd, policy: ok }],
      ])
      const { verdict } = await runRepoContract({ spawn: testSpawn, env: testEnv, checks })
      expect(verdict.passed).toBe(true)
      expect(Object.keys(verdict.checks)).toEqual([id])
    })

    it.each([...MEMBERS, "then", "toJSON"])(
      "a tier override keyed %s is an unknown check",
      (id) => {
        const overrides = Object.fromEntries([[id, false]]) as never
        expect(() => tiers.createBasicTier(overrides)).toThrow(
          `createBasicTier() has no check "${id}"`,
        )
        const house = tiers.defineTier({ name: "house", extends: "basic" })
        expect(() => house(overrides)).toThrow(`has no check "${id}"`)
      },
    )
  })

  it("parses report JSON so a missing field reads as missing", async () => {
    const report = parseOwnJson('{"numFailedTests": 3, "nested": {"a": 1}}') as Record<
      string,
      Record<string, unknown>
    >
    const read = runWithPollutedPrototype(createHiddenMembers("numTotalTests", 0), () => [
      report.numTotalTests,
      report.nested!.numTotalTests,
    ])
    expect(read).toEqual({ ok: true, value: [undefined, undefined] })
    expect(report.numFailedTests).toBe(3)
  })
})
