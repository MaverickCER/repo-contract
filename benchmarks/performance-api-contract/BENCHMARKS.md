# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **160 exports** per operation, routing the work through `repo-contract` adds **1.16 s** per operation. Against a bare-minimum baseline, that is **591× the baseline**. Overall, it grows O(n) with workload size (measured exponent 1.03). At list prices that is on the order of **~$1 – $10 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (160 exports) | Largest (1280 exports) |
| --- | --- | --- |
| Added latency per operation | 1.16 s | 9.16 s |
| Added latency, relative to baseline | 591× baseline | 930× baseline |
| Added CPU time per operation | 2.01 s | 15.2 s |
| Added memory per operation (heap delta) | 100.0 MiB | 441.5 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$1 – $10 | ~$100 |
| Single-core throughput ceiling of the overhead alone | 1 ops/s | 0 ops/s |

## 1. End-to-end: the package's total impact

Shows what a pull request pays, on every API-contract check, to find out whether the public API changed compatibly. It is compared with the bare minimum of reading the two API descriptions. Both sides start from the same extracted `.api.json` files; the difference is the engine's model loading, normalization and compatibility classification (including its type-assignability probing). This runs on every pull request and every pre-push.

- **Baseline (no package):** Read and JSON-parse the baseline and current API descriptions -- the least anyone would do to look at them.
- **With the package:** Load both API models, normalize them to the public surface, build the reference indexes and classify every change, probing type assignability where needed.

Both sides use empty or minimal functions on purpose. The difference is then the package's own cost, not the cost of the work an application would plug into it. Real applications add their own work on top; this is the floor the package imposes.

**Variables that could change this result**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| exported symbols | swept | The tier axis: how many functions the package's public surface exports. |
| surface shape | fixed at "functions with one parameter each" | Interfaces, classes, generics and overloads add proportionally more per symbol and are not covered. |
| change mix | fixed at "about 6% widened, 6% breaking, 2 removed, 2 added" | A realistic mixed diff rather than 'identical' or 'completely different'; more changes mean more assignability probes. |
| extraction | fixed at "excluded" | Compiling and running API Extractor is a separate, larger cost done once per build; it is generated once per size and not measured here. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

The baseline is an empty or minimal function, so it costs almost nothing. The _relative_ overhead can then look enormous (shown as a multiple of the baseline). Read the absolute columns (time, CPU and dollars added): they are what a bill and a latency budget are made of.

| exports | Baseline | With package | Added | Added vs baseline | Added CPU | Est. $ / 1M ops |
| --- | --- | --- | --- | --- | --- | --- |
| 20 | 405 µs | 137 ms | 137 ms | 339× baseline | 218 ms | $0.285 – $2.45 |
| 40 | 596 µs | 261 ms | 260 ms | 438× baseline | 428 ms | $0.542 – $4.81 |
| 80 | 1.08 ms | 504 ms | 503 ms | 468× baseline | 818 ms | $1.50 – $9.19 |
| 160 | 1.97 ms | 1.16 s | 1.16 s | 591× baseline | 2.01 s | $2.42 – $22.63 |
| 320 | 3.40 ms | 2.20 s | 2.20 s | 649× baseline | 3.67 s | $16.78 – $41.25 |
| 640 | 6.48 ms | 4.53 s | 4.52 s | 699× baseline | 7.52 s | $26.15 – $84.50 |
| 1280 | 9.86 ms | 9.17 s | 9.16 s | 930× baseline | 15.2 s | $65.82 – $170.83 |

**How the total grows:** O(n) (linear), exponent 1.03 over 7 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 160 | At 1280 |
| --- | --- | --- | --- | --- | --- | --- |
| `loadApiModel (both API descriptions)` | export | O(n) | O(n) | ✅ matches | 26.2 ms | 136 ms |
| `normalizeApiPackage` | export | O(n log n) | O(n) | 🟡 close (neighbouring class) | 882 µs | 5.62 ms |
| `classifyContractChanges (with type-assignability probing)` | export | O(n) | O(n) | ✅ matches | 1.06 s | 8.57 s |

### loadApiModel (both API descriptions)

**Why we benchmark it.** The first step of every API-contract check: reading the extracted API descriptions into an in-memory model.

**What poor performance would mean.** Every API check starts slower in proportion to the size of the public surface, and a large model also raises memory use in CI.

**Expected growth: O(n).** Loading parses the JSON description and builds one model item per declaration, so cost is proportional to the size of the surface.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| exported symbols | swept | The tier axis: how many functions the package's public surface exports. |
| surface shape | fixed at "functions with one parameter each" | Interfaces, classes, generics and overloads add proportionally more per symbol and are not covered. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Once per API check, loading both the baseline and the current API description (this function loads both).

**Measured: O(n)** (exponent 0.75, 7 sizes): ✅ matches.

| exports | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 5.93 ms | 7.39 ms | 23.2 ms | 1.6 MiB | 169 |
| 40 | 10.8 ms | 11.7 ms | 41.8 ms | 2.9 MiB | 92 |
| 80 | 16.7 ms | 18.3 ms | 54.1 ms | 5.5 MiB | 60 |
| 160 | 26.2 ms | 27.9 ms | 67.5 ms | 10.5 MiB | 38 |
| 320 | 40.4 ms | 47.8 ms | 83.8 ms | 20.0 MiB | 25 |
| 640 | 72.0 ms | 79.0 ms | 142 ms | 38.6 MiB | 14 |
| 1280 | 136 ms | 147 ms | 238 ms | 24.9 MiB | 7 |

### normalizeApiPackage

**Why we benchmark it.** Reduces the loaded model to the comparable public surface (applying release tags and ordering), so two versions can be diffed symbol by symbol.

**What poor performance would mean.** API checks slow down with the size of the surface, and normalization runs twice per check (baseline and current).

**Expected growth: O(n log n).** It walks every declaration once and sorts members into a canonical order so the two versions line up. So the sort adds a log factor to the linear walk.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| exported symbols | swept | The tier axis: how many functions the package's public surface exports. |
| surface shape | fixed at "functions with one parameter each" | Interfaces, classes, generics and overloads add proportionally more per symbol and are not covered. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Once per API check, normalizing both the baseline and the current model (this function normalizes both).

**Measured: O(n)** (exponent 0.82, 7 sizes): 🟡 close (neighbouring class).

| exports | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 240 µs | 275 µs | 491 µs | 65.2 KiB | 4,163 |
| 40 | 388 µs | 448 µs | 957 µs | 127.1 KiB | 2,578 |
| 80 | 613 µs | 806 µs | 1.35 ms | 247.4 KiB | 1,631 |
| 160 | 882 µs | 1.36 ms | 2.20 ms | 492.1 KiB | 1,134 |
| 320 | 1.60 ms | 2.57 ms | 4.63 ms | 986.4 KiB | 627 |
| 640 | 3.00 ms | 6.03 ms | 11.1 ms | 1.8 MiB | 333 |
| 1280 | 5.62 ms | 9.00 ms | 21.7 ms | 3.6 MiB | 178 |

### classifyContractChanges (with type-assignability probing)

**Why we benchmark it.** Decides, change by change, whether a pull request breaks consumers -- the verdict that gates a release. It also drives the most expensive step, asking the TypeScript compiler whether one type still accepts another.

**What poor performance would mean.** Slower API checks on every pull request, and the cost lands on exactly the large packages that most need the protection. A super-linear classifier would make the check impractical for them.

**Expected growth: O(n).** It matches symbols by name through maps and classifies each difference once. Type-assignability probes happen only for the changed symbols, whose number is a fixed proportion of the surface. So cost is proportional to the size of the surface.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| exported symbols | swept | The tier axis: how many functions the package's public surface exports. |
| surface shape | fixed at "functions with one parameter each" | Interfaces, classes, generics and overloads add proportionally more per symbol and are not covered. |
| change mix | fixed at "about 6% widened, 6% breaking, 2 removed, 2 added" | A realistic mixed diff rather than 'identical' or 'completely different'; more changes mean more assignability probes. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**Deliberately not covered**

- **changes that need the compiler to be conservative**: Rare generic and conditional-type edge cases take slower probing paths; the synthetic surface uses simple parameter types.

**In the end-to-end run:** Once per API check, after both models are normalized.

**Measured: O(n)** (exponent 1.05, 7 sizes): ✅ matches.

| exports | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 114 ms | 119 ms | 177 ms | 53.7 MiB | 9 |
| 40 | 235 ms | 240 ms | 385 ms | 97.4 MiB | 4 |
| 80 | 446 ms | 456 ms | 700 ms | 178.5 MiB | 2 |
| 160 | 1.06 s | 1.12 s | 1.79 s | 84.3 MiB | 1 |
| 320 | 2.06 s | 2.16 s | 3.32 s | 440.4 MiB | 0 |
| 640 | 4.29 s | 4.35 s | 7.07 s | 226.0 MiB | 0 |
| 1280 | 8.57 s | 8.62 s | 14.1 s | 359.8 MiB | 0 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 160 exports** (whole operation: 1.16 s)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `classify-contract-changes` | 1 | 1.06 s | 1.06 s | 91% |
| `load-api-model` | 1 | 26.2 ms | 26.2 ms | 2.3% |
| `normalize-api-package` | 1 | 882 µs | 882 µs | 0.1% |
| _unattributed_ |  |  | 72.7 ms | 6.3% |

**At 1280 exports** (whole operation: 9.17 s)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `classify-contract-changes` | 1 | 8.57 s | 8.57 s | 93% |
| `load-api-model` | 1 | 136 ms | 136 ms | 1.5% |
| `normalize-api-package` | 1 | 5.62 ms | 5.62 ms | 0.1% |
| _unattributed_ |  |  | 455 ms | 5.0% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time. Override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-31T19:46:59.287Z` → `2026-12-31T19:49:56.481Z` (177 s), ci: CI (run 53026047098)
- Machine: Intel(R) Xeon(R) 6973P-C, 4 logical core(s) (2 physical), 15982 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `23ee86f551440fb7d25131ffb32edba01e05fda3` on `feat/mutation-queue-lease`
- Sizes: 20, 40, 80, 160, 320, 640, 1280 exports: One exported function in the package's public API. 160 is a mid-sized library's surface; the ladder reaches 1,280. It stops there, not at 10,240, because every size compiles a real synthetic TypeScript package and runs API Extractor over it. This takes minutes at the largest sizes.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware. They also show how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

