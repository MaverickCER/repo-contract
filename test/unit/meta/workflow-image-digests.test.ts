// Every container image a workflow runs is pinned by digest, as every action is pinned by commit: a tag can be
// moved to different contents, so a tag pin is not a pin. test/helpers/workflow-images.ts reads each image
// position (container, services.*.image, docker:// actions, *_IMAGE env values, docker run and pull targets) and
// accepts a literal name[:tag]@sha256:<64 hex>, or a whole expression it can prove pinned in the same file:
// env.*_IMAGE outside services and container, matrix.* of the same job, or the managed template's
// needs.ci-options.outputs.*-image chain.
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"
import { findUnpinnedImages } from "../../helpers/workflow-images.js"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
const DIGEST = `sha256:${"a".repeat(64)}`
const PINNED = `docker.io/library/postgres:16@${DIGEST}`
const valuesOf = (source: string) => findUnpinnedImages(source).map((problem) => problem.value)

describe("workflow container images", () => {
  it("pins every image in this repository's workflows by digest", () => {
    const files = execFileSync(
      "git",
      ["ls-files", "--cached", "--others", "--exclude-standard", ".github/workflows", "examples"],
      { cwd: ROOT, encoding: "utf8" },
    )
      .split("\n")
      .filter(
        (file) => /\.ya?ml$/.test(file) && (file.startsWith(".github/") || file.includes("/ci/")),
      )
    const problems = expectNonEmpty(files, "the workflow files").flatMap((file) =>
      findUnpinnedImages(readFileSync(path.join(ROOT, file), "utf8")).map((problem) => ({
        file,
        ...problem,
      })),
    )
    expect(problems).toEqual([])
  })

  it("accepts internal-package-contract's managed template/contract.yml", () => {
    const template = readFileSync(
      path.join(ROOT, "test/fixtures/workflow-images/ipc-template-contract.yml"),
      "utf8",
    )
    expect(template).toContain("needs.ci-options.outputs.postgres-image")
    expect(findUnpinnedImages(template)).toEqual([])
  })
})

const job = (body: string) => `on: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n${body}`

describe("the image digest guard", () => {
  it.each([
    [
      "a tag-only service image",
      job(`    services:\n      db:\n        image: postgres:16\n`),
      "postgres:16",
    ],
    ["a tag-only container", job(`    container: node:24\n`), "node:24"],
    [
      "a docker:// action by tag",
      job(`    steps:\n      - uses: docker://alpine:3.20\n`),
      "alpine:3.20",
    ],
    [
      "a tag in a step's *_IMAGE env",
      job(
        `    steps:\n      - env:\n          REDIS_IMAGE: redis:7\n        run: docker run "$REDIS_IMAGE"\n`,
      ),
      "redis:7",
    ],
    [
      "a docker run target by tag",
      job(`    steps:\n      - run: docker run --rm -p 1:1 redis:7 --flag\n`),
      "redis:7",
    ],
    [
      "a partial expression",
      job(
        `    strategy:\n      matrix:\n        version: ["16"]\n    services:\n      db:\n        image: postgres:\${{ matrix.version }}\n`,
      ),
      "postgres:${{ matrix.version }}",
    ],
    [
      "an env expression in services, where GitHub gives no env context",
      `on: push\nenv:\n  PG_IMAGE: ${PINNED}\njobs:\n  test:\n    runs-on: ubuntu-latest\n    services:\n      db:\n        image: \${{ env.PG_IMAGE }}\n`,
      "${{ env.PG_IMAGE }}",
    ],
    ["an input", job(`    container: \${{ inputs.image }}\n`), "${{ inputs.image }}"],
    [
      "an expression in uses",
      job(`    steps:\n      - uses: docker://\${{ matrix.image }}\n`),
      "${{ matrix.image }}",
    ],
    [
      "another job's needs output",
      job(`    services:\n      db:\n        image: \${{ needs.other-job.outputs.x-image }}\n`),
      "${{ needs.other-job.outputs.x-image }}",
    ],
  ])("refuses %s", (_name, source, value) => {
    expect(valuesOf(source)).toEqual([value])
  })

  it("reads a flow list item by item, reporting exactly the tagged item", () => {
    const source = job(
      `    strategy:\n      matrix:\n        image: [${PINNED}, postgres:17]\n    container: \${{ matrix.image }}\n`,
    )
    expect(valuesOf(source)).toEqual(["postgres:17"])
  })

  it("reads a block list item by item, include entries too", () => {
    const source = job(
      `    strategy:\n      matrix:\n        image:\n          - ${PINNED}\n          - postgres:15-alpine\n        include:\n          - image: mongo:8\n    container: \${{ matrix.image }}\n`,
    )
    expect(valuesOf(source)).toEqual(["postgres:15-alpine", "mongo:8"])
  })

  it("judges each job's matrix on its own", () => {
    const source = `on: push\njobs:\n  pinned:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        image: [${PINNED}]\n    container: \${{ matrix.image }}\n  tagged:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        image: [postgres:16]\n    container: \${{ matrix.image }}\n`
    expect(findUnpinnedImages(source).map(({ at, value }) => [at.split(".")[1], value])).toEqual([
      ["tagged", "postgres:16"],
    ])
  })

  it("reports exactly the tagged value in the managed template's SERVICES map", () => {
    const template = readFileSync(
      path.join(ROOT, "test/fixtures/workflow-images/ipc-template-contract.yml"),
      "utf8",
    )
    const tagged = template.replace(/mongodb8: '[^']*'/, "mongodb8: 'docker.io/library/mongo:8'")
    expect(tagged).not.toBe(template)
    expect([...new Set(valuesOf(tagged))]).toEqual(["docker.io/library/mongo:8"])
  })

  it.each([
    ["a literal digest", job(`    services:\n      db:\n        image: ${PINNED}\n`)],
    ["a digest with no tag", job(`    container: postgres@${DIGEST}\n`)],
    [
      "a step env *_IMAGE used by docker run",
      job(
        `    steps:\n      - env:\n          REDIS_IMAGE: redis:7@${DIGEST}\n        run: docker run --name r "$REDIS_IMAGE"\n`,
      ),
    ],
    [
      "env.*_IMAGE passed on to a step's env",
      `on: push\nenv:\n  REDIS_IMAGE: redis:7@${DIGEST}\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - env:\n          DB_IMAGE: \${{ env.REDIS_IMAGE }}\n        run: docker run "$DB_IMAGE"\n`,
    ],
    [
      "an all-pinned list",
      job(
        `    strategy:\n      matrix:\n        image: [${PINNED}, mongo:8@${DIGEST}]\n    container: \${{ matrix.image }}\n`,
      ),
    ],
  ])("accepts %s", (_name, source) => {
    expect(findUnpinnedImages(source)).toEqual([])
  })
})
