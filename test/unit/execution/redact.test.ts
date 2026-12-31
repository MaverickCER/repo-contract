// A check's captured output, arguments and spawn error never hold a secret the run gave it: the value of
// a secret-named environment variable, or a value the config lists, is replaced before evidence is kept.
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { InvalidRepoContractConfigError, PolicyThrewError } from "../../../src/errors.js"
import {
  getIsSecretEnvName,
  mergeSecrets,
  redactEvidence,
  redactResult,
  redactThrown,
  secretsFor,
} from "../../../src/execution/redact.js"
import { runRepoContract } from "../../../src/run-repo-contract.js"
import type { CheckDefinition, CheckEvidence, RepoContractConfig } from "../../../src/types.js"
import { testEnv } from "../../helpers/test-env.js"
import { testSpawn } from "../../helpers/test-spawn.js"

const TOKEN = "ghp_0123456789abcdefTOKEN"
const pass = () => ({ outcome: "pass" as const, rationale: "ok" })

function echo(script: string, extra: Partial<CheckDefinition> = {}): CheckDefinition {
  return { run: [process.execPath, "-e", script], policy: pass, ...extra }
}

async function run(
  checks: Record<string, CheckDefinition>,
  more: Partial<RepoContractConfig> = {},
): Promise<Record<string, CheckEvidence>> {
  const { evidence } = await runRepoContract({
    spawn: testSpawn,
    env: { ...testEnv, GITHUB_TOKEN: TOKEN },
    checks,
    ...more,
  })
  return evidence.checks
}

describe("getIsSecretEnvName", () => {
  it.each([
    "GITHUB_TOKEN",
    "NPM_TOKEN",
    "AWS_SECRET_ACCESS_KEY",
    "DB_PASSWORD",
    "PGPASSWORD",
    "SSH_PASSPHRASE",
    "PRIVATE_KEY",
    "GOOGLE_APPLICATION_CREDENTIALS",
    "OPENAI_API_KEY",
    "APIKEY",
    "AWS_ACCESS_KEY_ID",
    "AUTHORIZATION",
    "GH_AUTH_TOKEN",
    "SESSION_COOKIE",
    "github_token",
  ])("treats %s as a secret", (name) => {
    expect(getIsSecretEnvName(name)).toBe(true)
  })

  it.each([
    "PATH",
    "HOME",
    "NODE_ENV",
    "CI",
    "MONKEY",
    "KEYBOARD_LAYOUT",
    "SSH_AUTH_SOCK",
    "TERM_SESSION_ID",
  ])("leaves %s alone", (name) => {
    expect(getIsSecretEnvName(name)).toBe(false)
  })
})

describe("secretsFor", () => {
  it("skips a value shorter than eight characters, which would hide ordinary words", () => {
    expect(
      secretsFor({ AUTH_ENABLED: "true", SHORT_TOKEN: "abc1234", DB_PASSWORD: "hunter2!" }, {}),
    ).toEqual(["hunter2!"])
  })

  it("puts a longer secret first, so a shorter one inside it leaves nothing behind", () => {
    expect(secretsFor({ A_TOKEN: "abcdefgh", B_TOKEN: "abcdefghij" }, {})).toEqual([
      "abcdefghij",
      "abcdefgh",
    ])
  })

  it("adds the listed values and drops duplicates", () => {
    expect(secretsFor({ A_TOKEN: "abcdefgh" }, { values: ["abcdefgh", "from-a-file"] })).toEqual([
      "from-a-file",
      "abcdefgh",
    ])
  })

  it("uses the given name test in place of the default", () => {
    expect(
      secretsFor(
        { GITHUB_TOKEN: TOKEN, MY_VALUE: "visible-value" },
        { getIsSecretName: (name) => name === "MY_VALUE" },
      ),
    ).toEqual(["visible-value"])
  })
})

describe("mergeSecrets", () => {
  it("adds each secret's URL-encoded, base64 and base64url forms, longest first", () => {
    const secret = "pa ss/wo+rd?!"
    const base64 = Buffer.from(secret).toString("base64")
    expect(mergeSecrets([[secret]])).toEqual(
      [
        secret,
        encodeURIComponent(secret),
        base64,
        base64.replace(/=+$/, ""),
        Buffer.from(secret).toString("base64url"),
      ].sort((a, b) => b.length - a.length),
    )
  })

  it("encodes text as UTF-8 before base64", () => {
    expect(mergeSecrets([["pässwörd-ünïcode"]])).toContain(
      Buffer.from("pässwörd-ünïcode", "utf8").toString("base64"),
    )
  })

  it("encodes only a secret long enough to hide, so a short value stays visible in every form", () => {
    expect(mergeSecrets([["abc1234"]])).toEqual([])
  })

  it("lists a form shared by two secrets once", () => {
    const merged = mergeSecrets([["abcdefgh"], ["abcdefgh"]])
    expect(merged).toEqual([...new Set(merged)])
    expect(merged).toContain("YWJjZGVmZ2g=")
  })
})

describe("a run hides a secret a check prints encoded", () => {
  it("hides the base64, base64url and URL-encoded forms of a secret-named value", async () => {
    const secret = "s3cr3t+value/with?chars"
    const printed = [
      Buffer.from(secret).toString("base64"),
      Buffer.from(secret).toString("base64url"),
      encodeURIComponent(secret),
    ]
    const checks = await run(
      { encoded: echo(`console.log(${JSON.stringify(printed.join(" "))})`) },
      { env: { ...testEnv, DEPLOY_SECRET: secret } },
    )
    expect(checks.encoded?.stdout).toBe("[redacted] [redacted] [redacted]\n")
  })
})

describe("redactEvidence", () => {
  it("returns the same evidence when there is nothing to hide", () => {
    const evidence = { stdout: "x", stderr: "", command: "c", args: [] } as unknown as CheckEvidence
    expect(redactEvidence(evidence, [])).toBe(evidence)
  })
})

describe("redactEvidence with secrets", () => {
  const base = { stdout: "", stderr: "", command: "run", args: [] } as unknown as CheckEvidence

  it("hides a secret in each argument", () => {
    const evidence = { ...base, args: [`--t=${TOKEN}`, "plain"] } as CheckEvidence
    expect(redactEvidence(evidence, [TOKEN]).args).toEqual(["--t=[redacted]", "plain"])
  })

  it("hides a secret in the spawn error", () => {
    const evidence = { ...base, spawnError: `boom ${TOKEN}` } as CheckEvidence
    expect(redactEvidence(evidence, [TOKEN]).spawnError).toBe("boom [redacted]")
  })

  it("adds no spawn error when there was none", () => {
    const redacted = redactEvidence(base, [TOKEN])
    expect("spawnError" in redacted).toBe(false)
  })
})

describe("redactResult", () => {
  it("returns the same result when there is nothing to hide", () => {
    const result = { outcome: "pass", rationale: "ok", fix: { command: "c" } } as const
    expect(redactResult(result, [])).toBe(result)
  })

  it("hides a secret in a fix's command and docs, each on its own", () => {
    const withCommand = redactResult(
      { outcome: "fail", rationale: "r", fix: { command: `run ${TOKEN}` } },
      [TOKEN],
    )
    expect(withCommand.fix).toEqual({ command: "run [redacted]" })
    const withDocs = redactResult(
      { outcome: "fail", rationale: "r", fix: { docs: `see ${TOKEN}` } },
      [TOKEN],
    )
    expect(withDocs.fix).toEqual({ docs: "see [redacted]" })
    const both = redactResult(
      { outcome: "fail", rationale: `r ${TOKEN}`, fix: { command: "c", docs: "d" } },
      [TOKEN],
    )
    expect(both).toEqual({
      outcome: "fail",
      rationale: "r [redacted]",
      fix: { command: "c", docs: "d" },
    })
  })

  it("adds no fix when there was none", () => {
    expect("fix" in redactResult({ outcome: "pass", rationale: "ok" }, [TOKEN])).toBe(false)
  })
})

describe("a run hides secrets in its evidence", () => {
  it("replaces a secret-named variable's value in stdout, stderr and the arguments", async () => {
    const checks = await run({
      leak: echo(
        "console.log('token=' + process.env.GITHUB_TOKEN); console.error(process.env.GITHUB_TOKEN)",
        {
          run: [
            process.execPath,
            "-e",
            "console.log('token=' + process.env.GITHUB_TOKEN); console.error(process.env.GITHUB_TOKEN)",
            TOKEN,
          ],
        },
      ),
    })
    expect(checks.leak?.stdout).toBe("token=[redacted]\n")
    expect(checks.leak?.stderr).toBe("[redacted]\n")
    expect(checks.leak?.args).not.toContain(TOKEN)
    expect(JSON.stringify(checks)).not.toContain(TOKEN)
  })

  it("hides a value from a check's own env too", async () => {
    const checks = await run({
      own: echo("console.log(process.env.DEPLOY_SECRET)", {
        env: { DEPLOY_SECRET: "s3cr3t-value" },
      }),
    })
    expect(checks.own?.stdout).toBe("[redacted]\n")
  })

  it("keeps JSON output parseable after a value inside it is hidden", async () => {
    const checks = await run({
      json: echo("console.log(JSON.stringify({ token: process.env.GITHUB_TOKEN }))", {
        output: { format: "json" },
      }),
    })
    expect(checks.json?.output).toEqual({
      format: "json",
      success: true,
      value: { token: "[redacted]" },
    })
  })

  it("lets a policy see only the hidden form, so a rationale cannot quote the secret", async () => {
    const { verdict } = await runRepoContract({
      spawn: testSpawn,
      env: { ...testEnv, GITHUB_TOKEN: TOKEN },
      checks: {
        quote: echo("console.log(process.env.GITHUB_TOKEN)", {
          policy: ({ result }) => ({
            outcome: "fail",
            rationale: `printed ${result.stdout.trim()}`,
          }),
        }),
      },
    })
    expect(verdict.checks.quote.rationale).toBe("printed [redacted]")
  })

  it("hides a listed value that no environment variable holds", async () => {
    const checks = await run(
      { file: echo("console.log('key from a file: k-123456789')") },
      { redact: { values: ["k-123456789"] } },
    )
    expect(checks.file?.stdout).toBe("key from a file: [redacted]\n")
  })

  it("keeps output as printed with redact: false", async () => {
    const checks = await run(
      { leak: echo("console.log(process.env.GITHUB_TOKEN)") },
      { redact: false },
    )
    expect(checks.leak?.stdout).toBe(`${TOKEN}\n`)
  })

  it("collects no value to hide with redact: false, so any text stays as printed", async () => {
    const text = "Stryker was here"
    const { evidence, verdict } = await runRepoContract({
      spawn: testSpawn,
      env: { ...testEnv, GITHUB_TOKEN: TOKEN },
      redact: false,
      checks: {
        plain: echo(`console.log(${JSON.stringify(text)})`, {
          policy: () => ({ outcome: "pass", rationale: text }),
        }),
      },
    })
    expect(evidence.checks.plain.stdout).toBe(`${text}\n`)
    expect(verdict.checks.plain.rationale).toBe(text)
  })

  it("hides nothing a check was not given, with inheritEnv: false", async () => {
    const checks = await run({
      alone: echo(`console.log(${JSON.stringify(TOKEN)})`, { inheritEnv: false, env: {} }),
    })
    expect(checks.alone?.stdout).toBe(`${TOKEN}\n`)
  })
})

describe("a run hides secrets in what its policies report", () => {
  it("hides a secret a policy read from a report file, in its rationale and its fix, before onVerdict sees it", async () => {
    const seen: string[] = []
    const { verdict } = await runRepoContract(
      {
        spawn: testSpawn,
        env: { ...testEnv, GITHUB_TOKEN: TOKEN },
        checks: {
          report: echo("", {
            // As a preset does when it reads the report file its command wrote.
            policy: () => ({
              outcome: "fail",
              rationale: `the report says ${TOKEN}`,
              fix: { command: `deploy --token ${TOKEN}` },
            }),
          }),
        },
      },
      { onVerdict: (_id, result) => void seen.push(result.rationale) },
    )
    expect(verdict.checks.report.rationale).toBe("the report says [redacted]")
    expect(verdict.checks.report.fix).toEqual({ command: "deploy --token [redacted]" })
    expect(seen).toEqual(["the report says [redacted]"])
  })

  it("hides one check's secret when another check prints it", async () => {
    const checks = await run({
      owner: echo("", { env: { DEPLOY_SECRET: "s3cr3t-value" } }),
      other: echo("console.log('found s3cr3t-value in a file')", { inheritEnv: false, env: {} }),
    })
    expect(checks.other?.stdout).toBe("found [redacted] in a file\n")
  })

  it("leaves rationales as written with redact: false", async () => {
    const { verdict } = await runRepoContract({
      spawn: testSpawn,
      env: { ...testEnv, GITHUB_TOKEN: TOKEN },
      redact: false,
      checks: { r: echo("", { policy: () => ({ outcome: "pass", rationale: TOKEN }) }) },
    })
    expect(verdict.checks.r.rationale).toBe(TOKEN)
  })
})

describe("a run hides secrets in the errors a policy throws", () => {
  async function rejection(policy: CheckDefinition["policy"]): Promise<unknown> {
    try {
      await runRepoContract({
        spawn: testSpawn,
        env: { ...testEnv, GITHUB_TOKEN: TOKEN },
        checks: { boom: echo("", { policy }) },
      })
    } catch (error) {
      return error
    }
    throw new Error("the run resolved")
  }

  it("hides a secret in a thrown error's message, stack and cause chain, keeping the error itself", async () => {
    const inner = new Error(`inner ${TOKEN}`)
    const thrown = new Error(`bad token ${TOKEN}`, { cause: inner })
    const error = await rejection(() => {
      throw thrown
    })
    expect(error).toBeInstanceOf(PolicyThrewError)
    const cause = (error as PolicyThrewError).cause as Error
    expect(cause).toBe(thrown)
    expect(cause.message).toBe("bad token [redacted]")
    expect(cause.stack).not.toContain(TOKEN)
    expect((cause.cause as Error).message).toBe("inner [redacted]")
    expect(
      JSON.stringify({ m: (error as Error).message, s: (error as Error).stack }),
    ).not.toContain(TOKEN)
  })

  it("hides a secret in a thrown string", async () => {
    const error = (await rejection(() => {
      // A JavaScript policy can throw anything; the run must still hide it.
      const thrownString: unknown = `bad token ${TOKEN}`
      throw thrownString
    })) as PolicyThrewError
    expect(error.cause).toBe("bad token [redacted]")
  })

  it("hides a secret an invalid result echoes back", async () => {
    const error = (await rejection(
      () =>
        ({ outcome: `oops ${TOKEN}`, rationale: "x" }) as unknown as ReturnType<
          CheckDefinition["policy"]
        >,
    )) as PolicyThrewError
    expect((error.cause as Error).message).toContain('got "oops [redacted]"')
  })
})

describe("redactThrown", () => {
  it("does not look inside a thrown value when there are no secrets to hide", () => {
    let reads = 0
    const watched = new Proxy(new Error("plain"), {
      ownKeys(target) {
        reads += 1
        return Reflect.ownKeys(target)
      },
      getOwnPropertyDescriptor(target, key) {
        reads += 1
        return Reflect.getOwnPropertyDescriptor(target, key)
      },
    })
    expect(redactThrown(watched, [])).toBe(watched)
    expect(reads).toBe(0)
  })

  it("follows cause eight levels below the thrown error and leaves a deeper one as it is", () => {
    const chain = Array.from(
      { length: 10 },
      (_, level) => new Error(`level ${String(level)} ${TOKEN}`),
    )
    for (const [level, error] of chain.entries()) {
      if (level > 0)
        Object.defineProperty(chain[level - 1], "cause", { value: error, writable: true })
    }
    redactThrown(chain[0], [TOKEN])
    expect(chain.map((error) => error.message)).toEqual([
      ...Array.from({ length: 9 }, (_, level) => `level ${String(level)} [redacted]`),
      `level 9 ${TOKEN}`,
    ])
  })

  it("hides a secret in an AggregateError's errors and an error's own string fields, and survives a cycle", () => {
    const loop = new Error(`a ${TOKEN}`) as Error & { self?: unknown; detail?: string }
    loop.self = loop
    loop.detail = `field ${TOKEN}`
    const aggregate = new AggregateError([loop, `text ${TOKEN}`], `all ${TOKEN}`, { cause: loop })
    redactThrown(aggregate, [TOKEN])
    expect(aggregate.message).toBe("all [redacted]")
    expect(loop.message).toBe("a [redacted]")
    expect(loop.detail).toBe("field [redacted]")
    expect(aggregate.errors[1]).toBe("text [redacted]")
  })

  it("leaves an object that is not an error untouched, even inside an error, so a caller's own object never changes", () => {
    const config = { token: `cfg ${TOKEN}`, nested: { header: `Bearer ${TOKEN}` } }
    const error = Object.assign(new Error(`failed with ${TOKEN}`), { config })
    redactThrown(error, [TOKEN])
    expect(error.message).toBe("failed with [redacted]")
    expect(config).toEqual({ token: `cfg ${TOKEN}`, nested: { header: `Bearer ${TOKEN}` } })
    const thrown = { message: `plain ${TOKEN}` }
    expect(redactThrown(thrown, [TOKEN])).toBe(thrown)
    expect(thrown.message).toBe(`plain ${TOKEN}`)
  })

  it("never calls a getter, and leaves a read-only field as it is", () => {
    let calls = 0
    const error = new Error(`x ${TOKEN}`)
    Object.defineProperty(error, "computed", {
      get: () => {
        calls += 1
        throw new Error("getter ran")
      },
    })
    Object.defineProperty(error, "fixed", { value: `ro ${TOKEN}`, writable: false })
    expect(() => redactThrown(error, [TOKEN])).not.toThrow()
    expect(calls).toBe(0)
    expect(error.message).toBe("x [redacted]")
    expect((error as Error & { fixed: string }).fixed).toBe(`ro ${TOKEN}`)
  })

  it("keeps a thrown Proxy as it is when its traps throw", () => {
    const trap = () => {
      throw new Error("trap")
    }
    const proxy = new Proxy(new Error(`p ${TOKEN}`), {
      get: trap,
      getOwnPropertyDescriptor: trap,
      ownKeys: trap,
    })
    expect(redactThrown(proxy, [TOKEN])).toBe(proxy)
  })

  it("follows errors no deeper than cause: eight levels, then it stops", () => {
    const chain = Array.from(
      { length: 10 },
      (_, level) => new AggregateError([], `level ${String(level)} ${TOKEN}`),
    )
    for (const [level, error] of chain.entries()) {
      if (level > 0) chain[level - 1]?.errors.push(error)
    }
    redactThrown(chain[0], [TOKEN])
    expect(chain.map((error) => error.message)).toEqual([
      ...Array.from({ length: 9 }, (_, level) => `level ${String(level)} [redacted]`),
      `level 9 ${TOKEN}`,
    ])
  })

  it("visits an error once even when its cause leads back to it", () => {
    let visits = 0
    const target = new Error("clean")
    const proxy = new Proxy(target, {
      ownKeys: (inner) => {
        visits += 1
        return Reflect.ownKeys(inner)
      },
    })
    Object.defineProperty(target, "cause", { value: proxy, writable: true })
    redactThrown(proxy, [TOKEN])
    expect(visits).toBe(1)
  })

  it("skips a field whose descriptor cannot be read and goes on with the rest", () => {
    const target = Object.assign(new Error("clean"), { odd: "x", later: `then ${TOKEN}` })
    const proxy = new Proxy(target, {
      getOwnPropertyDescriptor: (inner, key) =>
        key === "odd" ? undefined : Reflect.getOwnPropertyDescriptor(inner, key),
    })
    redactThrown(proxy, [TOKEN])
    expect(target.later).toBe("then [redacted]")
  })

  it("follows an array only under errors, and ignores an errors field that is not an array", () => {
    const inner = new Error(`inner ${TOKEN}`)
    const error = Object.assign(new Error("clean"), {
      list: [inner],
      errors: 42,
      later: `then ${TOKEN}`,
    })
    redactThrown(error, [TOKEN])
    expect(inner.message).toBe(`inner ${TOKEN}`)
    expect(error.later).toBe("then [redacted]")
  })

  it("leaves a read-only field that can be redefined as it is, and goes on with the rest", () => {
    const error = new Error("clean")
    Object.defineProperty(error, "fixed", {
      value: `ro ${TOKEN}`,
      writable: false,
      configurable: true,
      enumerable: true,
    })
    Object.assign(error, { later: `then ${TOKEN}` })
    redactThrown(error, [TOKEN])
    expect((error as Error & { fixed: string }).fixed).toBe(`ro ${TOKEN}`)
    expect((error as Error & { later: string }).later).toBe("then [redacted]")
  })

  it("rewrites nothing when no field holds a secret", () => {
    let definitions = 0
    const proxy = new Proxy(new Error("clean"), {
      defineProperty: (inner, key, descriptor) => {
        definitions += 1
        return Reflect.defineProperty(inner, key, descriptor)
      },
    })
    redactThrown(proxy, [TOKEN])
    expect(definitions).toBe(0)
  })

  it("leaves a frozen error and a non-string value as they are", () => {
    const frozen = Object.freeze(new Error(`f ${TOKEN}`))
    expect(redactThrown(frozen, [TOKEN])).toBe(frozen)
    expect(frozen.message).toBe(`f ${TOKEN}`)
    expect(redactThrown(42, [TOKEN])).toBe(42)
    expect(redactThrown(`x ${TOKEN}`, [])).toBe(`x ${TOKEN}`)
  })
})

describe("a run still wraps a policy's error that resists reading", () => {
  async function wrapped(thrown: unknown): Promise<unknown> {
    return runRepoContract({
      spawn: testSpawn,
      env: { ...testEnv, GITHUB_TOKEN: TOKEN },
      checks: {
        odd: echo("", {
          policy: () => {
            throw thrown
          },
        }),
      },
    }).then(
      () => undefined,
      (error: unknown) => error,
    )
  }

  it("gives PolicyThrewError for an error whose getter throws", async () => {
    const error = new Error("with getter")
    Object.defineProperty(error, "boom", {
      get: () => {
        throw new Error("getter ran")
      },
    })
    const result = await wrapped(error)
    expect(result).toBeInstanceOf(PolicyThrewError)
    expect((result as PolicyThrewError).cause).toBe(error)
  })

  it("gives PolicyThrewError for a Proxy whose get trap throws", async () => {
    const proxy = new Proxy(new TypeError(`p ${TOKEN}`), {
      get: () => {
        throw new Error("trap")
      },
    })
    const result = await wrapped(proxy)
    expect(result).toBeInstanceOf(PolicyThrewError)
    expect((result as PolicyThrewError).cause).toBe(proxy)
  })

  it("leaves the caller's config object unchanged after the run", async () => {
    const config = { token: TOKEN }
    await wrapped(Object.assign(new Error(`bad ${TOKEN}`), { config }))
    expect(config).toEqual({ token: TOKEN })
  })
})

describe("redact is validated", () => {
  it.each([
    [
      "a string",
      "yes",
      "redact must be false or an object with getIsSecretName and values, got string.",
    ],
    ["true", true, "redact must be false or an object with getIsSecretName and values, got true."],
    [
      "an array",
      [],
      "redact must be false or an object with getIsSecretName and values, got array.",
    ],
    [
      "a non-function names",
      { getIsSecretName: "TOKEN" },
      "redact.getIsSecretName must be a function that takes a variable name and returns true for a secret.",
    ],
    ["a non-array values", { values: "abc" }, "redact.values must be an array of strings."],
    ["a non-string value", { values: [1] }, "redact.values must be an array of strings."],
  ])("rejects %s", async (_label, redact, message) => {
    await expect(
      run({ a: echo("") }, { redact: redact as RepoContractConfig["redact"] }),
    ).rejects.toThrow(new InvalidRepoContractConfigError(message))
  })
})

describe("redact.hex and redact.emails through a run", () => {
  const hex = Buffer.from(TOKEN).toString("hex")
  const print = `console.log(${JSON.stringify(`${hex} by dev@example.com`)})`

  it("leaves hex and email addresses alone by default", async () => {
    const { a } = await run({ a: echo(print) })
    expect(a?.stdout).toContain(hex)
    expect(a?.stdout).toContain("dev@example.com")
  })

  it("hides the hex form with hex: true and addresses with emails: true", async () => {
    const { a } = await run({ a: echo(print) }, { redact: { hex: true, emails: true } })
    expect(a?.stdout).not.toContain(hex)
    expect(a?.stdout).not.toContain("dev@example.com")
    expect(a?.stdout).toContain("[redacted-email]")
  })

  it("hides nothing with redact: false", async () => {
    const { a } = await run({ a: echo(print) }, { redact: false })
    expect(a?.stdout).toContain(hex)
    expect(a?.stdout).toContain("dev@example.com")
  })
})

describe("what redaction leaves as written", () => {
  it("leaves a report file a check writes on disk as the tool wrote it, while its stdout is hidden", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rc-redact-disk-"))
    try {
      const file = join(dir, "report.txt")
      const script = `require("node:fs").writeFileSync(${JSON.stringify(file)}, process.env.GITHUB_TOKEN); console.log(process.env.GITHUB_TOKEN)`
      const { a } = await run({ a: echo(script, { env: { GITHUB_TOKEN: TOKEN } }) })
      expect(a?.stdout).not.toContain(TOKEN)
      expect(await readFile(file, "utf8")).toBe(TOKEN)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it("leaves a secret encoded together with text the run cannot predict", async () => {
    const mixed = Buffer.from(`prefix-${TOKEN}`).toString("base64")
    const { a } = await run({
      a: echo(`console.log(${JSON.stringify(mixed)})`, { env: { GITHUB_TOKEN: TOKEN } }),
    })
    expect(a?.stdout).toContain(mixed)
  })
})
