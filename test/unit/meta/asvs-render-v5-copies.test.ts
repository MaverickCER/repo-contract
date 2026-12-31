// The ASVS renderer, its guard and the naming checker are fleet copies (asvs-render v5): every package holds the same
// bytes. This pins each by its full sha256, so an edit here fails instead of drifting. A change goes to the coordinator
// as a diff and comes back in a new handoff folder.
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = path.resolve(import.meta.dirname, "../../..")
/** From asvs-render v5's SHA256SUMS (_briefs/program-v010/handoffs/asvs-render-v5/, SUMS d2d872ec…). */
const COPIES = [
  ["scripts/asvs-render.mjs", "6d3c1f8bd7ff942dac4b6913678717652205df7632ffcf926a95b0e2c2be6d98"],
  ["scripts/asvs-guard.mjs", "7133e361ab3ad897d9cfa6747eb7c9dcde28b87a67b5b947e81c76f05158da21"],
  ["scripts/asvs-render.d.mts", "0c146ebe1602754e4baabd9d061863f3759e6d835370f5777e206e0565dffaa4"],
  ["scripts/asvs-guard.d.mts", "5106a5355ec9631bff311414a8359cd55658e829f98ccdd535de816bfa26b880"],
  [
    "test/support/naming/check-verb-first.mjs",
    "4a16364c1ea1d8d65386600c844bb94164c0e1073e8794272e188d838b6ee92d",
  ],
  [
    "test/support/naming/naming-verbs.txt",
    "398c422a76f0c073630095b28ea23baff39161de62a6a2b314491b9cf4f9d938",
  ],
  [
    "test/support/naming/wordnet-verbs.txt",
    "f33511a90b18ac6b411a05f6412c13ba78cd413d9e12780d1901367e35ed4a54",
  ],
] as const

describe("asvs-render v5 copies", () => {
  it.each(COPIES)("%s is the fleet copy, byte for byte", (file, want) => {
    const sha = createHash("sha256")
      .update(readFileSync(path.join(ROOT, file)))
      .digest("hex")
    expect(sha, `${file} differs from asvs-render v5: copy it again, never edit it`).toBe(want)
  })
})
