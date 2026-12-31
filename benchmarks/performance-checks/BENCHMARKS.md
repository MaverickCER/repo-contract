# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **80 checks** per operation, routing the work through `repo-contract` adds **62.8 ms** per operation. Against a bare-minimum baseline, that is **8.7% of the baseline**. Overall, it grows O(n) with workload size (measured exponent 0.99). At list prices that is on the order of **~$0.1 – $1 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (80 checks) | Largest (2560 checks) |
| --- | --- | --- |
| Added latency per operation | 62.8 ms | 731 ms |
| Added latency, relative to baseline | 8.7% | 3.3% |
| Added CPU time per operation | 86.0 ms | 2.19 s |
| Added memory per operation (heap delta) | 696.8 KiB | 44.8 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.1 – $1 | ~$1 – $10 |
| Single-core throughput ceiling of the overhead alone | 16 ops/s | 1 ops/s |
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
| 20 | 183 ms | 229 ms | 43.3 ms | 24% | 27.0 ms | $0.090 – $0.304 |
| 40 | 361 ms | 403 ms | 42.2 ms | 12% | 45.2 ms | $0.088 – $0.509 |
| 80 | 724 ms | 803 ms | 62.8 ms | 8.7% | 86.0 ms | $0.131 – $0.967 |
| 160 | 1.42 s | 1.49 s | 61.0 ms | 4.3% | 144 ms | $0.127 – $1.62 |
| 320 | 2.81 s | 2.90 s | 85.9 ms | 3.1% | 244 ms | $0.179 – $2.74 |
| 640 | 5.62 s | 5.81 s | 200 ms | 3.6% | 494 ms | $0.416 – $5.55 |
| 1280 | 11.7 s | 11.7 s | 289 ms | 2.5% | 881 ms | $0.601 – $9.90 |
| 2560 | 22.5 s | 23.2 s | 731 ms | 3.3% | 2.19 s | $1.52 – $24.61 |

**How the total grows:** O(n) (linear), exponent 0.99 over 8 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 80 | At 2560 |
| --- | --- | --- | --- | --- | --- | --- |
| `runChecks (scheduler and process orchestration)` (no-dependencies) | check | O(n) | O(n) | ✅ matches | 739 ms | 23.2 s |
| `runChecks (scheduler and process orchestration)` (few-dependencies) | check | O(n) | O(n) | ✅ matches | 764 ms | 23.2 s |
| `runChecks (scheduler and process orchestration)` (frequent-barriers) | check | O(n) | O(n) | ✅ matches | 814 ms | 26.5 s |
| `runChecks (scheduler and process orchestration)` (with-reporting-hook) | check | O(n) | O(n) | ✅ matches | 770 ms | 23.6 s |
| `runRepoContract` (plain) | check | O(n) | O(n) | ✅ matches | 785 ms | 1.55 s (at 160) |
| `runRepoContract` (plain) | concurrency | O(1) | n/a | ❔ not enough data | 817 ms (at 16) | 817 ms (at 16) |
| `runRepoContract` (with-hooks) | check | O(n) | O(n) | ✅ matches | 798 ms | 1.56 s (at 160) |
| `runRepoContract` (with-hooks) | concurrency | O(1) | n/a | ❔ not enough data | 801 ms (at 16) | 801 ms (at 16) |

> **Could not be determined.** The big-O of these could not be measured, so they are not checked against their documentation:
>
> - `run-repo-contract (plain)` (varying concurrency): over the largest 5 concurrency sizes the timings do not follow one growth rate. The fit has R² 0.74, and one below 0.8 is not trusted; its exponent is -0.32. The cost probably changes regime between sizes (a cache, a threshold, a batch size), or run-to-run noise outweighs the growth
> - `run-repo-contract (with-hooks)` (varying concurrency): over the largest 5 concurrency sizes the timings do not follow one growth rate. The fit has R² 0.76, and one below 0.8 is not trusted; its exponent is -0.33. The cost probably changes regime between sizes (a cache, a threshold, a batch size), or run-to-run noise outweighs the growth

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

**Measured: O(n)** (exponent 0.99, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 192 ms | 194 ms | 59.1 ms | 2.8 MiB | 5 |
| 40 | 372 ms | 379 ms | 108 ms | 6.5 MiB | 3 |
| 80 | 739 ms | 751 ms | 207 ms | 11.1 MiB | 1 |
| 160 | 1.48 s | 1.50 s | 407 ms | 22.2 MiB | 1 |
| 320 | 2.94 s | 2.96 s | 801 ms | 44.2 MiB | 0 |
| 640 | 5.83 s | 6.01 s | 1.56 s | 43.1 MiB | 0 |
| 1280 | 11.6 s | 11.6 s | 3.11 s | 33.6 MiB | 0 |
| 2560 | 23.2 s | 23.2 s | 6.12 s | 40.1 MiB | 0 |

#### Variant few-dependencies

Every fifth check depends on its predecessor and one check in the middle is an isolated barrier -- the shape of a real contract.

**Measured: O(n)** (exponent 0.99, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 233 ms | 234 ms | 55.7 ms | 3.3 MiB | 4 |
| 40 | 397 ms | 402 ms | 105 ms | 6.5 MiB | 3 |
| 80 | 764 ms | 764 ms | 208 ms | 11.3 MiB | 1 |
| 160 | 1.50 s | 1.58 s | 410 ms | 22.5 MiB | 1 |
| 320 | 2.95 s | 2.96 s | 792 ms | 44.9 MiB | 0 |
| 640 | 5.86 s | 5.94 s | 1.58 s | 44.1 MiB | 0 |
| 1280 | 11.7 s | 11.8 s | 3.20 s | 36.3 MiB | 0 |
| 2560 | 23.2 s | 23.3 s | 6.16 s | 45.5 MiB | 0 |

#### Variant frequent-barriers

Every twentieth check is isolated, which forces everything before it to finish and everything after it to wait: the most serialized realistic shape.

**Measured: O(n)** (exponent 1.01, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 202 ms | 212 ms | 51.9 ms | 3.3 MiB | 5 |
| 40 | 412 ms | 429 ms | 102 ms | 6.5 MiB | 2 |
| 80 | 814 ms | 816 ms | 187 ms | 11.3 MiB | 1 |
| 160 | 1.64 s | 1.64 s | 369 ms | 22.7 MiB | 1 |
| 320 | 3.29 s | 3.32 s | 743 ms | 46.1 MiB | 0 |
| 640 | 6.59 s | 6.67 s | 1.47 s | 48.8 MiB | 0 |
| 1280 | 13.3 s | 13.4 s | 3.03 s | 9.7 MiB | 0 |
| 2560 | 26.5 s | 26.5 s | 6.03 s | 26.3 MiB | 0 |

#### Variant with-reporting-hook

The shape of a real contract (few dependencies). It has an `onEvidence` hook that reads each check's evidence, as a progress printer or a log writer does.

**Measured: O(n)** (exponent 0.99, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 225 ms | 236 ms | 59.8 ms | 2.8 MiB | 4 |
| 40 | 404 ms | 405 ms | 117 ms | 6.5 MiB | 2 |
| 80 | 770 ms | 772 ms | 219 ms | 11.3 MiB | 1 |
| 160 | 1.51 s | 1.51 s | 423 ms | 22.4 MiB | 1 |
| 320 | 2.94 s | 3.05 s | 791 ms | 44.8 MiB | 0 |
| 640 | 5.80 s | 5.82 s | 1.55 s | 44.0 MiB | 0 |
| 1280 | 11.6 s | 11.9 s | 3.13 s | 36.2 MiB | 0 |
| 2560 | 23.6 s | 23.8 s | 6.55 s | 45.6 MiB | 0 |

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

**Measured: O(n)** (exponent 0.90, 4 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 238 ms | 246 ms | 68.5 ms | 6.3 MiB | 4 |
| 40 | 414 ms | 417 ms | 133 ms | 10.8 MiB | 2 |
| 80 | 785 ms | 791 ms | 249 ms | 19.8 MiB | 1 |
| 160 | 1.55 s | 1.55 s | 463 ms | 39.3 MiB | 1 |

##### Varying concurrency

How many checks run at a time.

**Expected: O(1).** More checks running at once never makes a run take longer. It shortens it until the machine's cores are busy, so the cost does not grow with it.

| concurrencys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 1 | 2.10 s | 2.12 s | 201 ms | 19.6 MiB | 0 |
| 2 | 1.13 s | 1.15 s | 214 ms | 19.6 MiB | 1 |
| 4 | 827 ms | 830 ms | 237 ms | 19.6 MiB | 1 |
| 8 | 804 ms | 809 ms | 243 ms | 19.6 MiB | 1 |
| 16 | 817 ms | 822 ms | 243 ms | 19.6 MiB | 1 |

#### Variant with-hooks

Both `onEvidence` and `onVerdict` read their argument, as a progress printer or a log writer does.

**Measured: O(n)** (exponent 0.91, 4 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 237 ms | 237 ms | 60.6 ms | 5.0 MiB | 4 |
| 40 | 423 ms | 429 ms | 133 ms | 9.9 MiB | 2 |
| 80 | 798 ms | 811 ms | 243 ms | 19.6 MiB | 1 |
| 160 | 1.56 s | 1.56 s | 464 ms | 39.1 MiB | 1 |

##### Varying concurrency

How many checks run at a time.

**Expected: O(1).** More checks running at once never makes a run take longer. It shortens it until the machine's cores are busy, so the cost does not grow with it.

| concurrencys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 1 | 2.10 s | 2.13 s | 203 ms | 19.6 MiB | 0 |
| 2 | 1.15 s | 1.17 s | 219 ms | 19.6 MiB | 1 |
| 4 | 828 ms | 838 ms | 240 ms | 19.6 MiB | 1 |
| 8 | 804 ms | 889 ms | 251 ms | 19.6 MiB | 1 |
| 16 | 801 ms | 815 ms | 245 ms | 19.6 MiB | 1 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 80 checks** (whole operation: 803 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `run-checks` | 1 | 764 ms | 764 ms | 95% |
| `run-repo-contract` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 39.0 ms | 4.9% |

**At 2560 checks** (whole operation: 23.2 s)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `run-checks` | 1 | 23.2 s | 23.2 s | 100% |
| _unattributed_ |  |  | 45.3 ms | 0.2% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time. Override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-31T14:50:31.526Z` → `2026-12-31T15:05:38.665Z` (907 s), ci: CI (run 52984720426)
- Machine: Intel(R) Xeon(R) Platinum 8370C CPU @ 2.80GHz, 4 logical core(s) (2 physical), 15982 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `6891fc7cb47840c50810f534c5be9ca640f33d8e` on `feat/mutation-queue-lease`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560 checks: One configured check that spawns a process. 100 is a large real repository's contract (this one runs around forty); the ladder reaches 2,560 to expose how scheduling scales. It stops there, not at 10,240, because every check spawns a real process and larger sizes take minutes per sample.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware. They also show how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

