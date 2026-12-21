# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **80 checks** per operation, routing the work through `repo-contract` adds **31.3 ms** per operation compared with a bare-minimum baseline (**6.1% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 0.99). At list prices that is on the order of **~$0.1 – $1 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (80 checks) | Largest (2560 checks) |
| --- | --- | --- |
| Added latency per operation | 31.3 ms | 353 ms |
| Added latency, relative to baseline | 6.1% | 2.2% |
| Added CPU time per operation | 50.4 ms | 1.66 s |
| Added memory per operation (heap delta) | 659.5 KiB | 41.8 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.1 – $1 | ~$1 – $10 |
| Single-core throughput ceiling of the overhead alone | 32 ops/s | 3 ops/s |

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
| 20 | 135 ms | 169 ms | 35.6 ms | 26% | 21.1 ms | $0.074 – $0.238 |
| 40 | 259 ms | 288 ms | 28.5 ms | 11% | 32.9 ms | $0.059 – $0.370 |
| 80 | 514 ms | 550 ms | 31.3 ms | 6.1% | 50.4 ms | $0.065 – $0.567 |
| 160 | 1.01 s | 1.08 s | 60.8 ms | 6.0% | 120 ms | $0.127 – $1.35 |
| 320 | 2.03 s | 2.11 s | 85.5 ms | 4.2% | 177 ms | $0.178 – $1.99 |
| 640 | 4.16 s | 4.23 s | 73.9 ms | 1.8% | 221 ms | $0.154 – $2.49 |
| 1280 | 8.17 s | 8.33 s | 161 ms | 2.0% | 412 ms | $0.336 – $4.64 |
| 2560 | 16.3 s | 16.7 s | 353 ms | 2.2% | 1.66 s | $0.736 – $18.69 |

**How the total grows:** O(n) (linear), exponent 0.99 over 8 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 80 | At 2560 |
| --- | --- | --- | --- | --- | --- | --- |
| `runChecks (scheduler and process orchestration)` (no-dependencies) | check | O(n) | O(n) | ✅ matches | 542 ms | 17.1 s |
| `runChecks (scheduler and process orchestration)` (few-dependencies) | check | O(n) | O(n) | ✅ matches | 544 ms | 16.9 s |
| `runChecks (scheduler and process orchestration)` (frequent-barriers) | check | O(n) | O(n) | ✅ matches | 608 ms | 19.7 s |
| `runChecks (scheduler and process orchestration)` (with-reporting-hook) | check | O(n) | O(n) | ✅ matches | 576 ms | 17.4 s |
| `runRepoContract` (plain) | check | O(n) | O(n) | ✅ matches | 560 ms | 1.11 s (at 160) |
| `runRepoContract` (plain) | concurrency | O(1) | n/a | ❔ not enough data | 568 ms (at 16) | 568 ms (at 16) |
| `runRepoContract` (with-hooks) | check | O(n) | O(n) | ✅ matches | 567 ms | 1.10 s (at 160) |
| `runRepoContract` (with-hooks) | concurrency | O(1) | n/a | ❔ not enough data | 569 ms (at 16) | 569 ms (at 16) |

> **Could not be determined.** The big-O of these could not be measured, so they are not checked against their documentation:
>
> - `run-repo-contract (plain)` (varying concurrency): over the largest 5 concurrency sizes the timings do not follow one growth rate (R² 0.78, and a fit below 0.8 is not trusted; fitted exponent -0.34). The cost probably changes regime between sizes (a cache, a threshold, a batch size) or run-to-run noise outweighs the growth
> - `run-repo-contract (with-hooks)` (varying concurrency): over the largest 5 concurrency sizes the timings do not follow one growth rate (R² 0.77, and a fit below 0.8 is not trusted; fitted exponent -0.34). The cost probably changes regime between sizes (a cache, a threshold, a batch size) or run-to-run noise outweighs the growth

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
| 20 | 135 ms | 137 ms | 47.5 ms | 2.8 MiB | 7 |
| 40 | 267 ms | 277 ms | 91.2 ms | 6.4 MiB | 4 |
| 80 | 542 ms | 544 ms | 177 ms | 11.0 MiB | 2 |
| 160 | 1.06 s | 1.10 s | 332 ms | 22.0 MiB | 1 |
| 320 | 2.14 s | 2.18 s | 669 ms | 44.0 MiB | 0 |
| 640 | 4.18 s | 4.23 s | 1.29 s | 42.4 MiB | 0 |
| 1280 | 8.71 s | 8.77 s | 2.68 s | 33.1 MiB | 0 |
| 2560 | 17.1 s | 17.2 s | 5.17 s | 47.7 MiB | 0 |

#### Variant `few-dependencies`

Every fifth check depends on its predecessor and one check in the middle is an isolated barrier -- the shape of a real contract.

**Measured: O(n)** (exponent 0.99, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 167 ms | 171 ms | 44.6 ms | 3.3 MiB | 6 |
| 40 | 277 ms | 290 ms | 86.2 ms | 6.5 MiB | 4 |
| 80 | 544 ms | 553 ms | 167 ms | 11.1 MiB | 2 |
| 160 | 1.10 s | 1.13 s | 336 ms | 22.3 MiB | 1 |
| 320 | 2.17 s | 2.25 s | 666 ms | 44.5 MiB | 0 |
| 640 | 4.30 s | 4.34 s | 1.33 s | 43.6 MiB | 0 |
| 1280 | 8.51 s | 8.60 s | 2.65 s | 35.4 MiB | 0 |
| 2560 | 16.9 s | 16.9 s | 5.15 s | 23.5 MiB | 0 |

#### Variant `frequent-barriers`

Every twentieth check is isolated, which forces everything before it to finish and everything after it to wait: the most serialized realistic shape.

**Measured: O(n)** (exponent 1.01, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 151 ms | 156 ms | 46.1 ms | 3.2 MiB | 7 |
| 40 | 302 ms | 306 ms | 86.8 ms | 6.5 MiB | 3 |
| 80 | 608 ms | 613 ms | 171 ms | 11.6 MiB | 2 |
| 160 | 1.21 s | 1.22 s | 323 ms | 22.5 MiB | 1 |
| 320 | 2.42 s | 2.42 s | 630 ms | 45.8 MiB | 0 |
| 640 | 4.91 s | 4.93 s | 1.28 s | 48.5 MiB | 0 |
| 1280 | 9.88 s | 9.97 s | 2.62 s | 9.1 MiB | 0 |
| 2560 | 19.7 s | 20.2 s | 5.15 s | 60.3 MiB | 0 |

#### Variant `with-reporting-hook`

The shape of a real contract (few dependencies) with an `onEvidence` hook that reads each check's evidence, as a progress printer or a log writer does.

**Measured: O(n)** (exponent 0.99, 8 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 176 ms | 187 ms | 48.3 ms | 3.2 MiB | 6 |
| 40 | 308 ms | 317 ms | 105 ms | 6.5 MiB | 3 |
| 80 | 576 ms | 578 ms | 183 ms | 11.1 MiB | 2 |
| 160 | 1.13 s | 1.17 s | 356 ms | 22.2 MiB | 1 |
| 320 | 2.20 s | 2.24 s | 686 ms | 44.5 MiB | 0 |
| 640 | 4.38 s | 4.40 s | 1.36 s | 43.4 MiB | 0 |
| 1280 | 8.78 s | 8.89 s | 2.75 s | 35.5 MiB | 0 |
| 2560 | 17.4 s | 17.5 s | 5.41 s | 52.2 MiB | 0 |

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

**Measured: O(n)** (exponent 0.87, 4 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 180 ms | 198 ms | 54.7 ms | 3.0 MiB | 6 |
| 40 | 304 ms | 323 ms | 105 ms | 5.8 MiB | 3 |
| 80 | 560 ms | 570 ms | 186 ms | 11.6 MiB | 2 |
| 160 | 1.11 s | 1.12 s | 365 ms | 23.1 MiB | 1 |

##### Varying `concurrency`

How many checks run at a time.

**Expected: O(1).** More checks running at once never makes a run take longer; it shortens it until the machine's cores are busy, so the cost does not grow with it.

| concurrencys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 1 | 1.50 s | 1.52 s | 142 ms | 11.5 MiB | 1 |
| 2 | 852 ms | 868 ms | 166 ms | 11.5 MiB | 1 |
| 4 | 593 ms | 606 ms | 192 ms | 11.5 MiB | 2 |
| 8 | 573 ms | 583 ms | 184 ms | 11.5 MiB | 2 |
| 16 | 568 ms | 584 ms | 179 ms | 11.5 MiB | 2 |

#### Variant `with-hooks`

Both `onEvidence` and `onVerdict` read their argument, as a progress printer or a log writer does.

**Measured: O(n)** (exponent 0.89, 4 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 173 ms | 179 ms | 45.6 ms | 3.0 MiB | 6 |
| 40 | 309 ms | 316 ms | 106 ms | 5.8 MiB | 3 |
| 80 | 567 ms | 595 ms | 188 ms | 11.6 MiB | 2 |
| 160 | 1.10 s | 1.11 s | 349 ms | 23.0 MiB | 1 |

##### Varying `concurrency`

How many checks run at a time.

**Expected: O(1).** More checks running at once never makes a run take longer; it shortens it until the machine's cores are busy, so the cost does not grow with it.

| concurrencys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 1 | 1.51 s | 1.52 s | 142 ms | 11.5 MiB | 1 |
| 2 | 843 ms | 846 ms | 171 ms | 11.5 MiB | 1 |
| 4 | 593 ms | 597 ms | 186 ms | 11.5 MiB | 2 |
| 8 | 574 ms | 578 ms | 187 ms | 11.5 MiB | 2 |
| 16 | 569 ms | 570 ms | 181 ms | 11.6 MiB | 2 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 80 checks** (whole operation: 550 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `run-checks` | 1 | 544 ms | 544 ms | 99% |
| `run-repo-contract` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 5.40 ms | 1.0% |

**At 2560 checks** (whole operation: 16.7 s)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `run-checks` | 1 | 16.9 s | 16.9 s | 101% |
| _unattributed_ |  |  | 0 | 0.0% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-21T09:27:41.477Z` → `2026-12-21T09:38:45.026Z` (664 s), ci: CI (run 50769704516)
- Machine: AMD EPYC 9V45 96-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `c87692cc9da3b27d2cfd53aca1e6b2cc18d61598` on `dependabot/npm_and_yarn/dev-dependencies-af1490af1f`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560 checks: One configured check that spawns a process. 100 is a large real repository's contract (this one runs around forty); the ladder reaches 2,560 to expose how scheduling scales. It stops there, not at 10,240, because every check spawns a real process and larger sizes take minutes per sample.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

