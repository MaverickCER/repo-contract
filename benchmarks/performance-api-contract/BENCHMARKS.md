# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **160 exports** per operation, routing the work through `repo-contract` adds **1.58 s** per operation. Against a bare-minimum baseline, that is **540× the baseline**. Overall, it grows O(n) with workload size (measured exponent 1.03). At list prices that is on the order of **~$10 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (160 exports) | Largest (1280 exports) |
| --- | --- | --- |
| Added latency per operation | 1.58 s | 12.6 s |
| Added latency, relative to baseline | 540× baseline | 957× baseline |
| Added CPU time per operation | 2.50 s | 19.2 s |
| Added memory per operation (heap delta) | 101.0 MiB | 471.8 MiB |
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
| 20 | 527 µs | 191 ms | 190 ms | 361× baseline | 275 ms | $0.396 – $3.09 |
| 40 | 822 µs | 357 ms | 356 ms | 434× baseline | 552 ms | $0.742 – $6.20 |
| 80 | 1.38 ms | 699 ms | 698 ms | 508× baseline | 1.03 s | $2.09 – $11.63 |
| 160 | 2.93 ms | 1.58 s | 1.58 s | 540× baseline | 2.50 s | $3.29 – $28.16 |
| 320 | 5.15 ms | 3.09 s | 3.09 s | 600× baseline | 4.89 s | $6.43 – $54.95 |
| 640 | 8.02 ms | 6.24 s | 6.23 s | 778× baseline | 9.52 s | $40.93 – $107.00 |
| 1280 | 13.2 ms | 12.7 s | 12.6 s | 957× baseline | 19.2 s | $97.08 – $216.31 |

**How the total grows:** O(n) (linear), exponent 1.03 over 7 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 160 | At 1280 |
| --- | --- | --- | --- | --- | --- | --- |
| `loadApiModel (both API descriptions)` | export | O(n) | O(n) | ✅ matches | 37.5 ms | 197 ms |
| `normalizeApiPackage` | export | O(n log n) | O(n) | 🟡 close (neighbouring class) | 1.33 ms | 8.13 ms |
| `classifyContractChanges (with type-assignability probing)` | export | O(n) | O(n) | ✅ matches | 1.48 s | 12.4 s |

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

**Measured: O(n)** (exponent 0.74, 7 sizes): ✅ matches.

| exports | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 10.8 ms | 12.9 ms | 42.8 ms | 1.6 MiB | 92 |
| 40 | 16.9 ms | 19.5 ms | 54.2 ms | 2.9 MiB | 59 |
| 80 | 25.0 ms | 27.6 ms | 69.2 ms | 5.5 MiB | 40 |
| 160 | 37.5 ms | 48.0 ms | 84.7 ms | 10.5 MiB | 27 |
| 320 | 57.4 ms | 60.5 ms | 114 ms | 20.0 MiB | 17 |
| 640 | 104 ms | 111 ms | 186 ms | 38.5 MiB | 10 |
| 1280 | 197 ms | 207 ms | 318 ms | 24.8 MiB | 5 |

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

**Measured: O(n)** (exponent 0.73, 7 sizes): 🟡 close (neighbouring class).

| exports | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 405 µs | 432 µs | 465 µs | 65.5 KiB | 2,468 |
| 40 | 659 µs | 740 µs | 1.66 ms | 127.5 KiB | 1,516 |
| 80 | 1.19 ms | 1.27 ms | 4.15 ms | 252.4 KiB | 841 |
| 160 | 1.33 ms | 2.15 ms | 4.16 ms | 492.1 KiB | 753 |
| 320 | 2.48 ms | 3.95 ms | 8.35 ms | 986.5 KiB | 404 |
| 640 | 4.54 ms | 6.11 ms | 18.2 ms | 1.8 MiB | 220 |
| 1280 | 8.13 ms | 9.24 ms | 31.5 ms | 3.6 MiB | 123 |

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
| 20 | 162 ms | 176 ms | 229 ms | 53.7 MiB | 6 |
| 40 | 333 ms | 343 ms | 502 ms | 97.4 MiB | 3 |
| 80 | 650 ms | 657 ms | 940 ms | 178.4 MiB | 2 |
| 160 | 1.48 s | 1.50 s | 2.30 s | 85.3 MiB | 1 |
| 320 | 2.98 s | 3.00 s | 4.48 s | 414.2 MiB | 0 |
| 640 | 6.11 s | 6.13 s | 9.43 s | 375.1 MiB | 0 |
| 1280 | 12.4 s | 12.4 s | 18.9 s | 344.7 MiB | 0 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 160 exports** (whole operation: 1.58 s)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `classify-contract-changes` | 1 | 1.48 s | 1.48 s | 94% |
| `load-api-model` | 1 | 37.5 ms | 37.5 ms | 2.4% |
| `normalize-api-package` | 1 | 1.33 ms | 1.33 ms | 0.1% |
| _unattributed_ |  |  | 58.7 ms | 3.7% |

**At 1280 exports** (whole operation: 12.7 s)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `classify-contract-changes` | 1 | 12.4 s | 12.4 s | 98% |
| `load-api-model` | 1 | 197 ms | 197 ms | 1.6% |
| `normalize-api-package` | 1 | 8.13 ms | 8.13 ms | 0.1% |
| _unattributed_ |  |  | 74.4 ms | 0.6% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time. Override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-31T15:07:11.838Z` → `2026-12-31T15:11:12.081Z` (240 s), ci: CI (run 52984720426)
- Machine: Intel(R) Xeon(R) Platinum 8370C CPU @ 2.80GHz, 4 logical core(s) (2 physical), 15982 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `6891fc7cb47840c50810f534c5be9ca640f33d8e` on `feat/mutation-queue-lease`
- Sizes: 20, 40, 80, 160, 320, 640, 1280 exports: One exported function in the package's public API. 160 is a mid-sized library's surface; the ladder reaches 1,280. It stops there, not at 10,240, because every size compiles a real synthetic TypeScript package and runs API Extractor over it. This takes minutes at the largest sizes.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware. They also show how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

