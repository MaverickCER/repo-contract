// The pollution helper and finder are fleet copies (pollution v6): every package holds the same bytes. This pins each
// by its full sha256, so an edit in one package fails here instead of drifting. Set HELPER and FINDER to where this
// package keeps them; the sha256 values never change per package.
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = path.resolve(import.meta.dirname, "../../..")
const HELPER = "test/helpers/polluted-prototype.ts"
const FINDER = "test/helpers/prototype-writes.ts"
/** From pollution v6's SHA256SUMS (_briefs/program-v010/handoffs/pollution-v6/). */
const COPIES = [
  [HELPER, "f9479c323db965714484888f9b8991fbe7069de171a87f7c1f027efa4d7c9d0f"],
  [FINDER, "1c107dca882f103c7616a2375ba824e6cdfa186a2e5d48667d1be898c2d811a1"],
] as const

describe("pollution v6 copies", () => {
  it.each(COPIES)("%s is the fleet copy, byte for byte", (file, want) => {
    const sha = createHash("sha256")
      .update(readFileSync(path.join(ROOT, file)))
      .digest("hex")
    expect(sha, `${file} differs from pollution v6: copy it again, never edit it`).toBe(want)
  })
})
