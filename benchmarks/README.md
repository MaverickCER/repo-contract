# Benchmarks

This folder is the performance and cost record of the package. It shows what adopting it costs in
time and money, how each function scales, and where the cost comes from. It is built entirely by
[`internal-package-contract`](https://github.com/MaverickCER/internal-package-contract):

- The package supplies **what to run** (an input).
- The contract **stresses it through ten sizes, measures it, checks the big-O and prices it**.
- The contract writes a **report** and a machine-readable **result** (the output).

Nothing in this folder implements timing, statistics or reporting.

## Read first

| File                                            | For whom     | What it is                                                                               |
| ----------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------- |
| `performance-*/BENCHMARKS.md`                   | Everyone     | The generated report: cost at a glance, end-to-end, per function, attribution.           |
| [READING-BENCHMARKS.md](READING-BENCHMARKS.md)  | Readers      | Why we benchmark, how to read the numbers, and why they are not comparable between runs. |
| [WRITING-BENCHMARKS.md](WRITING-BENCHMARKS.md)  | Contributors | What to test, how, why, and how to document it.                                          |
| `performance-*/suite.mjs` (one per area, below) | Contributors | The input: what this package runs.                                                       |
| `results.json`                                  | Tools        | The output: every measurement and analysis, in a documented shape.                       |

The history page on the project website and the pull-request summaries link back here.

## Five suites, five hot paths

repo-contract is a check-execution engine, so its performance-sensitive surface is internal. Four suites
benchmark the package's own source (`src/`, run through `tsx`). They reach into the repository the way a unit
test does, not the way an external consumer imports it. The startup suite is the exception: module loading is
its subject, so it imports the built `dist/` in a fresh process, and `npm run benchmark:startup` builds first.

| Suite                                                                    | What it measures                                                                                                                 | Unit of `n`       |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| [performance-checks](performance-checks/BENCHMARKS.md)                   | `runChecks`: scheduling and process orchestration. Every check spawns a real, empty process, so the cost is repo-contract's own. | configured checks |
| [performance-policy-evidence](performance-policy-evidence/BENCHMARKS.md) | `buildEvidence` and `runPolicies`: pure in-memory evidence assembly and policy evaluation, with quiet and chatty tool output.    | check results     |
| [performance-api-contract](performance-api-contract/BENCHMARKS.md)       | The API-contract engine (load, normalize, classify with type-assignability) that gates every release.                            | exported symbols  |
| [performance-exceptions](performance-exceptions/BENCHMARKS.md)           | The exception-registry and exception-policy helpers: load, write, reconcile, resolve, evaluate, validate and hash.               | entries           |
| [performance-startup](performance-startup/BENCHMARKS.md)                 | A one-check run in a fresh process: import `dist/index.js` and `dist/presets.js`, load a config of n checks, run one of them.    | configured checks |

Three ladders stop short of 10,240 and say why in their report:

- The checks suite stops at 2,560 (each check spawns a real process).
- The API-contract suite stops at 1,280 (each size compiles a real TypeScript package and runs API
  Extractor).
- The startup suite stops at 640 (each sample starts a fresh node process).

## Commands

```sh
npm run benchmark                   # all five suites -> results.json + BENCHMARKS.md in each
npm run benchmark -- --quick        # smoke test; never commit its output
npm run benchmark -- --only <id>    # run a subset while developing
npm run benchmark:check             # validate the suite's documentation; measures nothing
```

## The input: `suite.mjs`

A suite is plain data plus the functions to run. Import the package's real functions and describe
the arguments to give them at size `n`; the contract does the rest.

```js
import { defineSuite } from "@maverickcer/internal-package-contract/benchmark"
import { parse, validate } from "../dist/index.js"

/** @param {number} n - the size. @returns the input at size `n`: `n` records. */
const makeInput = (n) => Array.from({ length: n }, (_, index) => ({ id: index }))

export default defineSuite({
  package: { name: "my-package", bundleFiles: ["dist/index.js"] },
  workload: { unit: "record", description: "One record in the collection.", typicalN: 640 },

  endToEnd: {
    purpose: "What routing one operation through the package adds over a bare function.",
    baseline: {
      description: "Empty function, no package.",
      call: (n) => n,
      createInput: (n) => [n],
    },
    withPackage: {
      description: "The same work through the package.",
      call: parse,
      createInput: (n) => [makeInput(n)],
    },
    variables: [{ name: "records", how: "swept", description: "The tier axis." }],
  },

  functions: [
    {
      id: "validate",
      name: "validate",
      why: "...",
      poorPerformanceMeans: "...",
      expectedComplexity: "linear",
      complexityReason: "...",
      variables: [{ name: "records", how: "swept", description: "The tier axis." }],
      call: validate, // the imported function under test
      createInput: (n) => [makeInput(n)], // its arguments at size n  ->  validate(...createInput(n))
      inEndToEnd: { callsPerOperation: 1, description: "Once per operation." },
    },
  ],
})
```

| Field                                                                   | Required | Meaning                                                                                       |
| ----------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------- |
| `package.name`, `package.bundleFiles`                                   | yes / no | The package, and the shipped files whose size is reported.                                    |
| `workload.unit`, `workload.description`, `workload.typicalN`            | yes      | What one unit of `n` is, and the size the cost summary quotes (one of the tiers).             |
| `tiers`                                                                 | no       | The size ladder; defaults to `20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240`.            |
| `endToEnd.purpose`, `.baseline`, `.withPackage`, `.variables`           | yes      | The total-impact comparison with empty or minimal functions on both sides.                    |
| `functions[]`                                                           | yes      | One entry per function. Each is documented (below) and runnable.                              |
| `call` + `createInput(n, variantOptions)`                               | one form | The function and its arguments at size `n`. Or use `setup(n)` + `run(ctx)` for stateful work. |
| `fresh`                                                                 | no       | Build new state for every sample (for work that consumes its own input).                      |
| `variants[]`                                                            | no       | Named alternatives (cache hit/miss, input shapes), each measured over the whole ladder.       |
| `tiers` + `tiersReason` (per function)                                  | no       | A shorter ladder for a function that cannot take the largest sizes, with the reason.          |
| `sampling`                                                              | no       | Override warmup/iteration counts for a very slow function.                                    |
| `why`, `poorPerformanceMeans`, `expectedComplexity`, `complexityReason` | yes      | The documentation. `defineSuite` rejects missing or placeholder text.                         |
| `variables[]`, `notCovered[]`                                           | yes / no | Every variable that could change the cost (swept / variant / fixed) and honest gaps.          |
| `inEndToEnd`                                                            | no       | How often one end-to-end operation calls the function, for the attribution section.           |

`expectedComplexity` is one of `constant`, `logarithmic`, `linear`, `linearithmic`, `quadratic`,
`exponential-or-worse`. Return a value that depends on the work; the contract keeps it alive so
nothing is optimized away. Return `timed(ms)` only when an operation is timed elsewhere, such as a
child process.

## The output: `results.json`

`results.json` has three parts. The shape is fixed (`schemaVersion` 3) and checked on every run by
`validateResults`, which `@maverickcer/internal-package-contract/benchmark` also exports.

```text
metadata   package, workload, tiers, environment (CPU, cores, memory, Node), git, bundleSizes,
           costRates, timing, generatedBy
results    one entry per measured group: "end-to-end:baseline", "end-to-end:with-package",
           "end-to-end:overhead", "fn:<id>", "fn:<id>@<variant>"
             tiers.n<size> = { id, status, inputs: { <unit>: size },
                               durationMs{min,median,p95,max,stdDev,iterations},
                               cpuMs{...}, heapDeltaBytes, opsPerSecond, configuration }
analysis   complexity      measured class, exponent and notation per group, with the documented
                           class and an agreement of matches / close / differs
           endToEnd        per size: baseline, with package, added time, added CPU, added memory,
                           estimated cost per million operations
           contribution    per function: calls per operation, estimated time, share of the overhead
           cost            the typical and largest sizes used for the headline numbers
```

Results are not comparable between machines or runs. So history and pull-request summaries look at
**change over time on comparable hardware** and at **changes in growth class**, never at one absolute
number. See [READING-BENCHMARKS.md](READING-BENCHMARKS.md).
