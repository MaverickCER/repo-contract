# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **80 checks** per operation, routing the work through `repo-contract` adds **31.0 ms** per operation compared with a bare-minimum baseline (**6.7% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 1.00). At list prices that is on the order of **~$0.1 – $1 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (80 checks) | Largest (2560 checks) |
| --- | --- | --- |
| Added latency per operation | 31.0 ms | 452 ms |
| Added latency, relative to baseline | 6.7% | 3.1% |
| Added CPU time per operation | 45.9 ms | 1.32 s |
| Added memory per operation (heap delta) | 431.5 KiB | 42.0 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.1 – $1 | ~$1 – $10 |
| Single-core throughput ceiling of the overhead alone | 32 ops/s | 2 ops/s |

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
| 20 | 117 ms | 149 ms | 29.2 ms | 25% | 16.9 ms | $0.061 – $0.190 |
| 40 | 236 ms | 262 ms | 26.4 ms | 11% | 25.9 ms | $0.055 – $0.291 |
| 80 | 465 ms | 488 ms | 31.0 ms | 6.7% | 45.9 ms | $0.065 – $0.516 |
| 160 | 930 ms | 962 ms | 38.1 ms | 4.1% | 104 ms | $0.079 – $1.17 |
| 320 | 1.82 s | 1.90 s | 78.7 ms | 4.3% | 165 ms | $0.164 – $1.86 |
| 640 | 3.65 s | 3.75 s | 110 ms | 3.0% | 328 ms | $0.229 – $3.69 |
| 1280 | 7.41 s | 7.59 s | 209 ms | 2.8% | 669 ms | $0.434 – $7.52 |
| 2560 | 14.8 s | 15.3 s | 452 ms | 3.1% | 1.32 s | $0.943 – $14.84 |

**How the total grows:** O(n) (linear), exponent 1.00 over 8 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 80 | At 2560 |
| --- | --- | --- | --- | --- | --- | --- |
| `runChecks (scheduler and process orchestration)` (no-dependencies) | check | O(n) | O(n) | ✅ matches | 491 ms | 15.4 s |
| `runChecks (scheduler and process orchestration)` (few-dependencies) | check | O(n) | O(n) | ✅ matches | 500 ms | 15.3 s |
| `runChecks (scheduler and process orchestration)` (frequent-barriers) | check | O(n) | O(n) | ✅ matches | 553 ms | 17.9 s |
| `runChecks (scheduler and process orchestration)` (with-reporting-hook) | check | O(n) | O(n) | ✅ matches | 505 ms | 15.6 s |
| `runRepoContract` (plain) | check | O(n) | O(n) | ✅ matches | 519 ms | 1.01 s (at 160) |
| `runRepoContract` (plain) | concurrency | O(1) | n/a | ❔ not enough data | 517 ms (at 16) | 517 ms (at 16) |
| `runRepoContract` (with-hooks) | check | O(n) | O(n) | ✅ matches | 513 ms | 1.01 s (at 160) |
| `runRepoContract` (with-hooks) | concurrency | O(1) | n/a | ❔ not enough data | 516 ms (at 16) | 516 ms (at 16) |

> **Could not be determined.** The big-O of these could not be measured, so they are not checked against their documentation:
>
> - `run-repo-contract (plain)` (varying concurrency): over the largest 5 concurrency sizes the timings do not follow one growth rate (R² 0.76, and a fit below 0.8 is not trusted; fitted exponent -0.36). The cost probably changes regime between sizes (a cache, a threshold, a batch size) or run-to-run noise outweighs the growth
> - `run-repo-contract (with-hooks)` (varying concurrency): over the largest 5 concurrency sizes the timings do not follow one growth rate (R² 0.75, and a fit below 0.8 is not trusted; fitted exponent -0.35). The cost probably changes regime between sizes (a cache, a threshold, a batch size) or run-to-run noise outweighs the growth

### `runChecks (scheduler and process orchestration)`

**Why we benchmark it.** It is the engine of every contract run: every check in every repository passes through it. Its overhead is paid on every pre-push, every pull request and every CI job.

**What poor performance would mean.** Slower pre-push hooks and CI jobs in direct proportion to how many checks a repository configures; developers start skipping hooks that feel slow, and a super-linear scheduler would punish exactly the repositories that adopt the most checks.

**Expected growth: O(n).** Each check is scheduled once, spawned once and its output captured once, with a bounded number running at a time; dependency edges are looked up in a map. So total time is proportional to the number of checks (divided by the concurrency).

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

#### Variant `no-dependencies`

Every check is independent, so the scheduler can always keep eight running.

**Measured: O(n)** (exponent 0.99, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 126 ms | 130 ms | 38.2 ms | 2.7 MiB | 8 |
| 40 | 244 ms | 245 ms | 64.7 ms | 6.3 MiB | 4 |
| 80 | 491 ms | 495 ms | 124 ms | 10.8 MiB | 2 |
| 160 | 975 ms | 987 ms | 233 ms | 21.6 MiB | 1 |
| 320 | 1.96 s | 1.96 s | 462 ms | 43.2 MiB | 1 |
| 640 | 3.87 s | 3.88 s | 901 ms | 40.8 MiB | 0 |
| 1280 | 7.73 s | 7.74 s | 1.85 s | 30.2 MiB | 0 |
| 2560 | 15.4 s | 15.5 s | 3.50 s | 41.3 MiB | 0 |

#### Variant `few-dependencies`

Every fifth check depends on its predecessor and one check in the middle is an isolated barrier -- the shape of a real contract.

**Measured: O(n)** (exponent 0.99, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 155 ms | 159 ms | 33.1 ms | 3.2 MiB | 6 |
| 40 | 267 ms | 271 ms | 63.8 ms | 6.4 MiB | 4 |
| 80 | 500 ms | 505 ms | 119 ms | 11.0 MiB | 2 |
| 160 | 990 ms | 995 ms | 235 ms | 21.9 MiB | 1 |
| 320 | 1.93 s | 1.93 s | 444 ms | 43.8 MiB | 1 |
| 640 | 3.84 s | 3.85 s | 898 ms | 42.1 MiB | 0 |
| 1280 | 7.64 s | 7.66 s | 1.83 s | 32.9 MiB | 0 |
| 2560 | 15.3 s | 15.3 s | 3.53 s | 47.3 MiB | 0 |

#### Variant `frequent-barriers`

Every twentieth check is isolated, which forces everything before it to finish and everything after it to wait: the most serialized realistic shape.

**Measured: O(n)** (exponent 1.01, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 142 ms | 149 ms | 33.3 ms | 3.2 MiB | 7 |
| 40 | 280 ms | 280 ms | 61.6 ms | 6.4 MiB | 4 |
| 80 | 553 ms | 555 ms | 115 ms | 11.4 MiB | 2 |
| 160 | 1.10 s | 1.10 s | 221 ms | 22.2 MiB | 1 |
| 320 | 2.20 s | 2.21 s | 429 ms | 45.0 MiB | 0 |
| 640 | 4.41 s | 4.50 s | 873 ms | 47.4 MiB | 0 |
| 1280 | 8.79 s | 8.95 s | 1.77 s | 50.8 MiB | 0 |
| 2560 | 17.9 s | 18.0 s | 3.51 s | 27.3 MiB | 0 |

#### Variant `with-reporting-hook`

The shape of a real contract (few dependencies) with an `onEvidence` hook that reads each check's evidence, as a progress printer or a log writer does.

**Measured: O(n)** (exponent 1.00, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 150 ms | 158 ms | 34.2 ms | 3.2 MiB | 7 |
| 40 | 275 ms | 280 ms | 72.1 ms | 6.4 MiB | 4 |
| 80 | 505 ms | 505 ms | 124 ms | 11.0 MiB | 2 |
| 160 | 990 ms | 993 ms | 240 ms | 21.9 MiB | 1 |
| 320 | 1.96 s | 1.96 s | 457 ms | 43.7 MiB | 1 |
| 640 | 3.92 s | 3.94 s | 921 ms | 42.1 MiB | 0 |
| 1280 | 7.84 s | 7.93 s | 1.86 s | 32.3 MiB | 0 |
| 2560 | 15.6 s | 15.7 s | 3.57 s | 47.3 MiB | 0 |

### `runRepoContract`

**Why we benchmark it.** It is the public entry point of every contract run: it validates the configuration, schedules and spawns the checks, assembles the evidence and judges it, so it is what every pre-push and every CI job calls.

**What poor performance would mean.** Slower pre-push hooks and CI jobs in proportion to how many checks a repository configures, and a concurrency setting that no longer shortens a run would waste every extra core.

**Expected growth: O(n).** Each check is scheduled, spawned and judged once, with a bounded number running at a time, so total time is proportional to the number of checks.

**Measured on a shorter ladder (20, 40, 80, 160).** Every check spawns a real process and the whole run is measured, so sizes beyond a few hundred take minutes per sample; `run-checks` already measures the scheduler to 2,560.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| configured checks | swept | The tier axis: how many checks a repository configures and runs in one contract run. |
| work per check | fixed at "the fastest real process (node -e \"\")" | Every check spawns a real process that does nothing, so the cost measured is repo-contract's scheduling, not the tool a real check would run. |
| concurrency | swept | How many checks run at a time. |
| hooks | variant | Whether the run reports progress through `onEvidence` and `onVerdict`. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation, which measures the scheduler on its own (`run-checks`).

#### Variant `plain`

No hooks: the shape of a run that only wants its verdict.

**Measured: O(n)** (exponent 0.91, 4 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 153 ms | 158 ms | 38.0 ms | 2.9 MiB | 7 |
| 40 | 276 ms | 287 ms | 75.4 ms | 5.7 MiB | 4 |
| 80 | 519 ms | 523 ms | 134 ms | 11.4 MiB | 2 |
| 160 | 1.01 s | 1.02 s | 250 ms | 22.7 MiB | 1 |

##### Varying `concurrency`

How many checks run at a time.

**Expected: O(1).** More checks running at once never makes a run take longer; it shortens it until the machine's cores are busy, so the cost does not grow with it.

| concurrencys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 1 | 1.48 s | 1.48 s | 115 ms | 11.4 MiB | 1 |
| 2 | 759 ms | 768 ms | 119 ms | 11.3 MiB | 1 |
| 4 | 542 ms | 545 ms | 129 ms | 11.3 MiB | 2 |
| 8 | 517 ms | 523 ms | 129 ms | 11.4 MiB | 2 |
| 16 | 517 ms | 518 ms | 131 ms | 11.4 MiB | 2 |

#### Variant `with-hooks`

Both `onEvidence` and `onVerdict` read their argument, as a progress printer or a log writer does.

**Measured: O(n)** (exponent 0.90, 4 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 156 ms | 157 ms | 37.1 ms | 2.9 MiB | 6 |
| 40 | 276 ms | 280 ms | 75.5 ms | 5.7 MiB | 4 |
| 80 | 513 ms | 515 ms | 131 ms | 11.4 MiB | 2 |
| 160 | 1.01 s | 1.02 s | 245 ms | 22.6 MiB | 1 |

##### Varying `concurrency`

How many checks run at a time.

**Expected: O(1).** More checks running at once never makes a run take longer; it shortens it until the machine's cores are busy, so the cost does not grow with it.

| concurrencys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 1 | 1.48 s | 1.48 s | 112 ms | 11.4 MiB | 1 |
| 2 | 756 ms | 758 ms | 124 ms | 11.4 MiB | 1 |
| 4 | 536 ms | 540 ms | 130 ms | 11.4 MiB | 2 |
| 8 | 531 ms | 534 ms | 132 ms | 11.3 MiB | 2 |
| 16 | 516 ms | 526 ms | 135 ms | 11.4 MiB | 2 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 80 checks** (whole operation: 488 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `run-checks` | 1 | 500 ms | 500 ms | 103% |
| `run-repo-contract` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 0 | 0.0% |

**At 2560 checks** (whole operation: 15.3 s)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `run-checks` | 1 | 15.3 s | 15.3 s | 100% |
| _unattributed_ |  |  | 13.9 ms | 0.1% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-24T05:27:33.548Z` → `2026-12-24T05:37:33.043Z` (599 s), ci: CI (run 51517569966)
- Machine: Intel(R) Xeon(R) 6975P-C, 4 logical core(s) (2 physical), 15701 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `27281060023d811d72d98edd16e888c25f7251d2` on `dependabot/npm_and_yarn/domutils-4.1.2`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560 checks: One configured check that spawns a process. 100 is a large real repository's contract (this one runs around forty); the ladder reaches 2,560 to expose how scheduling scales. It stops there, not at 10,240, because every check spawns a real process and larger sizes take minutes per sample.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

