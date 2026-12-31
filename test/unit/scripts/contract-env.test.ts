import { describe, expect, it } from "vitest"
import { createScopedEnv } from "../../../scripts/contract-env.mjs"

describe("createScopedEnv()", () => {
  it("keeps the shell's furniture, Node's settings, CI metadata and the two tokens, and nothing else", () => {
    const env = createScopedEnv({
      PATH: "/usr/bin",
      HOME: "/home/me",
      NODE_OPTIONS: "--max-old-space-size=4096",
      GITHUB_ACTIONS: "true",
      npm_config_cache: "/tmp/npm",
      GH_TOKEN: "t",
      SOCKET_SECURITY_API_KEY: "k",
      NPM_TOKEN: "secret",
      AWS_SECRET_ACCESS_KEY: "secret",
      MY_APP_DATABASE_URL: "postgres://",
      SystemRoot: "C:\\Windows",
    })
    expect(env).toEqual({
      PATH: "/usr/bin",
      HOME: "/home/me",
      NODE_OPTIONS: "--max-old-space-size=4096",
      GITHUB_ACTIONS: "true",
      npm_config_cache: "/tmp/npm",
      GH_TOKEN: "t",
      SOCKET_SECURITY_API_KEY: "k",
      SystemRoot: "C:\\Windows",
    })
  })

  it("withholds GITHUB_STEP_SUMMARY, so a check cannot write to the step summary, and keeps GITHUB_ACTIONS", () => {
    const env = createScopedEnv({
      GITHUB_ACTIONS: "true",
      GITHUB_STEP_SUMMARY: "/home/runner/work/_temp/_runner_file_commands/step_summary_1",
      GITHUB_SHA: "abc",
    })
    expect(env).toEqual({ GITHUB_ACTIONS: "true", GITHUB_SHA: "abc" })
  })

  // Each names a file a GitHub Actions step writes to change what later steps see: their
  // environment, PATH, outputs or saved state. A check that could write one could set them.
  it.each(["GITHUB_ENV", "GITHUB_OUTPUT", "GITHUB_PATH", "GITHUB_STATE"])(
    "withholds %s, so a check cannot change what later workflow steps see",
    (name) => {
      expect(
        createScopedEnv({ GITHUB_ACTIONS: "true", [name]: "/home/runner/work/_temp/file" }),
      ).toEqual({
        GITHUB_ACTIONS: "true",
      })
    },
  )

  it("drops undefined values, as a spawned process cannot receive them", () => {
    expect(createScopedEnv({ PATH: undefined, HOME: "/h" })).toEqual({ HOME: "/h" })
  })
})
