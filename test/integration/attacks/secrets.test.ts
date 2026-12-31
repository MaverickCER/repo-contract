/**
 * Threat model row 6 (SECURITY.md, CI secrets, information disclosure). The attacker controls a tool's output and
 * knows the redaction rules: they print a secret as written and in the encodings the run is documented to hide,
 * and read a variable the check was not given. The promise: with `inheritEnv: false` a check gets only the
 * variables it names, and a secret value is hidden in evidence and rationales as written and in its URL, base64,
 * base64url and Basic-auth forms. (A secret mixed with text the run cannot predict, or in another encoding, still
 * shows: SECURITY.md lists that limit.)
 */
import { describe, expect, it } from "vitest"
import { serializeRun } from "../../../src/report/render-summary.js"
import { runRepoContract } from "../../../src/run-repo-contract.js"
import { testSpawn } from "../../helpers/test-spawn.js"
import { SECRET } from "./helpers.js"

const node = process.execPath
const env = { ...process.env, ATTACK_API_TOKEN: SECRET, CI_USER: "builder" }

const forms = [
  SECRET,
  encodeURIComponent(SECRET),
  Buffer.from(SECRET).toString("base64"),
  Buffer.from(SECRET).toString("base64").replace(/=+$/, ""),
  Buffer.from(SECRET).toString("base64url"),
  Buffer.from(`builder:${SECRET}`).toString("base64"),
]

describe("attack: a tool that prints the secrets it was given", () => {
  it("cannot get a secret into the evidence, the rationale or the written report in a documented form", async () => {
    const script = `const s = process.env.ATTACK_API_TOKEN; const forms = ${JSON.stringify(forms.slice(1))};
      process.stdout.write(s + "\\n" + forms.join("\\n")); process.stderr.write("Authorization: Bearer " + s)`
    const run = await runRepoContract({
      checks: {
        leak: {
          run: [node, "-e", script],
          policy: ({ result }) => ({ outcome: "fail", rationale: `tool said ${result.stdout}` }),
        },
      },
      spawn: testSpawn,
      env,
    })
    const written = JSON.stringify(serializeRun(run))
    for (const form of forms) expect(written).not.toContain(form)
    expect(run.verdict.checks.leak.rationale).not.toContain(SECRET)
  })

  it("gives a check with inheritEnv: false none of the variables it did not name", async () => {
    const { evidence } = await runRepoContract({
      checks: {
        bare: {
          run: [node, "-e", "process.stdout.write(String(process.env.ATTACK_API_TOKEN))"],
          inheritEnv: false,
          env: { PATH: process.env.PATH ?? "" },
          policy: () => ({ outcome: "pass", rationale: "ran" }),
        },
      },
      spawn: testSpawn,
      env,
    })
    expect(evidence.checks.bare.stdout).toBe("undefined")
  })
})
