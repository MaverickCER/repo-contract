// Forms a secret takes when a tool prints it with other text (Basic auth), as hex, and the opt-in
// hiding of email addresses in evidence.
import { describe, expect, it } from "vitest"
import {
  getIsUsernameEnvName,
  mergeSecrets,
  redactEvidence,
  secretsFor,
} from "../../../src/execution/redact.js"
import { spawnCheck } from "../../../src/execution/spawn-check.js"
import type { CheckDefinition, CheckEvidence } from "../../../src/types.js"
import { testEnv } from "../../helpers/test-env.js"
import { testSpawn } from "../../helpers/test-spawn.js"

const TOKEN = "ghp_0123456789abcdefTOKEN"
const base = { stdout: "", stderr: "", command: "run", args: [] } as unknown as CheckEvidence

describe("getIsUsernameEnvName", () => {
  it.each(["USER", "USERNAME", "NPM_USER", "REGISTRY_USERNAME", "ci_login", "LOGIN"])(
    "reads %s as a username",
    (name) => {
      expect(getIsUsernameEnvName(name)).toBe(true)
    },
  )

  it.each(["USER_AGENT", "SUPERUSER_ID", "USERPROFILE", "PATH", "LOGIN_SHELL", "XUSER"])(
    "leaves %s alone",
    (name) => {
      expect(getIsUsernameEnvName(name)).toBe(false)
    },
  )
})

describe("secretsFor with a username variable", () => {
  it("adds user:secret for each username and secret", () => {
    const found = secretsFor({ NPM_USER: "deploy-bot", NPM_TOKEN: TOKEN }, {})
    expect(found).toEqual([`deploy-bot:${TOKEN}`, TOKEN])
  })

  it("pairs every username with every secret", () => {
    const found = secretsFor(
      { A_USER: "alice", B_USERNAME: "bobby", A_TOKEN: "abcdefgh", B_TOKEN: "ijklmnop" },
      {},
    )
    expect(found).toEqual(
      expect.arrayContaining([
        "alice:abcdefgh",
        "alice:ijklmnop",
        "bobby:abcdefgh",
        "bobby:ijklmnop",
        "abcdefgh",
        "ijklmnop",
      ]),
    )
    expect(found).toHaveLength(6)
  })

  it("pairs a username with a value the config lists", () => {
    expect(secretsFor({ USER: "alice" }, { values: ["from-a-file"] })).toEqual([
      "alice:from-a-file",
      "from-a-file",
    ])
  })

  it("adds nothing when the username value is empty", () => {
    expect(secretsFor({ NPM_USER: "", NPM_TOKEN: TOKEN }, {})).toEqual([TOKEN])
  })

  it("adds nothing when no variable holds a username", () => {
    expect(secretsFor({ NPM_TOKEN: TOKEN }, {})).toEqual([TOKEN])
  })

  it("hides the base64 of user:secret in every form once merged", () => {
    const merged = mergeSecrets([secretsFor({ NPM_USER: "deploy-bot", NPM_TOKEN: TOKEN }, {})])
    const header = Buffer.from(`deploy-bot:${TOKEN}`).toString("base64")
    const evidence = {
      ...base,
      stdout: `Authorization: Basic ${header}\nraw ${header.replace(/=+$/, "")}`,
    } as CheckEvidence
    expect(redactEvidence(evidence, merged).stdout).toBe(
      "Authorization: Basic [redacted]\nraw [redacted]",
    )
  })

  it("leaves the base64 of user:secret alone when the env holds no username", () => {
    const merged = mergeSecrets([secretsFor({ NPM_TOKEN: TOKEN }, {})])
    const header = Buffer.from(`deploy-bot:${TOKEN}`).toString("base64")
    expect(redactEvidence({ ...base, stdout: header }, merged).stdout).toBe(header)
  })
})

describe("mergeSecrets hex forms", () => {
  const secret = "pässword-1234"
  const hex = Buffer.from(secret).toString("hex")

  it("adds nothing by default", () => {
    expect(mergeSecrets([[secret]])).not.toContain(hex)
  })

  it("adds the lower and upper case hex of each secret when asked", () => {
    const merged = mergeSecrets([[secret]], { hex: true })
    expect(merged).toContain(hex)
    expect(merged).toContain(hex.toUpperCase())
  })

  it("hides hex in either case in evidence", () => {
    const merged = mergeSecrets([[secret]], { hex: true })
    const evidence = { ...base, stdout: `a ${hex} b ${hex.toUpperCase()}` } as CheckEvidence
    expect(redactEvidence(evidence, merged).stdout).toBe("a [redacted] b [redacted]")
  })

  it("adds no hex for a value too short to hide", () => {
    expect(mergeSecrets([["abc1234"]], { hex: true })).toEqual([])
  })

  it("counts hex once when the secret is already hex", () => {
    const merged = mergeSecrets([["deadbeef"]], { hex: true })
    expect(merged).toEqual([...new Set(merged)])
  })
})

describe("redactEvidence with emails", () => {
  it("keeps the evidence when the option is off, even with an address in it", () => {
    const evidence = { ...base, stdout: "Author: a@b.example" } as CheckEvidence
    expect(redactEvidence(evidence, [])).toBe(evidence)
    expect(redactEvidence(evidence, [], { emails: false })).toBe(evidence)
  })

  it("hides an address in the command, arguments, output and spawn error", () => {
    const evidence = {
      ...base,
      command: "git-for dev@example.com",
      args: ["--author=Jo.Doe+ci@mail.example.co.uk", "plain"],
      stdout: "commit by jo@example.org\nand sam_1@x-y.example",
      stderr: "from <err@example.net>",
      spawnError: "cannot notify boss@example.com",
    } as CheckEvidence
    const out = redactEvidence(evidence, [], { emails: true })
    expect(out.command).toBe("git-for [redacted-email]")
    expect(out.args).toEqual(["--author=[redacted-email]", "plain"])
    expect(out.stdout).toBe("commit by [redacted-email]\nand [redacted-email]")
    expect(out.stderr).toBe("from <[redacted-email]>")
    expect(out.spawnError).toBe("cannot notify [redacted-email]")
  })

  it("leaves text that only looks close to an address", () => {
    const text = "user@localhost @scope/pkg a@.com name@ 1 + 2"
    expect(redactEvidence({ ...base, stdout: text }, [], { emails: true }).stdout).toBe(text)
  })

  it("keeps the full stop after an address that ends a sentence", () => {
    const evidence = { ...base, stdout: "Mail jo@example.com. Or a@b..c" } as CheckEvidence
    expect(redactEvidence(evidence, [], { emails: true }).stdout).toBe(
      "Mail [redacted-email]. Or a@b..c",
    )
  })

  it("leaves an address whose domain is only dots, and trims no further than the @", () => {
    const text = "a@... b@."
    expect(redactEvidence({ ...base, stdout: text }, [], { emails: true }).stdout).toBe(text)
  })

  it("hides secrets and addresses together, secrets first", () => {
    const evidence = { ...base, stdout: `${TOKEN} ${TOKEN}@host.example` } as CheckEvidence
    expect(redactEvidence(evidence, [TOKEN], { emails: true }).stdout).toBe(
      "[redacted] [redacted]@host.example",
    )
  })

  it("adds no spawn error when there was none", () => {
    expect("spawnError" in redactEvidence(base, [], { emails: true })).toBe(false)
  })

  // Measured 2026-12-29, alone, load average 80-90: 3 runs of 449, 524 and 669 ms (max 669 ms); a batch run at load
  // average 145-190 went past the old 2 s bound. The bound is about 15x the max.
  it("scans a long run of address characters in linear time", () => {
    const hostile = `${"a".repeat(200_000)}@${"b.".repeat(50_000)}`
    const started = Date.now()
    redactEvidence({ ...base, stdout: hostile }, [], { emails: true })
    expect(Date.now() - started).toBeLessThan(10_000)
  })
})

describe("spawnCheck with redactEmails", () => {
  const check: CheckDefinition = {
    run: [process.execPath, "-e", "console.log('Author: jo@example.com')"],
    policy: () => ({ outcome: "pass", rationale: "ok" }),
  }
  const execution = { spawn: testSpawn, env: testEnv, shell: false }

  it("hides an address a check prints when the run asks for it", async () => {
    const evidence = await spawnCheck("c", check, undefined, new Set(), {
      ...execution,
      redactEmails: true,
    })
    expect(evidence.stdout).toBe("Author: [redacted-email]\n")
  })

  it("keeps the address when the run does not ask", async () => {
    const evidence = await spawnCheck("c", check, undefined, new Set(), execution)
    expect(evidence.stdout).toBe("Author: jo@example.com\n")
  })
})
