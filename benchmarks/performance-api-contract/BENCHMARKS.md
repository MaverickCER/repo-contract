# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **160 exports** per operation, routing the work through `repo-contract` adds **1.72 s** per operation. Against a bare-minimum baseline, that is **686× the baseline**. Overall, it grows O(n) with workload size (measured exponent 1.04). At list prices that is on the order of **~$10 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (160 exports) | Largest (1280 exports) |
| --- | --- | --- |
| Added latency per operation | 1.72 s | 13.9 s |
| Added latency, relative to baseline | 686× baseline | 1,140× baseline |
| Added CPU time per operation | 2.56 s | 20.0 s |
| Added memory per operation (heap delta) | 89.1 MiB | 437.7 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$10 | ~$100 |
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
| 20 | 470 µs | 211 ms | 211 ms | 449× baseline | 321 ms | $0.439 – $3.61 |
| 40 | 696 µs | 396 ms | 395 ms | 569× baseline | 594 ms | $0.823 – $6.68 |
| 80 | 1.20 ms | 769 ms | 768 ms | 641× baseline | 1.11 s | $2.04 – $12.51 |
| 160 | 2.51 ms | 1.72 s | 1.72 s | 686× baseline | 2.56 s | $3.59 – $28.84 |
| 320 | 4.39 ms | 3.35 s | 3.35 s | 763× baseline | 4.83 s | $26.02 – $54.34 |
| 640 | 7.16 ms | 6.91 s | 6.90 s | 965× baseline | 9.96 s | $40.00 – $111.95 |
| 1280 | 12.2 ms | 13.9 s | 13.9 s | 1,140× baseline | 20.0 s | $98.89 – $224.63 |

**How the total grows:** O(n) (linear), exponent 1.04 over 7 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 160 | At 1280 |
| --- | --- | --- | --- | --- | --- | --- |
| `loadApiModel (both API descriptions)` | export | O(n) | O(n) | ✅ matches | 38.7 ms | 197 ms |
| `normalizeApiPackage` | export | O(n log n) | O(n) | 🟡 close (neighbouring class) | 1.38 ms | 8.55 ms |
| `classifyContractChanges (with type-assignability probing)` | export | O(n) | O(n) | ✅ matches | 1.65 s | 13.6 s |

### `loadApiModel (both API descriptions)`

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

**Measured: O(n)** (exponent 0.74, 7 sizes): ✅ matches.

| exports | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 11.8 ms | 14.3 ms | 44.5 ms | 1.6 MiB | 85 |
| 40 | 18.7 ms | 19.5 ms | 60.3 ms | 2.9 MiB | 54 |
| 80 | 25.2 ms | 27.7 ms | 66.3 ms | 5.5 MiB | 40 |
| 160 | 38.7 ms | 46.0 ms | 80.7 ms | 10.3 MiB | 26 |
| 320 | 58.1 ms | 65.7 ms | 107 ms | 19.8 MiB | 17 |
| 640 | 105 ms | 115 ms | 178 ms | 38.5 MiB | 10 |
| 1280 | 197 ms | 204 ms | 309 ms | 24.8 MiB | 5 |

### `normalizeApiPackage`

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

**Measured: O(n)** (exponent 0.73, 7 sizes): 🟡 close (neighbouring class).

| exports | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 418 µs | 492 µs | 1.51 ms | 65.5 KiB | 2,395 |
| 40 | 751 µs | 3.82 ms | 2.15 ms | 128.8 KiB | 1,331 |
| 80 | 1.24 ms | 1.34 ms | 3.67 ms | 252.4 KiB | 804 |
| 160 | 1.38 ms | 2.19 ms | 4.62 ms | 492.1 KiB | 724 |
| 320 | 2.38 ms | 2.46 ms | 8.33 ms | 986.3 KiB | 421 |
| 640 | 4.76 ms | 5.21 ms | 17.0 ms | 1.8 MiB | 210 |
| 1280 | 8.55 ms | 9.67 ms | 30.1 ms | 3.6 MiB | 117 |

### `classifyContractChanges (with type-assignability probing)`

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
| 20 | 186 ms | 197 ms | 276 ms | 44.8 MiB | 5 |
| 40 | 360 ms | 372 ms | 520 ms | 97.7 MiB | 3 |
| 80 | 720 ms | 721 ms | 1.01 s | 169.4 MiB | 1 |
| 160 | 1.65 s | 1.65 s | 2.45 s | 84.6 MiB | 1 |
| 320 | 3.26 s | 3.26 s | 4.65 s | 416.6 MiB | 0 |
| 640 | 6.75 s | 6.79 s | 9.75 s | 241.8 MiB | 0 |
| 1280 | 13.6 s | 13.8 s | 19.7 s | 236.3 MiB | 0 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 160 exports** (whole operation: 1.72 s)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `classify-contract-changes` | 1 | 1.65 s | 1.65 s | 96% |
| `load-api-model` | 1 | 38.7 ms | 38.7 ms | 2.2% |
| `normalize-api-package` | 1 | 1.38 ms | 1.38 ms | 0.1% |
| _unattributed_ |  |  | 33.0 ms | 1.9% |

**At 1280 exports** (whole operation: 13.9 s)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `classify-contract-changes` | 1 | 13.6 s | 13.6 s | 98% |
| `load-api-model` | 1 | 197 ms | 197 ms | 1.4% |
| `normalize-api-package` | 1 | 8.55 ms | 8.55 ms | 0.1% |
| _unattributed_ |  |  | 64.9 ms | 0.5% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time. Override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-23T15:51:54.217Z` → `2026-12-23T15:56:13.984Z` (260 s), ci: CI (run 51369999755)
- Machine: AMD EPYC 7763 64-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `bc46f7ff5ebe1f1e72b82f63ad7cd8cf3a2abf75` on `feat/mutation-queue-lease`
- Sizes: 20, 40, 80, 160, 320, 640, 1280 exports: One exported function in the package's public API. 160 is a mid-sized library's surface; the ladder reaches 1,280. It stops there, not at 10,240, because every size compiles a real synthetic TypeScript package and runs API Extractor over it, which takes minutes at the largest sizes.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware. They also show how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

