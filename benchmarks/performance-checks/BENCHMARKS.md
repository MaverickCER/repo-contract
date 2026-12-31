# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **80 checks** per operation, routing the work through `repo-contract` adds **47.2 ms** per operation. Against a bare-minimum baseline, that is **6.8% of the baseline**. Overall, it grows O(n) with workload size (measured exponent 1.00). At list prices that is on the order of **~$0.1 – $1 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (80 checks) | Largest (2560 checks) |
| --- | --- | --- |
| Added latency per operation | 47.2 ms | 688 ms |
| Added latency, relative to baseline | 6.8% | 3.1% |
| Added CPU time per operation | 69.8 ms | 2.69 s |
| Added memory per operation (heap delta) | 658.0 KiB | 37.7 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.1 – $1 | ~$1 – $10 |
| Single-core throughput ceiling of the overhead alone | 21 ops/s | 1 ops/s |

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
| 20 | 182 ms | 225 ms | 44.7 ms | 25% | 29.1 ms | $0.093 – $0.327 |
| 40 | 354 ms | 398 ms | 38.6 ms | 11% | 41.3 ms | $0.080 – $0.465 |
| 80 | 698 ms | 752 ms | 47.2 ms | 6.8% | 69.8 ms | $0.098 – $0.785 |
| 160 | 1.39 s | 1.45 s | 59.4 ms | 4.3% | 145 ms | $0.124 – $1.63 |
| 320 | 2.79 s | 2.88 s | 86.9 ms | 3.1% | 243 ms | $0.181 – $2.74 |
| 640 | 5.56 s | 5.78 s | 224 ms | 4.0% | 480 ms | $0.467 – $5.39 |
| 1280 | 11.2 s | 11.5 s | 235 ms | 2.1% | 729 ms | $0.490 – $8.20 |
| 2560 | 22.5 s | 23.1 s | 688 ms | 3.1% | 2.69 s | $1.43 – $30.28 |

**How the total grows:** O(n) (linear), exponent 1.00 over 8 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 80 | At 2560 |
| --- | --- | --- | --- | --- | --- | --- |
| `runChecks (scheduler and process orchestration)` (no-dependencies) | check | O(n) | O(n) | ✅ matches | 735 ms | 23.1 s |
| `runChecks (scheduler and process orchestration)` (few-dependencies) | check | O(n) | O(n) | ✅ matches | 755 ms | 23.1 s |
| `runChecks (scheduler and process orchestration)` (frequent-barriers) | check | O(n) | O(n) | ✅ matches | 824 ms | 26.7 s |
| `runChecks (scheduler and process orchestration)` (with-reporting-hook) | check | O(n) | O(n) | ✅ matches | 756 ms | 23.2 s |
| `runRepoContract` (plain) | check | O(n) | O(n) | ✅ matches | 773 ms | 1.51 s (at 160) |
| `runRepoContract` (plain) | concurrency | O(1) | n/a | ❔ not enough data | 777 ms (at 16) | 777 ms (at 16) |
| `runRepoContract` (with-hooks) | check | O(n) | O(n) | ✅ matches | 775 ms | 1.67 s (at 160) |
| `runRepoContract` (with-hooks) | concurrency | O(1) | n/a | ❔ not enough data | 777 ms (at 16) | 777 ms (at 16) |

> **Could not be determined.** The big-O of these could not be measured, so they are not checked against their documentation:
>
> - `run-repo-contract (plain)` (varying concurrency): over the largest 5 concurrency sizes the timings do not follow one growth rate. The fit has R² 0.75, and one below 0.8 is not trusted; its exponent is -0.32. The cost probably changes regime between sizes (a cache, a threshold, a batch size), or run-to-run noise outweighs the growth
> - `run-repo-contract (with-hooks)` (varying concurrency): over the largest 5 concurrency sizes the timings do not follow one growth rate. The fit has R² 0.77, and one below 0.8 is not trusted; its exponent is -0.32. The cost probably changes regime between sizes (a cache, a threshold, a batch size), or run-to-run noise outweighs the growth

### `runChecks (scheduler and process orchestration)`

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

#### Variant `no-dependencies`

Every check is independent, so the scheduler can always keep eight running.

**Measured: O(n)** (exponent 1.00, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 188 ms | 196 ms | 60.9 ms | 2.8 MiB | 5 |
| 40 | 374 ms | 379 ms | 117 ms | 6.4 MiB | 3 |
| 80 | 735 ms | 736 ms | 222 ms | 11.1 MiB | 1 |
| 160 | 1.45 s | 1.51 s | 423 ms | 22.1 MiB | 1 |
| 320 | 2.90 s | 3.24 s | 847 ms | 44.1 MiB | 0 |
| 640 | 5.76 s | 5.76 s | 1.66 s | 42.7 MiB | 0 |
| 1280 | 11.6 s | 11.9 s | 3.33 s | 33.3 MiB | 0 |
| 2560 | 23.1 s | 23.4 s | 6.62 s | 38.4 MiB | 0 |

#### Variant `few-dependencies`

Every fifth check depends on its predecessor and one check in the middle is an isolated barrier -- the shape of a real contract.

**Measured: O(n)** (exponent 0.99, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 226 ms | 230 ms | 58.8 ms | 3.3 MiB | 4 |
| 40 | 394 ms | 417 ms | 109 ms | 6.5 MiB | 3 |
| 80 | 755 ms | 756 ms | 220 ms | 11.2 MiB | 1 |
| 160 | 1.47 s | 1.47 s | 425 ms | 22.4 MiB | 1 |
| 320 | 2.92 s | 2.93 s | 841 ms | 44.7 MiB | 0 |
| 640 | 5.79 s | 5.80 s | 1.67 s | 43.7 MiB | 0 |
| 1280 | 11.6 s | 12.0 s | 3.38 s | 35.3 MiB | 0 |
| 2560 | 23.1 s | 23.5 s | 6.71 s | 21.4 MiB | 0 |

#### Variant `frequent-barriers`

Every twentieth check is isolated, which forces everything before it to finish and everything after it to wait: the most serialized realistic shape.

**Measured: O(n)** (exponent 1.00, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 209 ms | 212 ms | 58.9 ms | 3.2 MiB | 5 |
| 40 | 412 ms | 412 ms | 114 ms | 6.5 MiB | 2 |
| 80 | 824 ms | 836 ms | 211 ms | 11.2 MiB | 1 |
| 160 | 1.64 s | 1.65 s | 404 ms | 22.6 MiB | 1 |
| 320 | 3.29 s | 3.29 s | 799 ms | 45.9 MiB | 0 |
| 640 | 6.61 s | 6.94 s | 1.61 s | 48.6 MiB | 0 |
| 1280 | 13.2 s | 13.2 s | 3.25 s | 9.8 MiB | 0 |
| 2560 | 26.7 s | 26.7 s | 6.45 s | 64.5 MiB | 0 |

#### Variant `with-reporting-hook`

The shape of a real contract (few dependencies). It has an `onEvidence` hook that reads each check's evidence, as a progress printer or a log writer does.

**Measured: O(n)** (exponent 0.99, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 221 ms | 222 ms | 60.4 ms | 2.8 MiB | 5 |
| 40 | 398 ms | 404 ms | 116 ms | 6.5 MiB | 3 |
| 80 | 756 ms | 758 ms | 225 ms | 11.2 MiB | 1 |
| 160 | 1.48 s | 1.49 s | 433 ms | 22.4 MiB | 1 |
| 320 | 2.93 s | 2.94 s | 852 ms | 44.7 MiB | 0 |
| 640 | 5.81 s | 5.82 s | 1.70 s | 43.7 MiB | 0 |
| 1280 | 11.6 s | 12.1 s | 3.42 s | 35.5 MiB | 0 |
| 2560 | 23.2 s | 23.5 s | 6.77 s | 44.2 MiB | 0 |

### `runRepoContract`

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

#### Variant `plain`

No hooks: the shape of a run that only wants its verdict.

**Measured: O(n)** (exponent 0.91, 4 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 230 ms | 239 ms | 65.8 ms | 5.3 MiB | 4 |
| 40 | 410 ms | 414 ms | 125 ms | 10.6 MiB | 2 |
| 80 | 773 ms | 778 ms | 239 ms | 19.3 MiB | 1 |
| 160 | 1.51 s | 1.52 s | 459 ms | 38.6 MiB | 1 |

##### Varying `concurrency`

How many checks run at a time.

**Expected: O(1).** More checks running at once never makes a run take longer. It shortens it until the machine's cores are busy, so the cost does not grow with it.

| concurrencys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 1 | 1.98 s | 1.99 s | 179 ms | 19.3 MiB | 1 |
| 2 | 1.11 s | 1.11 s | 211 ms | 19.3 MiB | 1 |
| 4 | 793 ms | 803 ms | 235 ms | 19.3 MiB | 1 |
| 8 | 772 ms | 779 ms | 238 ms | 19.3 MiB | 1 |
| 16 | 777 ms | 778 ms | 233 ms | 19.3 MiB | 1 |

#### Variant `with-hooks`

Both `onEvidence` and `onVerdict` read their argument, as a progress printer or a log writer does.

**Measured: O(n)** (exponent 0.94, 4 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 232 ms | 237 ms | 62.3 ms | 4.9 MiB | 4 |
| 40 | 418 ms | 418 ms | 121 ms | 9.7 MiB | 2 |
| 80 | 775 ms | 775 ms | 232 ms | 19.3 MiB | 1 |
| 160 | 1.67 s | 1.73 s | 463 ms | 38.5 MiB | 1 |

##### Varying `concurrency`

How many checks run at a time.

**Expected: O(1).** More checks running at once never makes a run take longer. It shortens it until the machine's cores are busy, so the cost does not grow with it.

| concurrencys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 1 | 1.98 s | 1.99 s | 178 ms | 19.3 MiB | 1 |
| 2 | 1.12 s | 1.12 s | 210 ms | 19.3 MiB | 1 |
| 4 | 809 ms | 812 ms | 235 ms | 19.3 MiB | 1 |
| 8 | 771 ms | 782 ms | 234 ms | 19.3 MiB | 1 |
| 16 | 777 ms | 778 ms | 236 ms | 19.3 MiB | 1 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 80 checks** (whole operation: 752 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `run-checks` | 1 | 755 ms | 755 ms | 100% |
| `run-repo-contract` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 0 | 0.0% |

**At 2560 checks** (whole operation: 23.1 s)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `run-checks` | 1 | 23.1 s | 23.1 s | 100% |
| _unattributed_ |  |  | 0 | 0.0% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time. Override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-23T15:35:17.203Z` → `2026-12-23T15:50:19.438Z` (902 s), ci: CI (run 51369999755)
- Machine: AMD EPYC 7763 64-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `bc46f7ff5ebe1f1e72b82f63ad7cd8cf3a2abf75` on `feat/mutation-queue-lease`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560 checks: One configured check that spawns a process. 100 is a large real repository's contract (this one runs around forty); the ladder reaches 2,560 to expose how scheduling scales. It stops there, not at 10,240, because every check spawns a real process and larger sizes take minutes per sample.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware. They also show how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

