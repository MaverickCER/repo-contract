# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **80 checks** per operation, routing the work through `repo-contract` adds **32.0 ms** per operation compared with a bare-minimum baseline (**4.3% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 1.00). At list prices that is on the order of **~$0.1 – $1 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (80 checks) | Largest (2560 checks) |
| --- | --- | --- |
| Added latency per operation | 32.0 ms | 217 ms |
| Added latency, relative to baseline | 4.3% | 0.9% |
| Added CPU time per operation | 54.1 ms | 937 ms |
| Added memory per operation (heap delta) | 217.9 KiB | 35.0 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.1 – $1 | ~$1 – $10 |
| Single-core throughput ceiling of the overhead alone | 31 ops/s | 5 ops/s |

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
| 20 | 194 ms | 232 ms | 36.4 ms | 19% | 17.0 ms | $0.076 – $0.191 |
| 40 | 377 ms | 412 ms | 37.3 ms | 9.9% | 28.4 ms | $0.078 – $0.319 |
| 80 | 747 ms | 778 ms | 32.0 ms | 4.3% | 54.1 ms | $0.067 – $0.608 |
| 160 | 1.48 s | 1.54 s | 59.2 ms | 4.0% | 102 ms | $0.123 – $1.15 |
| 320 | 2.97 s | 3.03 s | 71.9 ms | 2.4% | 112 ms | $0.150 – $1.26 |
| 640 | 6.02 s | 6.05 s | 30.5 ms | 0.5% | 99.4 ms | $0.064 – $1.12 |
| 1280 | 11.9 s | 12.1 s | 222 ms | 1.9% | 518 ms | $0.462 – $5.82 |
| 2560 | 24.1 s | 24.3 s | 217 ms | 0.9% | 937 ms | $0.452 – $10.54 |

**How the total grows:** O(n) (linear), exponent 1.00 over 8 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 80 | At 2560 |
| --- | --- | --- | --- | --- | --- | --- |
| `runChecks (scheduler and process orchestration)` (no-dependencies) | check | O(n) | O(n) | ✅ matches | 763 ms | 24.2 s |
| `runChecks (scheduler and process orchestration)` (few-dependencies) | check | O(n) | O(n) | ✅ matches | 788 ms | 24.2 s |
| `runChecks (scheduler and process orchestration)` (frequent-barriers) | check | O(n) | O(n) | ✅ matches | 870 ms | 27.7 s |
| `runChecks (scheduler and process orchestration)` (with-reporting-hook) | check | O(n) | O(n) | ✅ matches | 792 ms | 24.1 s |
| `runRepoContract` (plain) | check | O(n) | O(n) | ✅ matches | 788 ms | 1.54 s (at 160) |
| `runRepoContract` (plain) | concurrency | O(1) | n/a | ❔ not enough data | 798 ms (at 16) | 798 ms (at 16) |
| `runRepoContract` (with-hooks) | check | O(n) | O(n) | ✅ matches | 796 ms | 1.55 s (at 160) |
| `runRepoContract` (with-hooks) | concurrency | O(1) | n/a | ❔ not enough data | 792 ms (at 16) | 792 ms (at 16) |

> **Could not be determined.** The big-O of these could not be measured, so they are not checked against their documentation:
>
> - `run-repo-contract (plain)` (varying concurrency): over the largest 5 concurrency sizes the timings do not follow one growth rate (R² 0.75, and a fit below 0.8 is not trusted; fitted exponent -0.34). The cost probably changes regime between sizes (a cache, a threshold, a batch size) or run-to-run noise outweighs the growth
> - `run-repo-contract (with-hooks)` (varying concurrency): over the largest 5 concurrency sizes the timings do not follow one growth rate (R² 0.75, and a fit below 0.8 is not trusted; fitted exponent -0.33). The cost probably changes regime between sizes (a cache, a threshold, a batch size) or run-to-run noise outweighs the growth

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

**Measured: O(n)** (exponent 0.98, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 197 ms | 201 ms | 60.3 ms | 2.8 MiB | 5 |
| 40 | 388 ms | 394 ms | 118 ms | 6.4 MiB | 3 |
| 80 | 763 ms | 764 ms | 239 ms | 11.1 MiB | 1 |
| 160 | 1.59 s | 1.79 s | 458 ms | 22.1 MiB | 1 |
| 320 | 3.03 s | 3.08 s | 898 ms | 44.1 MiB | 0 |
| 640 | 6.07 s | 6.07 s | 1.77 s | 42.8 MiB | 0 |
| 1280 | 12.1 s | 12.4 s | 3.57 s | 33.8 MiB | 0 |
| 2560 | 24.2 s | 24.5 s | 6.92 s | 49.4 MiB | 0 |

#### Variant `few-dependencies`

Every fifth check depends on its predecessor and one check in the middle is an isolated barrier -- the shape of a real contract.

**Measured: O(n)** (exponent 0.99, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 229 ms | 238 ms | 56.6 ms | 3.3 MiB | 4 |
| 40 | 410 ms | 418 ms | 112 ms | 6.5 MiB | 2 |
| 80 | 788 ms | 788 ms | 227 ms | 11.2 MiB | 1 |
| 160 | 1.55 s | 1.56 s | 452 ms | 22.4 MiB | 1 |
| 320 | 3.06 s | 3.08 s | 885 ms | 44.7 MiB | 0 |
| 640 | 6.09 s | 6.10 s | 1.76 s | 44.1 MiB | 0 |
| 1280 | 12.1 s | 12.5 s | 3.57 s | 36.5 MiB | 0 |
| 2560 | 24.2 s | 24.6 s | 7.05 s | 47.0 MiB | 0 |

#### Variant `frequent-barriers`

Every twentieth check is isolated, which forces everything before it to finish and everything after it to wait: the most serialized realistic shape.

**Measured: O(n)** (exponent 1.00, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 220 ms | 229 ms | 55.9 ms | 3.2 MiB | 5 |
| 40 | 431 ms | 445 ms | 119 ms | 6.5 MiB | 2 |
| 80 | 870 ms | 880 ms | 219 ms | 11.2 MiB | 1 |
| 160 | 1.73 s | 1.76 s | 435 ms | 22.7 MiB | 1 |
| 320 | 3.46 s | 3.74 s | 857 ms | 45.9 MiB | 0 |
| 640 | 6.95 s | 7.01 s | 1.72 s | 48.7 MiB | 0 |
| 1280 | 13.8 s | 14.1 s | 3.45 s | 10.0 MiB | 0 |
| 2560 | 27.7 s | 28.0 s | 6.77 s | 23.5 MiB | 0 |

#### Variant `with-reporting-hook`

The shape of a real contract (few dependencies) with an `onEvidence` hook that reads each check's evidence, as a progress printer or a log writer does.

**Measured: O(n)** (exponent 0.99, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 244 ms | 245 ms | 65.5 ms | 3.3 MiB | 4 |
| 40 | 418 ms | 421 ms | 132 ms | 6.5 MiB | 2 |
| 80 | 792 ms | 794 ms | 238 ms | 11.2 MiB | 1 |
| 160 | 1.55 s | 1.56 s | 460 ms | 22.4 MiB | 1 |
| 320 | 3.06 s | 3.07 s | 908 ms | 44.7 MiB | 0 |
| 640 | 6.11 s | 6.40 s | 1.79 s | 43.8 MiB | 0 |
| 1280 | 12.1 s | 12.2 s | 3.61 s | 36.0 MiB | 0 |
| 2560 | 24.1 s | 24.6 s | 7.03 s | 54.7 MiB | 0 |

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

**Measured: O(n)** (exponent 0.88, 4 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 232 ms | 237 ms | 64.9 ms | 3.0 MiB | 4 |
| 40 | 508 ms | 510 ms | 136 ms | 5.9 MiB | 2 |
| 80 | 788 ms | 802 ms | 242 ms | 11.6 MiB | 1 |
| 160 | 1.54 s | 1.57 s | 464 ms | 23.2 MiB | 1 |

##### Varying `concurrency`

How many checks run at a time.

**Expected: O(1).** More checks running at once never makes a run take longer; it shortens it until the machine's cores are busy, so the cost does not grow with it.

| concurrencys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 1 | 2.14 s | 2.16 s | 207 ms | 11.6 MiB | 0 |
| 2 | 1.15 s | 1.16 s | 224 ms | 11.6 MiB | 1 |
| 4 | 818 ms | 824 ms | 241 ms | 11.6 MiB | 1 |
| 8 | 800 ms | 802 ms | 242 ms | 11.6 MiB | 1 |
| 16 | 798 ms | 798 ms | 239 ms | 11.6 MiB | 1 |

#### Variant `with-hooks`

Both `onEvidence` and `onVerdict` read their argument, as a progress printer or a log writer does.

**Measured: O(n)** (exponent 0.91, 4 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 236 ms | 239 ms | 59.6 ms | 3.0 MiB | 4 |
| 40 | 417 ms | 423 ms | 132 ms | 5.9 MiB | 2 |
| 80 | 796 ms | 813 ms | 242 ms | 11.6 MiB | 1 |
| 160 | 1.55 s | 1.56 s | 461 ms | 23.1 MiB | 1 |

##### Varying `concurrency`

How many checks run at a time.

**Expected: O(1).** More checks running at once never makes a run take longer; it shortens it until the machine's cores are busy, so the cost does not grow with it.

| concurrencys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 1 | 2.11 s | 2.12 s | 198 ms | 11.6 MiB | 0 |
| 2 | 1.14 s | 1.17 s | 220 ms | 11.6 MiB | 1 |
| 4 | 817 ms | 829 ms | 241 ms | 11.6 MiB | 1 |
| 8 | 797 ms | 803 ms | 243 ms | 11.6 MiB | 1 |
| 16 | 792 ms | 799 ms | 235 ms | 11.6 MiB | 1 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 80 checks** (whole operation: 778 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `run-checks` | 1 | 788 ms | 788 ms | 101% |
| `run-repo-contract` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 0 | 0.0% |

**At 2560 checks** (whole operation: 24.3 s)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `run-checks` | 1 | 24.2 s | 24.2 s | 100% |
| _unattributed_ |  |  | 47.1 ms | 0.2% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-07T09:28:57.776Z` → `2026-12-07T09:44:44.874Z` (947 s), ci: CI (run 47790011052)
- Machine: AMD EPYC 7763 64-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.22.3, GitHub Actions
- Git: `71ea3e252705024496f118795a13668b87f9d995` on `dependabot/npm_and_yarn/dev-dependencies-882a5474e5`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560 checks: One configured check that spawns a process. 100 is a large real repository's contract (this one runs around forty); the ladder reaches 2,560 to expose how scheduling scales. It stops there, not at 10,240, because every check spawns a real process and larger sizes take minutes per sample.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

