// A lock may be broken only when its holder has certainly ended: on this machine, and no longer running.
import { hostname } from "node:os"
import { afterEach, describe, expect, it, vi, type MockInstance } from "vitest"
import { createHolderText, getIsHolderGone } from "../../../src/helpers/lock-holder.js"

/**
 * Makes `process.kill` fail with a system error code.
 * @param code - the code the error carries.
 * @returns the spy.
 */
function refuseSignals(code: string): MockInstance<typeof process.kill> {
  return vi.spyOn(process, "kill").mockImplementation(() => {
    throw Object.assign(new Error(code), { code })
  })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe("getIsHolderGone", () => {
  it("says a process that is not running has ended", () => {
    const kill = refuseSignals("ESRCH")
    expect(getIsHolderGone({ pid: 4242, host: hostname() })).toBe(true)
    expect(kill).toHaveBeenCalledWith(4242, 0)
  })

  it("never says so of a process that runs under another user", () => {
    refuseSignals("EPERM")
    expect(getIsHolderGone({ pid: 4242, host: hostname() })).toBe(false)
  })

  it("never says so of this process, by the text this process writes", () => {
    expect(getIsHolderGone(JSON.parse(createHolderText("mark")) as object)).toBe(false)
  })

  it.each([
    ["another machine wrote it", { pid: 4242, host: `${hostname()}-other` }],
    ["it names no machine", { pid: 4242 }],
    ["its process id is not a number", { pid: "4242", host: hostname() }],
    ["it names no process", { host: hostname() }],
  ])("never judges a lock when %s", (_reason, held) => {
    const kill = refuseSignals("ESRCH")
    expect(getIsHolderGone(held)).toBe(false)
    expect(kill).not.toHaveBeenCalled()
  })
})
