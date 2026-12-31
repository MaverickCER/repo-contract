# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **160 exports** per operation, routing the work through `repo-contract` adds **1.48 s** per operation. Against a bare-minimum baseline, that is **596× the baseline**. Overall, it grows O(n) with workload size (measured exponent 1.03). At list prices that is on the order of **~$1 – $10 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (160 exports) | Largest (1280 exports) |
| --- | --- | --- |
| Added latency per operation | 1.48 s | 11.7 s |
| Added latency, relative to baseline | 596× baseline | 925× baseline |
| Added CPU time per operation | 2.42 s | 18.4 s |
| Added memory per operation (heap delta) | 101.0 MiB | 76.2 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$1 – $10 | ~$10 – $100 |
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
| 20 | 511 µs | 168 ms | 167 ms | 329× baseline | 262 ms | $0.349 – $2.94 |
| 40 | 702 µs | 333 ms | 332 ms | 474× baseline | 531 ms | $0.692 – $5.97 |
| 80 | 1.20 ms | 644 ms | 642 ms | 534× baseline | 980 ms | $1.92 – $11.02 |
| 160 | 2.49 ms | 1.48 s | 1.48 s | 596× baseline | 2.42 s | $3.09 – $27.19 |
| 320 | 4.47 ms | 2.89 s | 2.89 s | 647× baseline | 4.72 s | $6.01 – $53.10 |
| 640 | 7.08 ms | 5.77 s | 5.77 s | 816× baseline | 8.99 s | $37.91 – $101.05 |
| 1280 | 12.6 ms | 11.7 s | 11.7 s | 925× baseline | 18.4 s | $24.29 – $207.29 |

**How the total grows:** O(n) (linear), exponent 1.03 over 7 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 160 | At 1280 |
| --- | --- | --- | --- | --- | --- | --- |
| `loadApiModel (both API descriptions)` | export | O(n) | O(n) | ✅ matches | 34.9 ms | 177 ms |
| `normalizeApiPackage` | export | O(n log n) | O(n) | 🟡 close (neighbouring class) | 1.23 ms | 7.37 ms |
| `classifyContractChanges (with type-assignability probing)` | export | O(n) | O(n) | ✅ matches | 1.39 s | 11.5 s |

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

**Measured: O(n)** (exponent 0.73, 7 sizes): ✅ matches.

| exports | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 8.74 ms | 10.5 ms | 33.5 ms | 1.6 MiB | 114 |
| 40 | 15.4 ms | 16.0 ms | 57.9 ms | 2.9 MiB | 65 |
| 80 | 23.2 ms | 26.4 ms | 73.3 ms | 5.5 MiB | 43 |
| 160 | 34.9 ms | 36.0 ms | 88.0 ms | 10.5 MiB | 29 |
| 320 | 54.4 ms | 65.3 ms | 111 ms | 20.0 MiB | 18 |
| 640 | 93.4 ms | 103 ms | 183 ms | 38.5 MiB | 11 |
| 1280 | 177 ms | 187 ms | 302 ms | 24.8 MiB | 6 |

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

**Measured: O(n)** (exponent 0.72, 7 sizes): 🟡 close (neighbouring class).

| exports | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 408 µs | 441 µs | 1.30 ms | 65.7 KiB | 2,451 |
| 40 | 659 µs | 721 µs | 1.57 ms | 128.8 KiB | 1,517 |
| 80 | 1.10 ms | 4.16 ms | 4.08 ms | 252.4 KiB | 912 |
| 160 | 1.23 ms | 2.02 ms | 4.17 ms | 492.1 KiB | 813 |
| 320 | 2.09 ms | 3.52 ms | 7.47 ms | 986.5 KiB | 478 |
| 640 | 3.94 ms | 4.21 ms | 15.2 ms | 1.8 MiB | 254 |
| 1280 | 7.37 ms | 8.39 ms | 29.1 ms | 3.6 MiB | 136 |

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
| 20 | 147 ms | 155 ms | 218 ms | 53.7 MiB | 7 |
| 40 | 311 ms | 314 ms | 481 ms | 97.4 MiB | 3 |
| 80 | 614 ms | 619 ms | 925 ms | 178.4 MiB | 2 |
| 160 | 1.39 s | 1.40 s | 2.21 s | 85.1 MiB | 1 |
| 320 | 2.77 s | 2.78 s | 4.28 s | 414.3 MiB | 0 |
| 640 | 5.66 s | 5.76 s | 8.93 s | 375.1 MiB | 0 |
| 1280 | 11.5 s | 11.5 s | 18.0 s | 337.0 MiB | 0 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 160 exports** (whole operation: 1.48 s)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `classify-contract-changes` | 1 | 1.39 s | 1.39 s | 94% |
| `load-api-model` | 1 | 34.9 ms | 34.9 ms | 2.4% |
| `normalize-api-package` | 1 | 1.23 ms | 1.23 ms | 0.1% |
| _unattributed_ |  |  | 54.1 ms | 3.6% |

**At 1280 exports** (whole operation: 11.7 s)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `classify-contract-changes` | 1 | 11.5 s | 11.5 s | 98% |
| `load-api-model` | 1 | 177 ms | 177 ms | 1.5% |
| `normalize-api-package` | 1 | 7.37 ms | 7.37 ms | 0.1% |
| _unattributed_ |  |  | 8.79 ms | 0.1% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time. Override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-31T21:49:03.786Z` → `2026-12-31T21:52:48.228Z` (224 s), ci: CI (run 53041470117)
- Machine: INTEL(R) XEON(R) PLATINUM 8573C, 4 logical core(s) (2 physical), 15982 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `43a3eaa003c81667a40295e5916d58cbf73a07de` on `feat/mutation-queue-lease`
- Sizes: 20, 40, 80, 160, 320, 640, 1280 exports: One exported function in the package's public API. 160 is a mid-sized library's surface; the ladder reaches 1,280. It stops there, not at 10,240, because every size compiles a real synthetic TypeScript package and runs API Extractor over it. This takes minutes at the largest sizes.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware. They also show how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

