# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **80 checks** per operation, routing the work through `repo-contract` adds **365 µs** per operation compared with a bare-minimum baseline (**122% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 0.86). At list prices that is on the order of **~$0.001 – $0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (80 checks) | Largest (10240 checks) |
| --- | --- | --- |
| Added latency per operation | 365 µs | 47.1 ms |
| Added latency, relative to baseline | 122% | 209% |
| Added CPU time per operation | 1.87 ms | 50.1 ms |
| Added memory per operation (heap delta) | 354.1 KiB | 44.8 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.001 – $0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 2,743 ops/s | 21 ops/s |

## 1. End-to-end: the package's total impact

Shows what a contract run pays, after the checks have finished, for turning their raw results into structured evidence and a verdict, compared with the bare minimum of parsing each check's output and counting its findings. Neither side runs a process; this is pure CPU on data already in memory, paid once per contract run.

- **Baseline (no package):** Parse each check's JSON output and count its findings by hand -- the least anyone would do to know what the checks said.
- **With the package:** `buildEvidence` assembles the run's evidence record and `runPolicies` evaluates every check's policy against it, with dependency lookups.

Both sides use empty or minimal functions on purpose. The difference is then the package's own cost, not the cost of the work an application would plug into it. Real applications add their own work on top; this is the floor the package imposes.

**Variables that could change this result**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| checks evaluated | swept | The tier axis: how many check results are turned into evidence and judged. |
| output per check | fixed at "about 500 bytes" | Output volume is measured as a variant in each function below. |
| policy work | fixed at "reads its own parsed output and its dependencies' evidence" | A real, non-trivial policy; an application's own policy logic adds its own cost on top. |
| dependency lookups | fixed at "about 15% of checks depend on an earlier check" | Exercises the per-check dependency-evidence gathering loop. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

The baseline is an empty or minimal function, so it costs almost nothing. The _relative_ overhead can then look enormous (shown as a multiple of the baseline). Read the absolute columns (time, CPU and dollars added): they are what a bill and a latency budget are made of.

| checks | Baseline | With package | Added | Added vs baseline | Added CPU | Est. $ / 1M ops |
| --- | --- | --- | --- | --- | --- | --- |
| 20 | 91.9 µs | 266 µs | 178 µs | 193% | 182 µs | $0.00037 – $0.002 |
| 40 | 156 µs | 422 µs | 265 µs | 170% | 1.38 ms | $0.00055 – $0.015 |
| 80 | 299 µs | 680 µs | 365 µs | 122% | 1.87 ms | $0.00076 – $0.021 |
| 160 | 534 µs | 1.25 ms | 730 µs | 137% | 699 µs | $0.0015 – $0.0079 |
| 320 | 890 µs | 2.50 ms | 1.61 ms | 181% | 1.65 ms | $0.0034 – $0.019 |
| 640 | 1.57 ms | 5.84 ms | 4.18 ms | 266% | 4.59 ms | $0.0087 – $0.052 |
| 1280 | 2.99 ms | 13.4 ms | 10.4 ms | 347% | 11.1 ms | $0.022 – $0.125 |
| 2560 | 5.76 ms | 19.7 ms | 13.9 ms | 242% | 14.6 ms | $0.029 – $0.164 |
| 5120 | 11.4 ms | 35.6 ms | 24.1 ms | 211% | 26.1 ms | $0.050 – $0.293 |
| 10240 | 22.6 ms | 69.6 ms | 47.1 ms | 209% | 50.1 ms | $0.098 – $0.564 |

**How the total grows:** O(n) (linear), exponent 0.86 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 80 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `buildEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 312 µs | 38.9 ms |
| `buildEvidence` (chatty-output) | check | O(n) | O(n) | ✅ matches | 3.00 ms | 412 ms |
| `runPolicies` (quiet-output) | check | O(n) | O(n) | ✅ matches | 163 µs | 26.4 ms |
| `runPolicies` (chatty-output) | check | O(n) | O(n) | ✅ matches | 194 µs | 37.5 ms |
| `runPolicies with an onVerdict hook` (quiet-output) | check | O(n) | O(n) | ✅ matches | 166 µs | 27.6 ms |
| `runPolicies with an onVerdict hook` (chatty-output) | check | O(n) | O(n) | ✅ matches | 206 µs | 36.1 ms |
| `renderMarkdownSummary` | check | O(n log n) | O(n log n) | ✅ matches | 76.8 µs | 9.22 ms |
| `renderMarkdownSummary` | slowest | O(1) | O(1) | ✅ matches | 286 µs | 421 µs |
| `serializeRun` (quiet-output) | check | O(n) | O(n) | ✅ matches | 753 µs | 95.9 ms |
| `serializeRun` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 7.73 ms | 1.50 s |
| `repoContractLogs saveEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 269 µs | 29.1 ms |
| `repoContractLogs saveEvidence` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 315 µs | 63.2 ms |
| `repoContractLogs prependVerdict` (quiet-output) | check | O(n) | O(n) | ✅ matches | 349 µs | 26.3 ms |
| `repoContractLogs prependVerdict` (chatty-output) | check | O(n) | O(n) | ✅ matches | 341 µs | 29.1 ms |

### `buildEvidence`

**Why we benchmark it.** Every contract run assembles one evidence record from all its checks' results; it is the structured, shareable artifact the run produces.

**What poor performance would mean.** Slower contract runs after the tools have already finished, growing with the number of checks and with how much each prints; a super-linear regression would show first in repositories with chatty linters.

**Expected growth: O(n).** It processes each check's result once -- parsing its configured output format and recording one evidence entry -- so cost is proportional to the number of checks and the bytes of output they carry.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| checks evaluated | swept | The tier axis: how many check results are turned into evidence and judged. |
| output per check | variant | How many bytes of parsed JSON output each check produced: a quiet tool (500 B) versus a chatty linter (10 KB). |
| output format | fixed at "json" | Text and YAML outputs take other parsers and are not covered. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Once per contract run, before policies are evaluated.

#### Variant `quiet-output`

Each check printed about 500 bytes of JSON.

**Measured: O(n)** (exponent 0.98, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 90.2 µs | 95.9 µs | 270 µs | 52.9 KiB | 11,089 |
| 40 | 163 µs | 171 µs | 446 µs | 104.5 KiB | 6,129 |
| 80 | 312 µs | 325 µs | 784 µs | 211.4 KiB | 3,205 |
| 160 | 593 µs | 643 µs | 1.35 ms | 436.3 KiB | 1,686 |
| 320 | 1.19 ms | 1.23 ms | 2.73 ms | 938.9 KiB | 842 |
| 640 | 2.16 ms | 2.45 ms | 3.64 ms | 2.1 MiB | 462 |
| 1280 | 7.36 ms | 7.71 ms | 9.09 ms | 4.7 MiB | 136 |
| 2560 | 11.4 ms | 12.0 ms | 13.5 ms | 8.0 MiB | 87 |
| 5120 | 20.1 ms | 21.6 ms | 22.5 ms | 14.5 MiB | 50 |
| 10240 | 38.9 ms | 39.3 ms | 43.0 ms | 27.6 MiB | 26 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.06, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 802 µs | 846 µs | 1.57 ms | 294.9 KiB | 1,247 |
| 40 | 1.59 ms | 1.62 ms | 3.18 ms | 587.1 KiB | 627 |
| 80 | 3.00 ms | 3.54 ms | 4.73 ms | 1.1 MiB | 333 |
| 160 | 5.65 ms | 5.88 ms | 7.66 ms | 2.3 MiB | 177 |
| 320 | 11.1 ms | 13.3 ms | 13.6 ms | 4.7 MiB | 90 |
| 640 | 21.9 ms | 22.1 ms | 25.4 ms | 9.8 MiB | 46 |
| 1280 | 46.7 ms | 47.1 ms | 52.2 ms | 20.1 MiB | 21 |
| 2560 | 91.0 ms | 99.4 ms | 101 ms | 38.7 MiB | 11 |
| 5120 | 207 ms | 213 ms | 307 ms | 73.5 MiB | 5 |
| 10240 | 412 ms | 417 ms | 614 ms | 145.2 MiB | 2 |

### `runPolicies`

**Why we benchmark it.** It turns evidence into the verdict a contract run reports and exits with; it evaluates every check's policy, which is where a repository's own rules run.

**What poor performance would mean.** Slower verdicts in proportion to the number of checks, and a super-linear dependency lookup would make the largest contracts the slowest to judge.

**Expected growth: O(n).** Each check's policy runs once with a context built from its own result and its dependencies' evidence (looked up in a map), so cost is proportional to the number of checks.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| checks evaluated | swept | The tier axis: how many check results are turned into evidence and judged. |
| output per check | variant | How many bytes of parsed JSON output each check produced: a quiet tool (500 B) versus a chatty linter (10 KB). |
| policy work | fixed at "reads its own parsed output and its dependencies' evidence" | A real, non-trivial policy; an application's own policy logic adds its own cost on top. |
| dependency lookups | fixed at "about 15% of checks depend on an earlier check" | Exercises the per-check dependency-evidence gathering loop. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Once per contract run, after evidence is built.

#### Variant `quiet-output`

Each check printed about 500 bytes of JSON.

**Measured: O(n)** (exponent 1.03, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 55.1 µs | 68.1 µs | 60.9 µs | 48.1 KiB | 18,159 |
| 40 | 93.6 µs | 109 µs | 263 µs | 92.5 KiB | 10,683 |
| 80 | 163 µs | 204 µs | 507 µs | 188.5 KiB | 6,124 |
| 160 | 292 µs | 402 µs | 873 µs | 393.8 KiB | 3,425 |
| 320 | 608 µs | 775 µs | 1.55 ms | 855.2 KiB | 1,646 |
| 640 | 1.19 ms | 1.50 ms | 3.00 ms | 1.9 MiB | 840 |
| 1280 | 5.11 ms | 6.17 ms | 7.75 ms | 4.4 MiB | 196 |
| 2560 | 7.40 ms | 7.89 ms | 10.5 ms | 7.3 MiB | 135 |
| 5120 | 13.2 ms | 14.1 ms | 17.8 ms | 13.2 MiB | 76 |
| 10240 | 26.4 ms | 26.7 ms | 34.5 ms | 24.7 MiB | 38 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.01, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 56.3 µs | 59.7 µs | 223 µs | 54.1 KiB | 17,763 |
| 40 | 114 µs | 120 µs | 320 µs | 107.0 KiB | 8,809 |
| 80 | 194 µs | 236 µs | 632 µs | 217.5 KiB | 5,165 |
| 160 | 352 µs | 450 µs | 1.10 ms | 451.7 KiB | 2,837 |
| 320 | 899 µs | 990 µs | 3.35 ms | 975.6 KiB | 1,112 |
| 640 | 1.81 ms | 2.16 ms | 5.32 ms | 2.2 MiB | 552 |
| 1280 | 6.93 ms | 7.92 ms | 13.0 ms | 4.9 MiB | 144 |
| 2560 | 9.97 ms | 11.3 ms | 20.3 ms | 8.3 MiB | 100 |
| 5120 | 18.3 ms | 20.5 ms | 36.3 ms | 15.0 MiB | 55 |
| 10240 | 37.5 ms | 38.2 ms | 72.1 ms | 28.2 MiB | 27 |

### `runPolicies with an onVerdict hook`

**Why we benchmark it.** Every contract run that reports verdicts as they arrive (the CLI and any editor integration) passes this hook; its cost must stay negligible next to the policies themselves.

**What poor performance would mean.** Progress reporting would slow the verdict it reports on, and a hook that costs more than the policy would make reporting something people switch off.

**Expected growth: O(n).** The hook is called once per check with its own result, so it adds a constant per check to the linear policy pass.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| checks evaluated | swept | The tier axis: how many check results are turned into evidence and judged. |
| output per check | variant | How many bytes of parsed JSON output each check produced: a quiet tool (500 B) versus a chatty linter (10 KB). |
| policy work | fixed at "reads its own parsed output and its dependencies' evidence" | A real, non-trivial policy; an application's own policy logic adds its own cost on top. |
| dependency lookups | fixed at "about 15% of checks depend on an earlier check" | Exercises the per-check dependency-evidence gathering loop. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation, which passes no hook; measured to show what the hook adds.

#### Variant `quiet-output`

Each check printed about 500 bytes of JSON.

**Measured: O(n)** (exponent 1.03, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 50.3 µs | 56.4 µs | 178 µs | 47.0 KiB | 19,870 |
| 40 | 93.6 µs | 103 µs | 275 µs | 92.6 KiB | 10,681 |
| 80 | 166 µs | 204 µs | 497 µs | 188.5 KiB | 6,030 |
| 160 | 321 µs | 417 µs | 935 µs | 393.9 KiB | 3,111 |
| 320 | 567 µs | 646 µs | 1.57 ms | 854.7 KiB | 1,765 |
| 640 | 1.26 ms | 1.67 ms | 3.10 ms | 1.9 MiB | 796 |
| 1280 | 5.43 ms | 5.89 ms | 8.00 ms | 4.4 MiB | 184 |
| 2560 | 7.83 ms | 8.17 ms | 11.0 ms | 7.3 MiB | 128 |
| 5120 | 14.3 ms | 17.4 ms | 19.6 ms | 13.2 MiB | 70 |
| 10240 | 27.6 ms | 31.7 ms | 36.0 ms | 24.7 MiB | 36 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.00, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 57.4 µs | 63.9 µs | 114 µs | 54.2 KiB | 17,419 |
| 40 | 95.9 µs | 105 µs | 305 µs | 107.0 KiB | 10,430 |
| 80 | 206 µs | 250 µs | 666 µs | 217.5 KiB | 4,857 |
| 160 | 426 µs | 516 µs | 1.44 ms | 452.9 KiB | 2,347 |
| 320 | 731 µs | 943 µs | 2.13 ms | 967.2 KiB | 1,369 |
| 640 | 1.79 ms | 2.20 ms | 5.34 ms | 2.2 MiB | 558 |
| 1280 | 7.07 ms | 8.36 ms | 13.2 ms | 4.9 MiB | 141 |
| 2560 | 9.98 ms | 10.7 ms | 20.3 ms | 8.3 MiB | 100 |
| 5120 | 18.4 ms | 19.1 ms | 36.9 ms | 15.1 MiB | 54 |
| 10240 | 36.1 ms | 36.6 ms | 69.7 ms | 28.0 MiB | 28 |

### `renderMarkdownSummary`

**Why we benchmark it.** Every contract run that reports to a pull request or a job summary renders its verdict as Markdown once, from all of its checks.

**What poor performance would mean.** A slower report at the end of every run, growing with the number of checks and with the length of each failure's rationale.

**Expected growth: O(n log n).** Each check is counted and listed once, and the checks are sorted by duration to find the slowest, so cost grows a little faster than the number of checks.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| checks evaluated | swept | The tier axis: how many check results are turned into evidence and judged. |
| slowest | swept | How many of the slowest checks the summary lists. |
| outcomes | fixed at "every tenth check fails and every fifth warns" | Failures print their whole rationale in a fenced block, so more of them cost more. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation, which ends at the verdict.

**Measured: O(n log n)** (exponent 1.17, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 31.0 µs | 46.4 µs | 32.3 µs | 30.4 KiB | 32,298 |
| 40 | 42.1 µs | 55.0 µs | 137 µs | 55.2 KiB | 23,731 |
| 80 | 76.8 µs | 108 µs | 232 µs | 104.5 KiB | 13,018 |
| 160 | 143 µs | 201 µs | 428 µs | 204.7 KiB | 6,978 |
| 320 | 327 µs | 540 µs | 985 µs | 401.8 KiB | 3,056 |
| 640 | 312 µs | 333 µs | 1.20 ms | 599.5 KiB | 3,207 |
| 1280 | 1.15 ms | 1.23 ms | 3.19 ms | 1.3 MiB | 866 |
| 2560 | 2.16 ms | 2.21 ms | 4.74 ms | 2.7 MiB | 462 |
| 5120 | 4.46 ms | 4.91 ms | 8.48 ms | 5.5 MiB | 224 |
| 10240 | 9.22 ms | 9.32 ms | 16.0 ms | 10.8 MiB | 108 |

##### Varying `slowest`

How many of the slowest checks the summary lists.

**Expected: O(1).** Each listed check adds one table row, so cost rises with this value until it reaches the 640 checks held during the sweep, then stops: the list never outgrows the checks it ranks. Sorting all 640 costs the same throughout, which keeps the rise to about half.

**Measured: O(1)** (exponent 0.00, 10 sizes): ✅ matches.

| slowests | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 276 µs | 311 µs | 866 µs | 619.7 KiB | 3,627 |
| 40 | 278 µs | 313 µs | 868 µs | 619.9 KiB | 3,596 |
| 80 | 286 µs | 303 µs | 878 µs | 623.9 KiB | 3,502 |
| 160 | 299 µs | 331 µs | 893 µs | 666.7 KiB | 3,344 |
| 320 | 326 µs | 357 µs | 915 µs | 715.9 KiB | 3,063 |
| 640 | 418 µs | 492 µs | 1.30 ms | 833.1 KiB | 2,393 |
| 1280 | 423 µs | 480 µs | 1.32 ms | 833.1 KiB | 2,362 |
| 2560 | 423 µs | 443 µs | 1.30 ms | 833.1 KiB | 2,365 |
| 5120 | 424 µs | 492 µs | 1.32 ms | 833.1 KiB | 2,359 |
| 10240 | 421 µs | 459 µs | 1.31 ms | 833.1 KiB | 2,376 |

### `serializeRun`

**Why we benchmark it.** A contract run that keeps its result as files serializes its evidence and verdict once.

**What poor performance would mean.** A slower end to every run that persists its result, growing with the number of checks and with how much each printed.

**Expected growth: O(n).** Both documents are walked once by the JSON serializer, so cost is proportional to the number of checks and the text they hold.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| checks evaluated | swept | The tier axis: how many check results are turned into evidence and judged. |
| output per check | variant | How many bytes of parsed JSON output each check produced: a quiet tool (500 B) versus a chatty linter (10 KB). |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation, which ends at the verdict.

#### Variant `quiet-output`

Each check printed about 500 bytes of JSON.

**Measured: O(n)** (exponent 1.05, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 218 µs | 237 µs | 727 µs | 45.8 KiB | 4,577 |
| 40 | 395 µs | 418 µs | 1.16 ms | 90.2 KiB | 2,532 |
| 80 | 753 µs | 784 µs | 1.56 ms | 178.6 KiB | 1,328 |
| 160 | 1.45 ms | 1.50 ms | 3.05 ms | 357.3 KiB | 689 |
| 320 | 2.66 ms | 2.81 ms | 4.62 ms | 712.3 KiB | 376 |
| 640 | 5.16 ms | 5.33 ms | 7.26 ms | 1.4 MiB | 194 |
| 1280 | 10.1 ms | 10.5 ms | 12.4 ms | 2.8 MiB | 99 |
| 2560 | 20.6 ms | 20.8 ms | 22.9 ms | 5.7 MiB | 49 |
| 5120 | 41.3 ms | 41.6 ms | 41.7 ms | 11.3 MiB | 24 |
| 10240 | 95.9 ms | 102 ms | 96.3 ms | 22.7 MiB | 10 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.11, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 2.16 ms | 2.32 ms | 3.98 ms | 599.8 KiB | 462 |
| 40 | 3.96 ms | 4.13 ms | 5.93 ms | 1.2 MiB | 252 |
| 80 | 7.73 ms | 7.93 ms | 9.96 ms | 2.3 MiB | 129 |
| 160 | 14.9 ms | 15.1 ms | 16.9 ms | 4.6 MiB | 67 |
| 320 | 29.5 ms | 29.7 ms | 30.1 ms | 9.3 MiB | 34 |
| 640 | 67.3 ms | 67.7 ms | 67.8 ms | 18.5 MiB | 15 |
| 1280 | 169 ms | 170 ms | 170 ms | 37.0 MiB | 6 |
| 2560 | 361 ms | 371 ms | 362 ms | 73.9 MiB | 3 |
| 5120 | 733 ms | 734 ms | 752 ms | 147.7 MiB | 1 |
| 10240 | 1.50 s | 1.52 s | 1.54 s | 295.3 MiB | 1 |

### `repoContractLogs saveEvidence`

**Why we benchmark it.** Runs once per check in every contract run that keeps logs (the default), so its cost is paid by every developer and every CI job.

**What poor performance would mean.** Keeping logs would slow every run in proportion to how much the tools print, and a pre-push hook that feels slower is a hook people skip.

**Expected growth: O(n).** Each check's evidence is rendered once and handed to one write, in order, so the cost is proportional to the number of checks and the text they printed.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| checks evaluated | swept | The tier axis: how many check results are turned into evidence and judged. |
| output per check | variant | How many bytes of parsed JSON output each check produced: a quiet tool (500 B) versus a chatty linter (10 KB). |
| filesystem | fixed at "an in-memory stand-in" | The real disk adds its own latency per file; the benchmark isolates the package's own rendering and queueing, as the standard asks (no real I/O). |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation; logs are an opt-in hook.

#### Variant `quiet-output`

Each check printed about 500 bytes of JSON.

**Measured: O(n)** (exponent 1.01, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 119 µs | 154 µs | 470 µs | 98.0 KiB | 8,426 |
| 40 | 153 µs | 193 µs | 438 µs | 179.0 KiB | 6,544 |
| 80 | 269 µs | 318 µs | 741 µs | 328.4 KiB | 3,718 |
| 160 | 482 µs | 529 µs | 1.20 ms | 637.9 KiB | 2,076 |
| 320 | 963 µs | 1.36 ms | 2.45 ms | 1.2 MiB | 1,039 |
| 640 | 1.77 ms | 1.96 ms | 3.33 ms | 2.5 MiB | 564 |
| 1280 | 3.32 ms | 3.50 ms | 4.80 ms | 4.9 MiB | 301 |
| 2560 | 6.47 ms | 6.85 ms | 8.36 ms | 9.9 MiB | 155 |
| 5120 | 13.3 ms | 13.9 ms | 16.0 ms | 19.8 MiB | 75 |
| 10240 | 29.1 ms | 29.9 ms | 33.7 ms | 39.6 MiB | 34 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.19, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 94.1 µs | 102 µs | 300 µs | 281.1 KiB | 10,630 |
| 40 | 167 µs | 211 µs | 449 µs | 539.5 KiB | 6,005 |
| 80 | 315 µs | 340 µs | 793 µs | 1.0 MiB | 3,173 |
| 160 | 606 µs | 634 µs | 1.34 ms | 2.1 MiB | 1,651 |
| 320 | 1.28 ms | 1.37 ms | 2.75 ms | 4.2 MiB | 783 |
| 640 | 2.42 ms | 2.54 ms | 4.06 ms | 8.3 MiB | 413 |
| 1280 | 4.77 ms | 5.00 ms | 6.64 ms | 16.7 MiB | 209 |
| 2560 | 9.67 ms | 10.8 ms | 12.2 ms | 33.3 MiB | 103 |
| 5120 | 26.0 ms | 27.5 ms | 29.7 ms | 52.0 MiB | 38 |
| 10240 | 63.2 ms | 68.7 ms | 74.1 ms | 103.7 MiB | 16 |

### `repoContractLogs prependVerdict`

**Why we benchmark it.** Runs once per check at the end of every contract run that keeps logs, rewriting the file each one already has.

**What poor performance would mean.** The end of every run would wait on rewriting every log, in proportion to how much each tool printed.

**Expected growth: O(n).** Each log is read once and written once with the verdict on top, so the cost is proportional to the number of checks and the text each holds.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| checks evaluated | swept | The tier axis: how many check results are turned into evidence and judged. |
| output per check | variant | How many bytes of parsed JSON output each check produced: a quiet tool (500 B) versus a chatty linter (10 KB). |
| filesystem | fixed at "an in-memory stand-in" | The real disk adds its own latency per file; not covered. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation; logs are an opt-in hook.

#### Variant `quiet-output`

Each check printed about 500 bytes of JSON.

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 105 µs | 133 µs | 109 µs | 57.4 KiB | 9,541 |
| 40 | 183 µs | 204 µs | 187 µs | 113.5 KiB | 5,455 |
| 80 | 349 µs | 383 µs | 1.08 ms | 225.7 KiB | 2,866 |
| 160 | 603 µs | 663 µs | 2.06 ms | 450.0 KiB | 1,658 |
| 320 | 953 µs | 1.02 ms | 2.37 ms | 898.9 KiB | 1,049 |
| 640 | 1.70 ms | 1.83 ms | 3.17 ms | 1.8 MiB | 587 |
| 1280 | 3.18 ms | 3.35 ms | 3.80 ms | 3.5 MiB | 314 |
| 2560 | 6.91 ms | 7.47 ms | 7.23 ms | 6.9 MiB | 145 |
| 5120 | 13.2 ms | 13.6 ms | 13.2 ms | 13.8 MiB | 76 |
| 10240 | 26.3 ms | 27.6 ms | 26.8 ms | 27.7 MiB | 38 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.02, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 97.3 µs | 117 µs | 101 µs | 56.5 KiB | 10,276 |
| 40 | 178 µs | 199 µs | 182 µs | 111.8 KiB | 5,608 |
| 80 | 341 µs | 360 µs | 1.20 ms | 222.5 KiB | 2,936 |
| 160 | 540 µs | 580 µs | 1.84 ms | 443.7 KiB | 1,851 |
| 320 | 965 µs | 1.06 ms | 2.34 ms | 886.2 KiB | 1,036 |
| 640 | 1.70 ms | 1.73 ms | 3.15 ms | 1.7 MiB | 590 |
| 1280 | 3.22 ms | 3.24 ms | 4.93 ms | 3.5 MiB | 310 |
| 2560 | 6.44 ms | 6.55 ms | 8.29 ms | 6.9 MiB | 155 |
| 5120 | 12.9 ms | 14.0 ms | 15.7 ms | 13.8 MiB | 77 |
| 10240 | 29.1 ms | 29.7 ms | 34.5 ms | 27.7 MiB | 34 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 80 checks** (whole operation: 680 µs)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 312 µs | 312 µs | 46% |
| `run-policies` | 1 | 163 µs | 163 µs | 24% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 205 µs | 30% |

**At 10240 checks** (whole operation: 69.6 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 38.9 ms | 38.9 ms | 56% |
| `run-policies` | 1 | 26.4 ms | 26.4 ms | 38% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 4.33 ms | 6.2% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-11T10:30:26.430Z` → `2026-12-11T10:31:59.584Z` (93 s), ci: CI (run 48761363202)
- Machine: AMD EPYC 7763 64-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.22.3, GitHub Actions
- Git: `9075db91f725e06fdd6eabef19bc113a03d52564` on `dependabot/npm_and_yarn/cross-spawn-7.1.2`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 checks: One check result entering evidence assembly and policy evaluation. 80 is a large real repository's contract; the ladder shows how both stages scale well beyond it.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

