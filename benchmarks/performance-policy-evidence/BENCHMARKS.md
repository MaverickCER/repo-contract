# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **80 checks** per operation, routing the work through `repo-contract` adds **305 µs** per operation compared with a bare-minimum baseline (**169% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 0.83). At list prices that is on the order of **~$0.001 – $0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (80 checks) | Largest (10240 checks) |
| --- | --- | --- |
| Added latency per operation | 305 µs | 31.4 ms |
| Added latency, relative to baseline | 169% | 229% |
| Added CPU time per operation | 1.61 ms | 33.9 ms |
| Added memory per operation (heap delta) | 339.0 KiB | 45.3 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.001 – $0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 3,283 ops/s | 32 ops/s |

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
| 20 | 60.2 µs | 179 µs | 120 µs | 200% | 120 µs | $0.00025 – $0.0013 |
| 40 | 98.9 µs | 290 µs | 188 µs | 190% | 196 µs | $0.00039 – $0.0022 |
| 80 | 181 µs | 482 µs | 305 µs | 169% | 1.61 ms | $0.00063 – $0.018 |
| 160 | 348 µs | 860 µs | 517 µs | 148% | 2.17 ms | $0.0011 – $0.024 |
| 320 | 631 µs | 1.69 ms | 1.03 ms | 164% | 1.13 ms | $0.0022 – $0.013 |
| 640 | 1.06 ms | 4.00 ms | 2.93 ms | 276% | 3.37 ms | $0.0061 – $0.038 |
| 1280 | 1.91 ms | 8.94 ms | 7.07 ms | 370% | 7.52 ms | $0.015 – $0.085 |
| 2560 | 3.62 ms | 13.3 ms | 9.68 ms | 267% | 10.3 ms | $0.020 – $0.116 |
| 5120 | 6.91 ms | 23.1 ms | 16.2 ms | 234% | 17.2 ms | $0.034 – $0.194 |
| 10240 | 13.7 ms | 44.4 ms | 31.4 ms | 229% | 33.9 ms | $0.065 – $0.381 |

**How the total grows:** O(n) (linear), exponent 0.83 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 80 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `buildEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 205 µs | 24.2 ms |
| `buildEvidence` (chatty-output) | check | O(n) | O(n) | ✅ matches | 2.00 ms | 270 ms |
| `runPolicies` (quiet-output) | check | O(n) | O(n) | ✅ matches | 83.6 µs | 15.5 ms |
| `runPolicies` (chatty-output) | check | O(n) | O(n) | ✅ matches | 133 µs | 27.3 ms |
| `runPolicies with an onVerdict hook` (quiet-output) | check | O(n) | O(n) | ✅ matches | 86.8 µs | 14.8 ms |
| `runPolicies with an onVerdict hook` (chatty-output) | check | O(n) | O(n) | ✅ matches | 137 µs | 26.9 ms |
| `renderMarkdownSummary` | check | O(n log n) | O(n log n) | ✅ matches | 55.3 µs | 7.09 ms |
| `renderMarkdownSummary` | slowest | O(1) | O(1) | ✅ matches | 191 µs | 281 µs |
| `serializeRun` (quiet-output) | check | O(n) | O(n) | ✅ matches | 528 µs | 63.9 ms |
| `serializeRun` (chatty-output) | check | O(n) | O(n) | ✅ matches | 5.33 ms | 992 ms |
| `repoContractLogs saveEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 161 µs | 17.2 ms |
| `repoContractLogs saveEvidence` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 225 µs | 48.3 ms |
| `repoContractLogs prependVerdict` (quiet-output) | check | O(n) | O(n) | ✅ matches | 204 µs | 16.7 ms |
| `repoContractLogs prependVerdict` (chatty-output) | check | O(n) | O(n) | ✅ matches | 208 µs | 19.4 ms |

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

**Measured: O(n)** (exponent 0.95, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 64.8 µs | 70.4 µs | 243 µs | 52.8 KiB | 15,429 |
| 40 | 107 µs | 113 µs | 336 µs | 104.3 KiB | 9,346 |
| 80 | 205 µs | 214 µs | 601 µs | 211.2 KiB | 4,885 |
| 160 | 370 µs | 437 µs | 914 µs | 436.0 KiB | 2,701 |
| 320 | 715 µs | 748 µs | 1.52 ms | 938.5 KiB | 1,398 |
| 640 | 1.43 ms | 1.50 ms | 2.98 ms | 2.1 MiB | 700 |
| 1280 | 5.27 ms | 5.51 ms | 6.99 ms | 4.7 MiB | 190 |
| 2560 | 7.74 ms | 7.91 ms | 9.80 ms | 8.0 MiB | 129 |
| 5120 | 13.1 ms | 13.4 ms | 15.8 ms | 14.5 MiB | 76 |
| 10240 | 24.2 ms | 24.7 ms | 28.2 ms | 27.5 MiB | 41 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.07, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 558 µs | 591 µs | 1.42 ms | 294.9 KiB | 1,792 |
| 40 | 1.13 ms | 1.45 ms | 2.96 ms | 587.1 KiB | 885 |
| 80 | 2.00 ms | 2.46 ms | 4.64 ms | 1.1 MiB | 501 |
| 160 | 3.72 ms | 4.18 ms | 6.58 ms | 2.3 MiB | 269 |
| 320 | 7.20 ms | 7.62 ms | 10.7 ms | 4.7 MiB | 139 |
| 640 | 14.3 ms | 15.6 ms | 18.8 ms | 9.7 MiB | 70 |
| 1280 | 30.3 ms | 30.6 ms | 38.2 ms | 20.1 MiB | 33 |
| 2560 | 59.4 ms | 63.5 ms | 73.3 ms | 38.7 MiB | 17 |
| 5120 | 138 ms | 138 ms | 216 ms | 73.5 MiB | 7 |
| 10240 | 270 ms | 273 ms | 432 ms | 145.2 MiB | 4 |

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

**Measured: O(n)** (exponent 1.00, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 33.1 µs | 37.5 µs | 34.4 µs | 48.1 KiB | 30,219 |
| 40 | 49.8 µs | 60.5 µs | 177 µs | 92.4 KiB | 20,072 |
| 80 | 83.6 µs | 91.1 µs | 244 µs | 188.1 KiB | 11,966 |
| 160 | 175 µs | 208 µs | 545 µs | 393.0 KiB | 5,705 |
| 320 | 347 µs | 443 µs | 925 µs | 845.0 KiB | 2,886 |
| 640 | 707 µs | 875 µs | 1.69 ms | 1.9 MiB | 1,415 |
| 1280 | 3.95 ms | 4.10 ms | 6.25 ms | 4.4 MiB | 253 |
| 2560 | 5.32 ms | 5.47 ms | 8.07 ms | 7.3 MiB | 188 |
| 5120 | 8.31 ms | 8.54 ms | 12.2 ms | 13.2 MiB | 120 |
| 10240 | 15.5 ms | 16.2 ms | 22.6 ms | 24.5 MiB | 64 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.01, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 33.3 µs | 35.0 µs | 47.9 µs | 54.1 KiB | 29,990 |
| 40 | 62.7 µs | 66.8 µs | 222 µs | 106.9 KiB | 15,951 |
| 80 | 133 µs | 143 µs | 447 µs | 217.2 KiB | 7,518 |
| 160 | 296 µs | 325 µs | 1.02 ms | 451.7 KiB | 3,382 |
| 320 | 575 µs | 615 µs | 1.92 ms | 970.6 KiB | 1,738 |
| 640 | 1.33 ms | 1.37 ms | 5.06 ms | 2.2 MiB | 752 |
| 1280 | 4.79 ms | 4.97 ms | 10.9 ms | 4.8 MiB | 209 |
| 2560 | 6.61 ms | 6.91 ms | 15.7 ms | 8.3 MiB | 151 |
| 5120 | 12.4 ms | 15.6 ms | 30.8 ms | 15.1 MiB | 81 |
| 10240 | 27.3 ms | 29.7 ms | 67.6 ms | 28.1 MiB | 37 |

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

**Measured: O(n)** (exponent 0.97, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 27.1 µs | 30.2 µs | 28.5 µs | 46.9 KiB | 36,900 |
| 40 | 50.8 µs | 54.5 µs | 182 µs | 92.5 KiB | 19,686 |
| 80 | 86.8 µs | 105 µs | 268 µs | 188.2 KiB | 11,517 |
| 160 | 176 µs | 220 µs | 551 µs | 393.2 KiB | 5,672 |
| 320 | 349 µs | 450 µs | 952 µs | 853.6 KiB | 2,865 |
| 640 | 729 µs | 885 µs | 1.89 ms | 1.9 MiB | 1,371 |
| 1280 | 3.90 ms | 4.30 ms | 6.28 ms | 4.4 MiB | 257 |
| 2560 | 5.31 ms | 5.45 ms | 8.02 ms | 7.3 MiB | 188 |
| 5120 | 8.07 ms | 8.55 ms | 12.1 ms | 12.6 MiB | 124 |
| 10240 | 14.8 ms | 22.6 ms | 21.5 ms | 24.6 MiB | 68 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.01, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 34.0 µs | 36.9 µs | 35.8 µs | 54.2 KiB | 29,396 |
| 40 | 64.1 µs | 68.7 µs | 218 µs | 106.9 KiB | 15,589 |
| 80 | 137 µs | 150 µs | 458 µs | 217.2 KiB | 7,324 |
| 160 | 292 µs | 326 µs | 1.01 ms | 451.7 KiB | 3,420 |
| 320 | 558 µs | 644 µs | 1.95 ms | 970.6 KiB | 1,793 |
| 640 | 1.27 ms | 1.35 ms | 4.77 ms | 2.2 MiB | 786 |
| 1280 | 4.80 ms | 5.10 ms | 11.0 ms | 4.9 MiB | 208 |
| 2560 | 6.61 ms | 8.04 ms | 15.9 ms | 8.3 MiB | 151 |
| 5120 | 11.9 ms | 13.0 ms | 30.0 ms | 15.1 MiB | 84 |
| 10240 | 26.9 ms | 27.2 ms | 68.1 ms | 28.0 MiB | 37 |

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

**Measured: O(n log n)** (exponent 1.22, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 19.8 µs | 29.8 µs | 20.2 µs | 30.4 KiB | 50,475 |
| 40 | 29.4 µs | 37.8 µs | 96.7 µs | 55.1 KiB | 33,992 |
| 80 | 55.3 µs | 80.6 µs | 184 µs | 104.5 KiB | 18,070 |
| 160 | 101 µs | 132 µs | 317 µs | 204.7 KiB | 9,907 |
| 320 | 158 µs | 236 µs | 513 µs | 401.5 KiB | 6,332 |
| 640 | 200 µs | 208 µs | 680 µs | 614.5 KiB | 4,998 |
| 1280 | 923 µs | 963 µs | 3.07 ms | 1.3 MiB | 1,084 |
| 2560 | 1.70 ms | 1.75 ms | 4.41 ms | 2.7 MiB | 588 |
| 5120 | 3.44 ms | 3.61 ms | 7.19 ms | 5.5 MiB | 291 |
| 10240 | 7.09 ms | 7.36 ms | 12.8 ms | 10.8 MiB | 141 |

##### Varying `slowest`

How many of the slowest checks the summary lists.

**Expected: O(1).** Each listed check adds one table row, so cost rises with this value until it reaches the 640 checks held during the sweep, then stops: the list never outgrows the checks it ranks. Sorting all 640 costs the same throughout, which keeps the rise to about half.

**Measured: O(1)** (exponent 0.02, 10 sizes): ✅ matches.

| slowests | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 186 µs | 197 µs | 571 µs | 613.5 KiB | 5,376 |
| 40 | 198 µs | 210 µs | 675 µs | 617.6 KiB | 5,045 |
| 80 | 191 µs | 199 µs | 569 µs | 628.1 KiB | 5,229 |
| 160 | 212 µs | 222 µs | 687 µs | 662.5 KiB | 4,720 |
| 320 | 227 µs | 254 µs | 706 µs | 722.4 KiB | 4,403 |
| 640 | 260 µs | 271 µs | 729 µs | 825.5 KiB | 3,853 |
| 1280 | 280 µs | 297 µs | 918 µs | 828.1 KiB | 3,567 |
| 2560 | 260 µs | 272 µs | 737 µs | 825.5 KiB | 3,852 |
| 5120 | 283 µs | 302 µs | 921 µs | 828.1 KiB | 3,537 |
| 10240 | 281 µs | 293 µs | 918 µs | 828.1 KiB | 3,564 |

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

**Measured: O(n)** (exponent 1.04, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 140 µs | 146 µs | 474 µs | 45.5 KiB | 7,155 |
| 40 | 258 µs | 271 µs | 812 µs | 115.7 KiB | 3,874 |
| 80 | 528 µs | 551 µs | 1.40 ms | 178.6 KiB | 1,893 |
| 160 | 1.04 ms | 1.07 ms | 2.76 ms | 357.3 KiB | 963 |
| 320 | 1.85 ms | 1.95 ms | 3.86 ms | 712.3 KiB | 540 |
| 640 | 3.44 ms | 3.60 ms | 5.57 ms | 1.4 MiB | 290 |
| 1280 | 6.93 ms | 7.11 ms | 9.27 ms | 2.8 MiB | 144 |
| 2560 | 13.9 ms | 14.2 ms | 16.6 ms | 5.7 MiB | 72 |
| 5120 | 27.9 ms | 28.0 ms | 30.8 ms | 11.3 MiB | 36 |
| 10240 | 63.9 ms | 64.5 ms | 67.5 ms | 22.7 MiB | 16 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.08, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.58 ms | 1.69 ms | 3.57 ms | 599.8 KiB | 631 |
| 40 | 2.82 ms | 2.92 ms | 4.90 ms | 1.2 MiB | 355 |
| 80 | 5.33 ms | 5.43 ms | 7.50 ms | 2.3 MiB | 188 |
| 160 | 10.3 ms | 10.6 ms | 12.8 ms | 4.6 MiB | 97 |
| 320 | 20.8 ms | 21.1 ms | 23.8 ms | 9.3 MiB | 48 |
| 640 | 48.7 ms | 50.8 ms | 52.5 ms | 18.5 MiB | 21 |
| 1280 | 107 ms | 111 ms | 109 ms | 37.0 MiB | 9 |
| 2560 | 223 ms | 225 ms | 224 ms | 73.9 MiB | 4 |
| 5120 | 454 ms | 459 ms | 470 ms | 147.7 MiB | 2 |
| 10240 | 992 ms | 999 ms | 1.03 s | 295.3 MiB | 1 |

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

**Measured: O(n)** (exponent 0.97, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 64.6 µs | 87.0 µs | 204 µs | 98.0 KiB | 15,472 |
| 40 | 98.8 µs | 116 µs | 314 µs | 178.9 KiB | 10,124 |
| 80 | 161 µs | 172 µs | 466 µs | 322.2 KiB | 6,222 |
| 160 | 308 µs | 329 µs | 830 µs | 637.7 KiB | 3,246 |
| 320 | 594 µs | 612 µs | 1.40 ms | 1.2 MiB | 1,685 |
| 640 | 1.18 ms | 1.27 ms | 2.83 ms | 2.5 MiB | 847 |
| 1280 | 2.17 ms | 2.25 ms | 3.67 ms | 4.9 MiB | 460 |
| 2560 | 4.23 ms | 4.42 ms | 6.00 ms | 9.9 MiB | 236 |
| 5120 | 8.43 ms | 8.62 ms | 11.0 ms | 19.8 MiB | 119 |
| 10240 | 17.2 ms | 22.2 ms | 21.0 ms | 39.6 MiB | 58 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.19, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 60.6 µs | 67.7 µs | 217 µs | 281.2 KiB | 16,502 |
| 40 | 110 µs | 121 µs | 334 µs | 538.9 KiB | 9,099 |
| 80 | 225 µs | 235 µs | 630 µs | 1.0 MiB | 4,441 |
| 160 | 469 µs | 484 µs | 1.28 ms | 2.1 MiB | 2,132 |
| 320 | 859 µs | 908 µs | 1.72 ms | 4.2 MiB | 1,164 |
| 640 | 1.79 ms | 1.90 ms | 3.61 ms | 8.3 MiB | 559 |
| 1280 | 3.38 ms | 3.66 ms | 5.54 ms | 16.7 MiB | 296 |
| 2560 | 6.75 ms | 7.24 ms | 9.48 ms | 33.3 MiB | 148 |
| 5120 | 18.0 ms | 20.0 ms | 22.1 ms | 51.9 MiB | 56 |
| 10240 | 48.3 ms | 49.9 ms | 61.2 ms | 103.7 MiB | 21 |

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

**Measured: O(n)** (exponent 0.96, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 68.5 µs | 92.9 µs | 72.0 µs | 57.3 KiB | 14,607 |
| 40 | 114 µs | 135 µs | 118 µs | 113.3 KiB | 8,770 |
| 80 | 204 µs | 225 µs | 208 µs | 225.5 KiB | 4,891 |
| 160 | 389 µs | 415 µs | 395 µs | 450.0 KiB | 2,572 |
| 320 | 673 µs | 708 µs | 2.22 ms | 898.7 KiB | 1,486 |
| 640 | 1.17 ms | 1.23 ms | 2.72 ms | 1.8 MiB | 854 |
| 1280 | 2.15 ms | 2.19 ms | 3.40 ms | 3.5 MiB | 464 |
| 2560 | 4.17 ms | 4.34 ms | 4.57 ms | 7.0 MiB | 240 |
| 5120 | 8.24 ms | 8.65 ms | 8.56 ms | 14.0 MiB | 121 |
| 10240 | 16.7 ms | 17.7 ms | 17.1 ms | 28.1 MiB | 60 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 65.2 µs | 67.4 µs | 69.0 µs | 57.3 KiB | 15,326 |
| 40 | 112 µs | 133 µs | 116 µs | 113.3 KiB | 8,919 |
| 80 | 208 µs | 236 µs | 211 µs | 225.5 KiB | 4,817 |
| 160 | 405 µs | 436 µs | 1.25 ms | 450.0 KiB | 2,466 |
| 320 | 694 µs | 737 µs | 2.14 ms | 898.7 KiB | 1,441 |
| 640 | 1.25 ms | 1.27 ms | 2.79 ms | 1.8 MiB | 803 |
| 1280 | 2.35 ms | 2.37 ms | 4.43 ms | 3.5 MiB | 426 |
| 2560 | 4.47 ms | 4.58 ms | 6.41 ms | 7.0 MiB | 224 |
| 5120 | 9.37 ms | 9.54 ms | 12.8 ms | 14.0 MiB | 107 |
| 10240 | 19.4 ms | 20.0 ms | 25.5 ms | 28.1 MiB | 51 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 80 checks** (whole operation: 482 µs)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 205 µs | 205 µs | 42% |
| `run-policies` | 1 | 83.6 µs | 83.6 µs | 17% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 194 µs | 40% |

**At 10240 checks** (whole operation: 44.4 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 24.2 ms | 24.2 ms | 55% |
| `run-policies` | 1 | 15.5 ms | 15.5 ms | 35% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 4.62 ms | 10% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-24T05:37:33.450Z` → `2026-12-24T05:38:47.615Z` (74 s), ci: CI (run 51517569966)
- Machine: Intel(R) Xeon(R) 6975P-C, 4 logical core(s) (2 physical), 15701 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `27281060023d811d72d98edd16e888c25f7251d2` on `dependabot/npm_and_yarn/domutils-4.1.2`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 checks: One check result entering evidence assembly and policy evaluation. 80 is a large real repository's contract; the ladder shows how both stages scale well beyond it.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

