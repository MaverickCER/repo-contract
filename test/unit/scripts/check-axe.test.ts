import { createRequire } from "node:module"
import { describe, expect, it } from "vitest"
import { createAxeFindings, WCAG_22_AA_TAGS } from "../../../scripts/check-axe.mjs"

describe("check-axe", () => {
  it("asks for every WCAG 2.0, 2.1 and 2.2 tag at levels A and AA, and nothing above AA", () => {
    expect([...WCAG_22_AA_TAGS].sort()).toEqual(
      ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"].sort(),
    )
  })

  it("reaches axe-core's WCAG 2.2 AA rule, which pa11y's axe runner never asks for", () => {
    const axe = createRequire(import.meta.url)("axe-core") as {
      getRules: (tags?: string[]) => { ruleId: string }[]
    }
    const reached = new Set(axe.getRules([...WCAG_22_AA_TAGS]).map((rule) => rule.ruleId))
    expect(reached.has("target-size")).toBe(true)
    // pa11y 10 maps WCAG2AA to these tags (node_modules/pa11y/lib/runners/axe.js), without the 2.2 ones.
    const pa11yTags = ["wcag2a", "wcag21a", "wcag2aa", "wcag21aa", "best-practice"]
    expect(axe.getRules(pa11yTags).some((rule) => rule.ruleId === "target-size")).toBe(false)
  })

  it("makes one error finding per element, naming the rule, the page and the element", () => {
    const findings = createAxeFindings(
      [
        {
          id: "target-size",
          help: "All touch targets must be 24px large, or leave sufficient space",
          nodes: [
            { target: ["nav", "a.small"], html: '<a class="small">x</a>' },
            { target: ["#close"], html: '<button id="close">×</button>' },
          ],
        },
      ],
      "docs/index.html",
    )
    expect(findings).toEqual([
      {
        code: "axe:target-size",
        type: "error",
        message: "All touch targets must be 24px large, or leave sufficient space",
        context: '<a class="small">x</a>',
        selector: "nav a.small",
        page: "docs/index.html",
      },
      {
        code: "axe:target-size",
        type: "error",
        message: "All touch targets must be 24px large, or leave sufficient space",
        context: '<button id="close">×</button>',
        selector: "#close",
        page: "docs/index.html",
      },
    ])
  })

  it("makes no finding when axe reports no violation", () => {
    expect(createAxeFindings([], "docs/brief.html")).toEqual([])
  })
})
