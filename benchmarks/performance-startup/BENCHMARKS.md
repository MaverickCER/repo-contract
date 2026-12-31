# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **40 checks** per operation, routing the work through `repo-contract` adds **39.2 ms** per operation. Against a bare-minimum baseline, that is **72% of the baseline**. Overall, it grows O(log n) with workload size (measured exponent 0.30). At list prices that is on the order of **~$0.001 – $0.1 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (40 checks) | Largest (640 checks) |
| --- | --- | --- |
| Added latency per operation | 39.2 ms | 161 ms |
| Added latency, relative to baseline | 72% | 295% |
| Added CPU time per operation | 55.0 µs | 0 |
| Added memory per operation (heap delta) | 0 B | 0 B |
| Compute cost per 1M operations (order of magnitude) | ~$0.001 – $0.1 | ~$0 – $1 |
| Single-core throughput ceiling of the overhead alone | 25 ops/s | 6 ops/s |
| Shipped code parsed at every cold start (gzip) | 46.0 KiB | 46.0 KiB |

## 1. End-to-end: the package's total impact

Shows what a developer pays to start repo-contract for one check. A fresh node process imports the package and its presets, loads a config of n checks, runs one and prints nothing. The baseline starts node and spawns the same one process with no repo-contract. The ratio is the startup overhead paid on every `npm run contract` and every single-check rerun, before any tool's own cost.

- **Baseline (no package):** Start node and spawn one trivial process directly, with no repo-contract.
- **With the package:** Start node, import dist/index.js and dist/presets.js, declare n trivial checks and run one of them through runRepoContract.

Both sides use empty or minimal functions on purpose. The difference is then the package's own cost, not the cost of the work an application would plug into it. Real applications add their own work on top; this is the floor the package imposes.

**Variables that could change this result**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| configured checks | swept | How many checks the config declares. One of them runs; the rest are loaded and validated. |
| checks run | fixed at 1 | One check runs, as when a developer reruns a single failing check. Running more is the checks suite's subject. |
| work per check | fixed at "the fastest real process (node -e \"\")" | The one check spawns a process that does nothing, so the time measured is startup. |
| runtime | fixed at "Node (V8), the built ESM entry points" | Measured on Node only, importing dist/index.js and dist/presets.js as a consumer's runner does. |

The baseline is an empty or minimal function, so it costs almost nothing. The _relative_ overhead can then look enormous (shown as a multiple of the baseline). Read the absolute columns (time, CPU and dollars added): they are what a bill and a latency budget are made of.

| checks | Baseline | With package | Added | Added vs baseline | Added CPU | Est. $ / 1M ops |
| --- | --- | --- | --- | --- | --- | --- |
| 10 | 53.3 ms | 87.7 ms | 34.8 ms | 65% | 0 | $0 – $0.072 |
| 20 | 54.7 ms | 92.3 ms | 38.8 ms | 71% | 50.0 µs | $0.00056 – $0.081 |
| 40 | 54.5 ms | 92.4 ms | 39.2 ms | 72% | 55.0 µs | $0.00062 – $0.082 |
| 80 | 55.1 ms | 100 ms | 45.7 ms | 83% | 142 µs | $0.0016 – $0.095 |
| 160 | 54.6 ms | 118 ms | 63.8 ms | 117% | 43.0 µs | $0.00048 – $0.133 |
| 320 | 54.5 ms | 148 ms | 93.8 ms | 172% | 759 µs | $0.0085 – $0.195 |
| 640 | 54.6 ms | 215 ms | 161 ms | 295% | 0 | $0 – $0.335 |

**How the total grows:** O(log n) (logarithmic), exponent 0.30 over 7 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 40 | At 640 |
| --- | --- | --- | --- | --- | --- | --- |
| `A one-check run in a fresh process (import, config load, runRepoContract)` | check | O(n) | O(log n) | 🟡 close (neighbouring class) | 91.8 ms | 215 ms |

### A one-check run in a fresh process (import, config load, runRepoContract)

**Why we benchmark it.** It is the floor under every contract run and every rerun of one failing check. A slow start is paid before any tool runs, on every pre-push hook and CI job.

**What poor performance would mean.** A slow pre-push hook even when one fast check is selected, and a config with many checks that costs time before anything runs.

**Expected growth: O(n).** Importing the package is a fixed cost. Each declared check is validated once and its environment is checked for secrets once. So the rest grows in proportion to the number of checks declared.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| configured checks | swept | How many checks the config declares. One of them runs; the rest are loaded and validated. |
| checks run | fixed at 1 | One check runs, as when a developer reruns a single failing check. Running more is the checks suite's subject. |
| work per check | fixed at "the fastest real process (node -e \"\")" | The one check spawns a process that does nothing, so the time measured is startup. |
| runtime | fixed at "Node (V8), the built ESM entry points" | Measured on Node only, importing dist/index.js and dist/presets.js as a consumer's runner does. |

**Deliberately not covered**

- **a TypeScript config loaded through tsx**: tsx's transpile cost belongs to tsx and grows with the config file, not with repo-contract, so the checks are declared in plain JavaScript here.

**In the end-to-end run:** This is the end-to-end operation itself.

**Measured: O(log n)** (exponent 0.30, 7 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 10 | 83.5 ms | 88.0 ms | 4.02 ms | 33.8 KiB | 12 |
| 20 | 88.3 ms | 90.3 ms | 4.17 ms | 34.1 KiB | 11 |
| 40 | 91.8 ms | 94.4 ms | 4.31 ms | 33.8 KiB | 11 |
| 80 | 102 ms | 103 ms | 4.12 ms | 33.8 KiB | 10 |
| 160 | 116 ms | 119 ms | 4.34 ms | 33.8 KiB | 9 |
| 320 | 149 ms | 152 ms | 4.12 ms | 33.8 KiB | 7 |
| 640 | 215 ms | 217 ms | 4.04 ms | 33.8 KiB | 5 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 40 checks** (whole operation: 92.4 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `one-check-run` | 1 | 91.8 ms | 91.8 ms | 99% |
| _unattributed_ |  |  | 558 µs | 0.6% |

**At 640 checks** (whole operation: 215 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `one-check-run` | 1 | 215 ms | 215 ms | 100% |
| _unattributed_ |  |  | 141 µs | 0.1% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time. Override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-31T21:53:27.620Z` → `2026-12-31T21:53:40.768Z` (13 s), ci: CI (run 53041470117)
- Machine: INTEL(R) XEON(R) PLATINUM 8573C, 4 logical core(s) (2 physical), 15982 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `43a3eaa003c81667a40295e5916d58cbf73a07de` on `feat/mutation-queue-lease`
- Sizes: 10, 20, 40, 80, 160, 320, 640 checks: One check declared in the config. This repository declares around forty; the ladder reaches 640 to show how config loading grows. It stops there because every sample starts a fresh process.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware. They also show how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

