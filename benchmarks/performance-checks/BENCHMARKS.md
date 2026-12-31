# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **80 checks** per operation, routing the work through `repo-contract` adds **35.8 ms** per operation. Against a bare-minimum baseline, that is **7.5% of the baseline**. Overall, it grows O(n) with workload size (measured exponent 1.00). At list prices that is on the order of **~$0.1 – $1 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (80 checks) | Largest (2560 checks) |
| --- | --- | --- |
| Added latency per operation | 35.8 ms | 392 ms |
| Added latency, relative to baseline | 7.5% | 2.5% |
| Added CPU time per operation | 50.0 ms | 1.36 s |
| Added memory per operation (heap delta) | 699.0 KiB | 48.9 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.1 – $1 | ~$1 – $10 |
| Single-core throughput ceiling of the overhead alone | 28 ops/s | 3 ops/s |
| Shipped code parsed at every cold start (gzip) | 46.0 KiB | 46.0 KiB |

## 1. End-to-end: the package's total impact

Shows what a repository pays, per contract run, for having repo-contract orchestrate its checks instead of spawning the same processes itself. Both sides spawn exactly the same trivial processes at the same concurrency; the difference is repo-contract's dependency scheduling, evidence capture, output handling and policy evaluation. This is CI and pre-push time, paid on every run: the floor under whatever the real tools cost.

- **Baseline (no package):** Spawn n trivial processes directly, eight at a time, with no repo-contract.
- **With the package:** `runChecks` runs n trivial checks (every fifth depends on the one before it) through the real scheduler, spawning the same processes at the same concurrency.

Both sides use empty or minimal functions on purpose. The difference is then the package's own cost, not the cost of the work an application would plug into it. Real applications add their own work on top; this is the floor the package imposes.

**Variables that could change this result**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| configured checks | swept | The tier axis: how many checks a repository configures and runs in one contract run. |
| work per check | fixed at "the fastest real process (node -e \"\")" | Every check spawns a real process that does nothing, so the cost measured is repo-contract's scheduling, not the tool a real check would run. |
| concurrency | fixed at 8 | Eight checks run at a time; more cores allow more, fewer allow less. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |
| dependency shape | fixed at "every fifth check depends on its predecessor" | Real contracts have a few dependency edges; chains and barriers are measured as variants of runChecks below. |

The baseline is an empty or minimal function, so it costs almost nothing. The _relative_ overhead can then look enormous (shown as a multiple of the baseline). Read the absolute columns (time, CPU and dollars added): they are what a bill and a latency budget are made of.

| checks | Baseline | With package | Added | Added vs baseline | Added CPU | Est. $ / 1M ops |
| --- | --- | --- | --- | --- | --- | --- |
| 20 | 141 ms | 163 ms | 19.6 ms | 14% | 19.4 ms | $0.041 – $0.218 |
| 40 | 247 ms | 275 ms | 20.7 ms | 8.4% | 28.4 ms | $0.043 – $0.319 |
| 80 | 478 ms | 515 ms | 35.8 ms | 7.5% | 50.0 ms | $0.075 – $0.563 |
| 160 | 954 ms | 1.00 s | 57.4 ms | 6.0% | 117 ms | $0.120 – $1.31 |
| 320 | 1.90 s | 1.97 s | 75.5 ms | 4.0% | 174 ms | $0.157 – $1.95 |
| 640 | 3.76 s | 3.90 s | 148 ms | 3.9% | 347 ms | $0.308 – $3.90 |
| 1280 | 7.80 s | 8.17 s | 306 ms | 3.9% | 735 ms | $0.637 – $8.26 |
| 2560 | 15.6 s | 16.0 s | 392 ms | 2.5% | 1.36 s | $0.817 – $15.30 |

**How the total grows:** O(n) (linear), exponent 1.00 over 8 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 80 | At 2560 |
| --- | --- | --- | --- | --- | --- | --- |
| `runChecks (scheduler and process orchestration)` (no-dependencies) | check | O(n) | O(n) | ✅ matches | 510 ms | 16.6 s |
| `runChecks (scheduler and process orchestration)` (few-dependencies) | check | O(n) | O(n) | ✅ matches | 514 ms | 16.5 s |
| `runChecks (scheduler and process orchestration)` (frequent-barriers) | check | O(n) | O(n) | ✅ matches | 600 ms | 19.2 s |
| `runChecks (scheduler and process orchestration)` (with-reporting-hook) | check | O(n) | O(n) | ✅ matches | 547 ms | 16.6 s |
| `runRepoContract` (plain) | check | O(n) | O(n) | ✅ matches | 599 ms | 1.13 s (at 160) |
| `runRepoContract` (plain) | concurrency | O(1) | n/a | ❔ not enough data | 573 ms (at 16) | 573 ms (at 16) |
| `runRepoContract` (with-hooks) | check | O(n) | O(n) | ✅ matches | 553 ms | 1.08 s (at 160) |
| `runRepoContract` (with-hooks) | concurrency | O(1) | n/a | ❔ not enough data | 558 ms (at 16) | 558 ms (at 16) |

> **Could not be determined.** The big-O of these could not be measured, so they are not checked against their documentation:
>
> - `run-repo-contract (plain)` (varying concurrency): over the largest 5 concurrency sizes the timings do not follow one growth rate. The fit has R² 0.73, and one below 0.8 is not trusted; its exponent is -0.35. The cost probably changes regime between sizes (a cache, a threshold, a batch size), or run-to-run noise outweighs the growth
> - `run-repo-contract (with-hooks)` (varying concurrency): over the largest 5 concurrency sizes the timings do not follow one growth rate. The fit has R² 0.74, and one below 0.8 is not trusted; its exponent is -0.35. The cost probably changes regime between sizes (a cache, a threshold, a batch size), or run-to-run noise outweighs the growth

### runChecks (scheduler and process orchestration)

**Why we benchmark it.** It is the engine of every contract run: every check in every repository passes through it. Its overhead is paid on every pre-push, every pull request and every CI job.

**What poor performance would mean.** Slower pre-push hooks and CI jobs in direct proportion to how many checks a repository configures. Developers start skipping hooks that feel slow, and a super-linear scheduler would punish exactly the repositories that adopt the most checks.

**Expected growth: O(n).** Each check is scheduled once, spawned once and its output captured once, with a bounded number running at a time. Dependency edges are looked up in a map. So total time is proportional to the number of checks (divided by the concurrency).

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| configured checks | swept | The tier axis: how many checks a repository configures and runs in one contract run. |
| work per check | fixed at "the fastest real process (node -e \"\")" | Every check spawns a real process that does nothing, so the cost measured is repo-contract's scheduling, not the tool a real check would run. |
| concurrency | fixed at 8 | Eight checks run at a time; more cores allow more, fewer allow less. |
| dependency structure | variant | No dependencies, a few dependency edges, or frequent isolated barriers that serialize the run. |
| output volume | fixed at "none" | The processes print nothing; large outputs are measured in the policy-evidence suite. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**Deliberately not covered**

- **long dependency chains**: A chain through every check serializes the whole run and measures process latency, not scheduling; real contracts do not do this.
- **check timeouts and aborts**: They are failure paths; the steady-state cost is the successful run.

**In the end-to-end run:** This is the end-to-end operation itself.

#### Variant no-dependencies

Every check is independent, so the scheduler can always keep eight running.

**Measured: O(n)** (exponent 1.01, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 134 ms | 136 ms | 41.0 ms | 2.8 MiB | 7 |
| 40 | 260 ms | 260 ms | 73.7 ms | 6.5 MiB | 4 |
| 80 | 510 ms | 544 ms | 143 ms | 11.1 MiB | 2 |
| 160 | 1.00 s | 1.01 s | 263 ms | 22.2 MiB | 1 |
| 320 | 2.06 s | 2.12 s | 529 ms | 44.3 MiB | 0 |
| 640 | 4.03 s | 4.06 s | 1.01 s | 43.0 MiB | 0 |
| 1280 | 8.19 s | 8.22 s | 2.10 s | 34.5 MiB | 0 |
| 2560 | 16.6 s | 16.7 s | 4.03 s | 50.3 MiB | 0 |

#### Variant few-dependencies

Every fifth check depends on its predecessor and one check in the middle is an isolated barrier -- the shape of a real contract.

**Measured: O(n)** (exponent 1.01, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 153 ms | 158 ms | 38.1 ms | 3.3 MiB | 7 |
| 40 | 279 ms | 279 ms | 71.1 ms | 6.5 MiB | 4 |
| 80 | 514 ms | 525 ms | 133 ms | 11.2 MiB | 2 |
| 160 | 1.01 s | 1.03 s | 259 ms | 22.5 MiB | 1 |
| 320 | 2.03 s | 2.11 s | 521 ms | 44.9 MiB | 0 |
| 640 | 3.95 s | 4.16 s | 1.01 s | 44.3 MiB | 0 |
| 1280 | 8.22 s | 8.28 s | 2.08 s | 36.7 MiB | 0 |
| 2560 | 16.5 s | 16.5 s | 4.02 s | 11.2 MiB | 0 |

#### Variant frequent-barriers

Every twentieth check is isolated, which forces everything before it to finish and everything after it to wait: the most serialized realistic shape.

**Measured: O(n)** (exponent 1.00, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 155 ms | 156 ms | 38.7 ms | 3.3 MiB | 6 |
| 40 | 304 ms | 306 ms | 73.4 ms | 6.5 MiB | 3 |
| 80 | 600 ms | 611 ms | 139 ms | 11.7 MiB | 2 |
| 160 | 1.20 s | 1.23 s | 266 ms | 22.7 MiB | 1 |
| 320 | 2.44 s | 2.61 s | 513 ms | 46.1 MiB | 0 |
| 640 | 4.78 s | 4.90 s | 1.02 s | 48.8 MiB | 0 |
| 1280 | 9.66 s | 9.82 s | 2.08 s | 10.1 MiB | 0 |
| 2560 | 19.2 s | 19.3 s | 4.06 s | 35.0 MiB | 0 |

#### Variant with-reporting-hook

The shape of a real contract (few dependencies). It has an `onEvidence` hook that reads each check's evidence, as a progress printer or a log writer does.

**Measured: O(n)** (exponent 0.99, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 162 ms | 164 ms | 44.1 ms | 3.3 MiB | 6 |
| 40 | 284 ms | 292 ms | 84.6 ms | 6.5 MiB | 4 |
| 80 | 547 ms | 549 ms | 147 ms | 11.2 MiB | 2 |
| 160 | 1.07 s | 1.09 s | 278 ms | 22.4 MiB | 1 |
| 320 | 2.07 s | 2.09 s | 526 ms | 44.9 MiB | 0 |
| 640 | 4.16 s | 4.25 s | 1.06 s | 44.1 MiB | 0 |
| 1280 | 8.22 s | 8.44 s | 2.09 s | 36.3 MiB | 0 |
| 2560 | 16.6 s | 16.7 s | 4.04 s | 6.5 MiB | 0 |

### runRepoContract

**Why we benchmark it.** It is the public entry point of every contract run. It validates the configuration, schedules and spawns the checks, assembles the evidence and judges it. So it is what every pre-push and every CI job calls.

**What poor performance would mean.** Slower pre-push hooks and CI jobs in proportion to how many checks a repository configures. A concurrency setting that no longer shortens a run would waste every extra core.

**Expected growth: O(n).** Each check is scheduled, spawned and judged once, with a bounded number running at a time. So total time is proportional to the number of checks.

**Measured on a shorter ladder (20, 40, 80, 160).** Every check spawns a real process and the whole run is measured, so sizes beyond a few hundred take minutes per sample. `run-checks` already measures the scheduler to 2,560.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| configured checks | swept | The tier axis: how many checks a repository configures and runs in one contract run. |
| work per check | fixed at "the fastest real process (node -e \"\")" | Every check spawns a real process that does nothing, so the cost measured is repo-contract's scheduling, not the tool a real check would run. |
| concurrency | swept | How many checks run at a time. |
| hooks | variant | Whether the run reports progress through `onEvidence` and `onVerdict`. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation, which measures the scheduler on its own (`run-checks`).

#### Variant plain

No hooks: the shape of a run that only wants its verdict.

**Measured: O(n)** (exponent 0.92, 4 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 165 ms | 166 ms | 50.3 ms | 6.3 MiB | 6 |
| 40 | 333 ms | 334 ms | 101 ms | 10.8 MiB | 3 |
| 80 | 599 ms | 613 ms | 173 ms | 19.7 MiB | 2 |
| 160 | 1.13 s | 1.14 s | 308 ms | 39.6 MiB | 1 |

##### Varying concurrency

How many checks run at a time.

**Expected: O(1).** More checks running at once never makes a run take longer. It shortens it until the machine's cores are busy, so the cost does not grow with it.

| concurrencys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 1 | 1.57 s | 1.60 s | 143 ms | 19.6 MiB | 1 |
| 2 | 821 ms | 868 ms | 147 ms | 19.6 MiB | 1 |
| 4 | 574 ms | 581 ms | 154 ms | 19.6 MiB | 2 |
| 8 | 561 ms | 568 ms | 158 ms | 19.6 MiB | 2 |
| 16 | 573 ms | 595 ms | 161 ms | 19.6 MiB | 2 |

#### Variant with-hooks

Both `onEvidence` and `onVerdict` read their argument, as a progress printer or a log writer does.

**Measured: O(n)** (exponent 0.89, 4 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 168 ms | 184 ms | 42.0 ms | 5.0 MiB | 6 |
| 40 | 300 ms | 322 ms | 93.5 ms | 9.9 MiB | 3 |
| 80 | 553 ms | 568 ms | 164 ms | 19.6 MiB | 2 |
| 160 | 1.08 s | 1.08 s | 294 ms | 39.1 MiB | 1 |

##### Varying concurrency

How many checks run at a time.

**Expected: O(1).** More checks running at once never makes a run take longer. It shortens it until the machine's cores are busy, so the cost does not grow with it.

| concurrencys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 1 | 1.56 s | 1.59 s | 146 ms | 19.6 MiB | 1 |
| 2 | 812 ms | 818 ms | 142 ms | 19.5 MiB | 1 |
| 4 | 567 ms | 569 ms | 155 ms | 19.6 MiB | 2 |
| 8 | 553 ms | 559 ms | 155 ms | 19.5 MiB | 2 |
| 16 | 558 ms | 565 ms | 159 ms | 19.6 MiB | 2 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 80 checks** (whole operation: 515 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `run-checks` | 1 | 514 ms | 514 ms | 100% |
| `run-repo-contract` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 552 µs | 0.1% |

**At 2560 checks** (whole operation: 16.0 s)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `run-checks` | 1 | 16.5 s | 16.5 s | 103% |
| _unattributed_ |  |  | 0 | 0.0% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time. Override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-31T19:35:04.016Z` → `2026-12-31T19:45:41.017Z` (637 s), ci: CI (run 53026047098)
- Machine: Intel(R) Xeon(R) 6973P-C, 4 logical core(s) (2 physical), 15982 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `23ee86f551440fb7d25131ffb32edba01e05fda3` on `feat/mutation-queue-lease`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560 checks: One configured check that spawns a process. 100 is a large real repository's contract (this one runs around forty); the ladder reaches 2,560 to expose how scheduling scales. It stops there, not at 10,240, because every check spawns a real process and larger sizes take minutes per sample.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware. They also show how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

