import { describe, expect, it } from "vitest"
import { parseAffectedArgs } from "../../../bin/affected-cli.mjs"
import { parseCacheArgs } from "../../../bin/cache-cli.mjs"
import { parseDoctorArgs } from "../../../bin/doctor-cli.mjs"
import { parseMetricsArgs } from "../../../bin/metrics-cli.mjs"

/**
 * `--` ends the options, as in every POSIX command line. With nothing after it, the command reads as if it were not
 * there; with an argument after it, that argument is unexpected and the error names it.
 */
const PARSERS: readonly [string, (argv: readonly string[]) => unknown, readonly string[]][] = [
  ["affected", parseAffectedArgs, ["--json"]],
  ["cache", parseCacheArgs, ["stats"]],
  ["doctor", parseDoctorArgs, ["--json"]],
  ["metrics", parseMetricsArgs, ["--json"]],
]

describe("a trailing -- ends the options", () => {
  it.each(PARSERS)("%s reads [...args, '--'] as it reads args", (_, parse, args) => {
    expect(parse([...args, "--"])).toEqual(parse(args))
  })

  it.each(PARSERS)("%s reads a lone '--' as no arguments", (name, parse) => {
    const bare = name === "cache" ? ["stats"] : []
    expect(parse([...bare, "--"])).toEqual(parse(bare))
  })

  it.each(PARSERS)("%s still names the argument after '--'", (name, parse) => {
    const bare = name === "cache" ? ["stats"] : []
    expect(parse([...bare, "--", "x"])).toEqual({
      kind: "error",
      message: "unexpected argument 'x'",
    })
  })
})
