# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **80 checks** per operation, routing the work through `repo-contract` adds **32.6 ms** per operation compared with a bare-minimum baseline (**4.4% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 1.00). At list prices that is on the order of **~$0.1 – $1 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (80 checks) | Largest (2560 checks) |
| --- | --- | --- |
| Added latency per operation | 32.6 ms | 669 ms |
| Added latency, relative to baseline | 4.4% | 2.8% |
| Added CPU time per operation | 50.9 ms | 1.12 s |
| Added memory per operation (heap delta) | 171.6 KiB | 34.6 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.1 – $1 | ~$1 – $10 |
| Single-core throughput ceiling of the overhead alone | 31 ops/s | 1 ops/s |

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
| 20 | 186 ms | 228 ms | 42.6 ms | 23% | 19.1 ms | $0.089 – $0.215 |
| 40 | 370 ms | 417 ms | 47.0 ms | 13% | 25.9 ms | $0.098 – $0.291 |
| 80 | 744 ms | 777 ms | 32.6 ms | 4.4% | 50.9 ms | $0.068 – $0.572 |
| 160 | 1.48 s | 1.56 s | 76.1 ms | 5.1% | 113 ms | $0.158 – $1.27 |
| 320 | 3.03 s | 3.00 s | 0 | 0.0% | 140 ms | $0 – $1.57 |
| 640 | 5.84 s | 5.97 s | 114 ms | 1.9% | 188 ms | $0.237 – $2.12 |
| 1280 | 11.8 s | 12.2 s | 403 ms | 3.4% | 571 ms | $0.840 – $6.43 |
| 2560 | 23.9 s | 24.6 s | 669 ms | 2.8% | 1.12 s | $1.39 – $12.60 |

**How the total grows:** O(n) (linear), exponent 1.00 over 8 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 80 | At 2560 |
| --- | --- | --- | --- | --- | --- | --- |
| `runChecks (scheduler and process orchestration)` (no-dependencies) | check | O(n) | O(n) | ✅ matches | 758 ms | 24.5 s |
| `runChecks (scheduler and process orchestration)` (few-dependencies) | check | O(n) | O(n) | ✅ matches | 812 ms | 24.6 s |
| `runChecks (scheduler and process orchestration)` (frequent-barriers) | check | O(n) | O(n) | ✅ matches | 878 ms | 28.9 s |
| `runChecks (scheduler and process orchestration)` (with-reporting-hook) | check | O(n) | O(n) | ✅ matches | 840 ms | 25.1 s |
| `runRepoContract` (plain) | check | O(n) | O(n) | ✅ matches | 804 ms | 1.58 s (at 160) |
| `runRepoContract` (plain) | concurrency | O(1) | n/a | ❔ not enough data | 927 ms (at 16) | 927 ms (at 16) |
| `runRepoContract` (with-hooks) | check | O(n) | O(n) | ✅ matches | 812 ms | 1.58 s (at 160) |
| `runRepoContract` (with-hooks) | concurrency | O(1) | n/a | ❔ not enough data | 820 ms (at 16) | 820 ms (at 16) |

> **Could not be determined.** The big-O of these could not be measured, so they are not checked against their documentation:
>
> - `run-repo-contract (plain)` (varying concurrency): over the largest 5 concurrency sizes the timings do not follow one growth rate (R² 0.69, and a fit below 0.8 is not trusted; fitted exponent -0.31). The cost probably changes regime between sizes (a cache, a threshold, a batch size) or run-to-run noise outweighs the growth
> - `run-repo-contract (with-hooks)` (varying concurrency): over the largest 5 concurrency sizes the timings do not follow one growth rate (R² 0.75, and a fit below 0.8 is not trusted; fitted exponent -0.34). The cost probably changes regime between sizes (a cache, a threshold, a batch size) or run-to-run noise outweighs the growth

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

**Measured: O(n)** (exponent 1.01, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 193 ms | 203 ms | 61.4 ms | 2.8 MiB | 5 |
| 40 | 382 ms | 384 ms | 117 ms | 6.4 MiB | 3 |
| 80 | 758 ms | 761 ms | 228 ms | 11.1 MiB | 1 |
| 160 | 1.50 s | 1.51 s | 448 ms | 22.1 MiB | 1 |
| 320 | 2.99 s | 3.01 s | 885 ms | 44.1 MiB | 0 |
| 640 | 6.06 s | 6.16 s | 1.82 s | 42.8 MiB | 0 |
| 1280 | 12.3 s | 12.4 s | 3.69 s | 33.8 MiB | 0 |
| 2560 | 24.5 s | 24.6 s | 7.07 s | 49.2 MiB | 0 |

#### Variant `few-dependencies`

Every fifth check depends on its predecessor and one check in the middle is an isolated barrier -- the shape of a real contract.

**Measured: O(n)** (exponent 0.98, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 240 ms | 254 ms | 59.0 ms | 3.3 MiB | 4 |
| 40 | 427 ms | 438 ms | 115 ms | 6.5 MiB | 2 |
| 80 | 812 ms | 819 ms | 233 ms | 11.2 MiB | 1 |
| 160 | 1.59 s | 1.63 s | 473 ms | 22.4 MiB | 1 |
| 320 | 3.23 s | 3.53 s | 992 ms | 44.6 MiB | 0 |
| 640 | 6.24 s | 6.24 s | 1.88 s | 44.0 MiB | 0 |
| 1280 | 12.1 s | 12.5 s | 3.62 s | 36.0 MiB | 0 |
| 2560 | 24.6 s | 24.8 s | 7.33 s | 46.5 MiB | 0 |

#### Variant `frequent-barriers`

Every twentieth check is isolated, which forces everything before it to finish and everything after it to wait: the most serialized realistic shape.

**Measured: O(n)** (exponent 1.01, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 220 ms | 235 ms | 57.5 ms | 3.2 MiB | 5 |
| 40 | 444 ms | 450 ms | 122 ms | 6.5 MiB | 2 |
| 80 | 878 ms | 879 ms | 227 ms | 11.2 MiB | 1 |
| 160 | 1.76 s | 1.77 s | 450 ms | 22.6 MiB | 1 |
| 320 | 3.55 s | 3.57 s | 894 ms | 45.9 MiB | 0 |
| 640 | 7.15 s | 7.28 s | 1.84 s | 48.7 MiB | 0 |
| 1280 | 14.4 s | 14.5 s | 3.73 s | 9.9 MiB | 0 |
| 2560 | 28.9 s | 29.0 s | 7.23 s | 23.5 MiB | 0 |

#### Variant `with-reporting-hook`

The shape of a real contract (few dependencies) with an `onEvidence` hook that reads each check's evidence, as a progress printer or a log writer does.

**Measured: O(n)** (exponent 0.99, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 246 ms | 258 ms | 71.9 ms | 3.3 MiB | 4 |
| 40 | 441 ms | 445 ms | 142 ms | 6.5 MiB | 2 |
| 80 | 840 ms | 850 ms | 265 ms | 11.2 MiB | 1 |
| 160 | 1.62 s | 1.63 s | 510 ms | 22.4 MiB | 1 |
| 320 | 3.21 s | 3.23 s | 1.01 s | 44.7 MiB | 0 |
| 640 | 6.24 s | 6.37 s | 1.88 s | 43.9 MiB | 0 |
| 1280 | 12.5 s | 12.8 s | 3.79 s | 36.1 MiB | 0 |
| 2560 | 25.1 s | 25.3 s | 7.55 s | 54.6 MiB | 0 |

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
| 20 | 236 ms | 238 ms | 64.0 ms | 3.0 MiB | 4 |
| 40 | 423 ms | 435 ms | 134 ms | 5.9 MiB | 2 |
| 80 | 804 ms | 811 ms | 247 ms | 11.6 MiB | 1 |
| 160 | 1.58 s | 1.60 s | 483 ms | 23.2 MiB | 1 |

##### Varying `concurrency`

How many checks run at a time.

**Expected: O(1).** More checks running at once never makes a run take longer; it shortens it until the machine's cores are busy, so the cost does not grow with it.

| concurrencys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 1 | 2.24 s | 2.24 s | 220 ms | 11.6 MiB | 0 |
| 2 | 1.23 s | 1.23 s | 243 ms | 11.6 MiB | 1 |
| 4 | 880 ms | 882 ms | 262 ms | 11.6 MiB | 1 |
| 8 | 824 ms | 829 ms | 255 ms | 11.6 MiB | 1 |
| 16 | 927 ms | 1.03 s | 250 ms | 11.6 MiB | 1 |

#### Variant `with-hooks`

Both `onEvidence` and `onVerdict` read their argument, as a progress printer or a log writer does.

**Measured: O(n)** (exponent 0.90, 4 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 246 ms | 252 ms | 64.0 ms | 3.0 MiB | 4 |
| 40 | 432 ms | 440 ms | 135 ms | 5.9 MiB | 2 |
| 80 | 812 ms | 818 ms | 248 ms | 11.6 MiB | 1 |
| 160 | 1.58 s | 1.59 s | 478 ms | 23.1 MiB | 1 |

##### Varying `concurrency`

How many checks run at a time.

**Expected: O(1).** More checks running at once never makes a run take longer; it shortens it until the machine's cores are busy, so the cost does not grow with it.

| concurrencys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 1 | 2.19 s | 2.19 s | 209 ms | 11.6 MiB | 0 |
| 2 | 1.20 s | 1.21 s | 230 ms | 11.6 MiB | 1 |
| 4 | 835 ms | 839 ms | 247 ms | 11.6 MiB | 1 |
| 8 | 814 ms | 814 ms | 250 ms | 11.6 MiB | 1 |
| 16 | 820 ms | 821 ms | 257 ms | 11.6 MiB | 1 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 80 checks** (whole operation: 777 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `run-checks` | 1 | 812 ms | 812 ms | 105% |
| `run-repo-contract` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 0 | 0.0% |

**At 2560 checks** (whole operation: 24.6 s)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `run-checks` | 1 | 24.6 s | 24.6 s | 100% |
| _unattributed_ |  |  | 36.6 ms | 0.1% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-11T10:14:25.140Z` → `2026-12-11T10:30:25.852Z` (961 s), ci: CI (run 48761363202)
- Machine: AMD EPYC 7763 64-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.22.3, GitHub Actions
- Git: `9075db91f725e06fdd6eabef19bc113a03d52564` on `dependabot/npm_and_yarn/cross-spawn-7.1.2`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560 checks: One configured check that spawns a process. 100 is a large real repository's contract (this one runs around forty); the ladder reaches 2,560 to expose how scheduling scales. It stops there, not at 10,240, because every check spawns a real process and larger sizes take minutes per sample.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

