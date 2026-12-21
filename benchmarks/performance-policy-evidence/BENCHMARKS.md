# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **80 checks** per operation, routing the work through `repo-contract` adds **239 µs** per operation compared with a bare-minimum baseline (**152% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 0.84). At list prices that is on the order of **~$0.001 – $0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (80 checks) | Largest (10240 checks) |
| --- | --- | --- |
| Added latency per operation | 239 µs | 27.8 ms |
| Added latency, relative to baseline | 152% | 221% |
| Added CPU time per operation | 1.26 ms | 31.8 ms |
| Added memory per operation (heap delta) | 354.0 KiB | 44.6 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.001 – $0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 4,191 ops/s | 36 ops/s |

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
| 20 | 49.5 µs | 148 µs | 100 µs | 202% | 101 µs | $0.00021 – $0.0011 |
| 40 | 82.9 µs | 247 µs | 163 µs | 196% | 167 µs | $0.00034 – $0.0019 |
| 80 | 157 µs | 397 µs | 239 µs | 152% | 1.26 ms | $0.0005 – $0.014 |
| 160 | 312 µs | 652 µs | 327 µs | 105% | 1.13 ms | $0.00068 – $0.013 |
| 320 | 510 µs | 1.45 ms | 889 µs | 174% | 966 µs | $0.0019 – $0.011 |
| 640 | 912 µs | 3.46 ms | 2.55 ms | 280% | 2.74 ms | $0.0053 – $0.031 |
| 1280 | 1.66 ms | 7.90 ms | 6.23 ms | 375% | 6.66 ms | $0.013 – $0.075 |
| 2560 | 3.13 ms | 11.4 ms | 8.24 ms | 264% | 8.74 ms | $0.017 – $0.098 |
| 5120 | 6.46 ms | 20.1 ms | 13.8 ms | 214% | 17.8 ms | $0.029 – $0.200 |
| 10240 | 12.6 ms | 40.4 ms | 27.8 ms | 221% | 31.8 ms | $0.058 – $0.358 |

**How the total grows:** O(n) (linear), exponent 0.84 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 80 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `buildEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 158 µs | 21.6 ms |
| `buildEvidence` (chatty-output) | check | O(n) | O(n) | ✅ matches | 1.79 ms | 255 ms |
| `runPolicies` (quiet-output) | check | O(n) | O(n) | ✅ matches | 71.6 µs | 15.9 ms |
| `runPolicies` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 87.0 µs | 26.6 ms |
| `runPolicies with an onVerdict hook` (quiet-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 69.3 µs | 16.5 ms |
| `runPolicies with an onVerdict hook` (chatty-output) | check | O(n) | O(n) | ✅ matches | 88.4 µs | 26.1 ms |
| `renderMarkdownSummary` | check | O(n log n) | O(n log n) | ✅ matches | 37.6 µs | 6.79 ms |
| `renderMarkdownSummary` | slowest | O(1) | O(1) | ✅ matches | 147 µs | 191 µs |
| `serializeRun` (quiet-output) | check | O(n) | O(n) | ✅ matches | 417 µs | 55.3 ms |
| `serializeRun` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 4.07 ms | 872 ms |
| `repoContractLogs saveEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 137 µs | 17.6 ms |
| `repoContractLogs saveEvidence` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 186 µs | 47.3 ms |
| `repoContractLogs prependVerdict` (quiet-output) | check | O(n) | O(n) | ✅ matches | 191 µs | 17.5 ms |
| `repoContractLogs prependVerdict` (chatty-output) | check | O(n) | O(n) | ✅ matches | 190 µs | 16.1 ms |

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
| 20 | 46.9 µs | 52.9 µs | 136 µs | 52.8 KiB | 21,321 |
| 40 | 82.6 µs | 86.4 µs | 206 µs | 104.3 KiB | 12,113 |
| 80 | 158 µs | 164 µs | 351 µs | 211.1 KiB | 6,340 |
| 160 | 313 µs | 322 µs | 673 µs | 436.0 KiB | 3,194 |
| 320 | 593 µs | 626 µs | 1.11 ms | 938.5 KiB | 1,686 |
| 640 | 1.21 ms | 1.35 ms | 2.35 ms | 2.1 MiB | 830 |
| 1280 | 4.33 ms | 4.53 ms | 5.44 ms | 4.7 MiB | 231 |
| 2560 | 6.51 ms | 6.73 ms | 8.11 ms | 8.0 MiB | 154 |
| 5120 | 11.7 ms | 12.4 ms | 13.7 ms | 14.5 MiB | 85 |
| 10240 | 21.6 ms | 21.9 ms | 25.5 ms | 27.6 MiB | 46 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.09, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 471 µs | 484 µs | 1.01 ms | 294.9 KiB | 2,122 |
| 40 | 857 µs | 873 µs | 1.41 ms | 585.9 KiB | 1,167 |
| 80 | 1.79 ms | 2.36 ms | 3.02 ms | 1.1 MiB | 560 |
| 160 | 3.33 ms | 3.61 ms | 4.70 ms | 2.3 MiB | 301 |
| 320 | 6.36 ms | 6.54 ms | 7.98 ms | 4.7 MiB | 157 |
| 640 | 12.8 ms | 13.1 ms | 15.2 ms | 9.8 MiB | 78 |
| 1280 | 27.5 ms | 28.0 ms | 31.6 ms | 20.1 MiB | 36 |
| 2560 | 61.5 ms | 84.7 ms | 70.7 ms | 38.7 MiB | 16 |
| 5120 | 129 ms | 146 ms | 197 ms | 73.5 MiB | 8 |
| 10240 | 255 ms | 259 ms | 403 ms | 145.2 MiB | 4 |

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

**Measured: O(n)** (exponent 1.10, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 28.8 µs | 32.1 µs | 30.0 µs | 48.1 KiB | 34,679 |
| 40 | 36.0 µs | 47.7 µs | 107 µs | 92.4 KiB | 27,749 |
| 80 | 71.6 µs | 96.2 µs | 201 µs | 188.3 KiB | 13,957 |
| 160 | 134 µs | 193 µs | 391 µs | 391.7 KiB | 7,436 |
| 320 | 277 µs | 393 µs | 677 µs | 853.1 KiB | 3,609 |
| 640 | 559 µs | 744 µs | 1.16 ms | 1.9 MiB | 1,787 |
| 1280 | 3.00 ms | 3.33 ms | 4.47 ms | 4.4 MiB | 333 |
| 2560 | 4.23 ms | 4.54 ms | 6.50 ms | 7.3 MiB | 236 |
| 5120 | 7.38 ms | 7.79 ms | 11.0 ms | 13.2 MiB | 136 |
| 10240 | 15.9 ms | 17.8 ms | 22.0 ms | 24.8 MiB | 63 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.11, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 28.0 µs | 30.7 µs | 86.3 µs | 54.0 KiB | 35,776 |
| 40 | 44.1 µs | 56.6 µs | 133 µs | 106.8 KiB | 22,700 |
| 80 | 87.0 µs | 116 µs | 265 µs | 217.0 KiB | 11,498 |
| 160 | 199 µs | 241 µs | 581 µs | 451.1 KiB | 5,036 |
| 320 | 403 µs | 499 µs | 1.30 ms | 970.6 KiB | 2,483 |
| 640 | 1.03 ms | 1.29 ms | 3.46 ms | 2.2 MiB | 973 |
| 1280 | 4.33 ms | 4.77 ms | 9.14 ms | 4.9 MiB | 231 |
| 2560 | 7.37 ms | 7.87 ms | 15.5 ms | 8.3 MiB | 136 |
| 5120 | 14.0 ms | 15.1 ms | 27.7 ms | 15.1 MiB | 71 |
| 10240 | 26.6 ms | 41.0 ms | 51.8 ms | 28.3 MiB | 38 |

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

**Measured: O(n log n)** (exponent 1.11, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 23.7 µs | 26.6 µs | 24.7 µs | 46.9 KiB | 42,223 |
| 40 | 35.5 µs | 47.7 µs | 103 µs | 92.5 KiB | 28,171 |
| 80 | 69.3 µs | 96.3 µs | 197 µs | 188.2 KiB | 14,425 |
| 160 | 136 µs | 198 µs | 391 µs | 393.2 KiB | 7,376 |
| 320 | 264 µs | 389 µs | 679 µs | 843.0 KiB | 3,785 |
| 640 | 548 µs | 764 µs | 1.22 ms | 1.9 MiB | 1,825 |
| 1280 | 3.21 ms | 3.70 ms | 4.96 ms | 4.4 MiB | 312 |
| 2560 | 4.39 ms | 5.22 ms | 6.77 ms | 7.3 MiB | 228 |
| 5120 | 7.66 ms | 7.84 ms | 10.9 ms | 13.2 MiB | 131 |
| 10240 | 16.5 ms | 16.8 ms | 23.1 ms | 24.9 MiB | 60 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.10, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 28.7 µs | 31.8 µs | 60.3 µs | 54.1 KiB | 34,857 |
| 40 | 40.4 µs | 56.7 µs | 108 µs | 106.8 KiB | 24,761 |
| 80 | 88.4 µs | 118 µs | 265 µs | 217.0 KiB | 11,307 |
| 160 | 188 µs | 244 µs | 565 µs | 451.1 KiB | 5,322 |
| 320 | 444 µs | 514 µs | 1.38 ms | 970.6 KiB | 2,252 |
| 640 | 1.02 ms | 1.17 ms | 3.51 ms | 2.2 MiB | 981 |
| 1280 | 4.37 ms | 4.58 ms | 8.93 ms | 4.8 MiB | 229 |
| 2560 | 6.84 ms | 7.21 ms | 14.6 ms | 8.2 MiB | 146 |
| 5120 | 13.4 ms | 13.9 ms | 27.8 ms | 14.9 MiB | 74 |
| 10240 | 26.1 ms | 26.8 ms | 51.2 ms | 28.3 MiB | 38 |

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

**Measured: O(n log n)** (exponent 1.36, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 16.4 µs | 24.1 µs | 17.0 µs | 30.4 KiB | 60,814 |
| 40 | 21.0 µs | 37.3 µs | 61.9 µs | 55.1 KiB | 47,667 |
| 80 | 37.6 µs | 53.9 µs | 110 µs | 104.4 KiB | 26,586 |
| 160 | 70.2 µs | 104 µs | 203 µs | 204.6 KiB | 14,240 |
| 320 | 79.1 µs | 145 µs | 273 µs | 297.9 KiB | 12,646 |
| 640 | 133 µs | 141 µs | 346 µs | 609.4 KiB | 7,537 |
| 1280 | 632 µs | 670 µs | 1.35 ms | 1.3 MiB | 1,583 |
| 2560 | 1.41 ms | 1.50 ms | 3.17 ms | 2.7 MiB | 710 |
| 5120 | 2.99 ms | 3.04 ms | 5.62 ms | 5.5 MiB | 334 |
| 10240 | 6.79 ms | 9.27 ms | 11.7 ms | 10.8 MiB | 147 |

##### Varying `slowest`

How many of the slowest checks the summary lists.

**Expected: O(1).** Each listed check adds one table row, so cost rises with this value until it reaches the 640 checks held during the sweep, then stops: the list never outgrows the checks it ranks. Sorting all 640 costs the same throughout, which keeps the rise to about half.

**Measured: O(1)** (exponent -0.01, 10 sizes): ✅ matches.

| slowests | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 148 µs | 159 µs | 464 µs | 615.8 KiB | 6,736 |
| 40 | 135 µs | 141 µs | 341 µs | 625.0 KiB | 7,425 |
| 80 | 147 µs | 170 µs | 399 µs | 628.1 KiB | 6,794 |
| 160 | 151 µs | 189 µs | 403 µs | 661.0 KiB | 6,617 |
| 320 | 161 µs | 177 µs | 411 µs | 731.5 KiB | 6,225 |
| 640 | 194 µs | 218 µs | 506 µs | 825.5 KiB | 5,145 |
| 1280 | 194 µs | 206 µs | 505 µs | 825.5 KiB | 5,163 |
| 2560 | 192 µs | 206 µs | 497 µs | 825.5 KiB | 5,210 |
| 5120 | 193 µs | 216 µs | 504 µs | 825.5 KiB | 5,184 |
| 10240 | 191 µs | 208 µs | 501 µs | 825.5 KiB | 5,242 |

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

**Measured: O(n)** (exponent 1.08, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 98.8 µs | 105 µs | 284 µs | 50.5 KiB | 10,126 |
| 40 | 179 µs | 188 µs | 459 µs | 109.0 KiB | 5,578 |
| 80 | 417 µs | 464 µs | 1.00 ms | 178.6 KiB | 2,399 |
| 160 | 725 µs | 794 µs | 1.40 ms | 355.8 KiB | 1,380 |
| 320 | 1.46 ms | 1.58 ms | 2.80 ms | 712.3 KiB | 686 |
| 640 | 2.65 ms | 2.77 ms | 4.08 ms | 1.4 MiB | 378 |
| 1280 | 5.36 ms | 5.50 ms | 6.97 ms | 2.8 MiB | 186 |
| 2560 | 10.8 ms | 24.8 ms | 11.2 ms | 5.7 MiB | 93 |
| 5120 | 21.7 ms | 25.2 ms | 22.2 ms | 11.3 MiB | 46 |
| 10240 | 55.3 ms | 71.5 ms | 55.9 ms | 22.7 MiB | 18 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.13, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.23 ms | 1.34 ms | 2.56 ms | 599.8 KiB | 812 |
| 40 | 2.12 ms | 2.25 ms | 3.49 ms | 1.2 MiB | 473 |
| 80 | 4.07 ms | 4.22 ms | 5.58 ms | 2.3 MiB | 246 |
| 160 | 7.80 ms | 7.98 ms | 8.67 ms | 4.6 MiB | 128 |
| 320 | 15.6 ms | 15.8 ms | 16.1 ms | 9.3 MiB | 64 |
| 640 | 37.7 ms | 44.0 ms | 38.2 ms | 18.5 MiB | 27 |
| 1280 | 93.6 ms | 94.8 ms | 94.1 ms | 37.0 MiB | 11 |
| 2560 | 206 ms | 207 ms | 207 ms | 73.9 MiB | 5 |
| 5120 | 435 ms | 442 ms | 449 ms | 147.7 MiB | 2 |
| 10240 | 872 ms | 876 ms | 894 ms | 295.3 MiB | 1 |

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

**Measured: O(n)** (exponent 1.03, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 62.8 µs | 88.4 µs | 217 µs | 97.9 KiB | 15,917 |
| 40 | 80.9 µs | 109 µs | 210 µs | 178.9 KiB | 12,357 |
| 80 | 137 µs | 143 µs | 342 µs | 322.2 KiB | 7,318 |
| 160 | 268 µs | 293 µs | 621 µs | 637.6 KiB | 3,738 |
| 320 | 516 µs | 577 µs | 1.05 ms | 1.2 MiB | 1,939 |
| 640 | 1.01 ms | 1.14 ms | 2.09 ms | 2.5 MiB | 985 |
| 1280 | 1.94 ms | 2.05 ms | 2.97 ms | 4.9 MiB | 516 |
| 2560 | 4.14 ms | 4.34 ms | 5.57 ms | 9.9 MiB | 242 |
| 5120 | 8.33 ms | 9.10 ms | 10.3 ms | 19.8 MiB | 120 |
| 10240 | 17.6 ms | 19.0 ms | 20.9 ms | 39.6 MiB | 57 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.21, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 52.7 µs | 59.3 µs | 170 µs | 281.2 KiB | 18,980 |
| 40 | 92.3 µs | 102 µs | 227 µs | 538.7 KiB | 10,836 |
| 80 | 186 µs | 206 µs | 460 µs | 1.0 MiB | 5,383 |
| 160 | 367 µs | 387 µs | 728 µs | 2.1 MiB | 2,726 |
| 320 | 851 µs | 1.01 ms | 1.94 ms | 4.2 MiB | 1,175 |
| 640 | 1.66 ms | 1.76 ms | 2.85 ms | 8.3 MiB | 602 |
| 1280 | 3.38 ms | 3.58 ms | 4.78 ms | 16.7 MiB | 295 |
| 2560 | 6.85 ms | 7.25 ms | 8.82 ms | 33.3 MiB | 146 |
| 5120 | 18.1 ms | 26.1 ms | 21.0 ms | 52.0 MiB | 55 |
| 10240 | 47.3 ms | 56.9 ms | 54.1 ms | 103.7 MiB | 21 |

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

**Measured: O(n)** (exponent 1.03, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 59.4 µs | 75.8 µs | 62.0 µs | 57.3 KiB | 16,821 |
| 40 | 104 µs | 142 µs | 106 µs | 113.3 KiB | 9,660 |
| 80 | 191 µs | 210 µs | 194 µs | 225.5 KiB | 5,243 |
| 160 | 343 µs | 373 µs | 1.37 ms | 450.0 KiB | 2,919 |
| 320 | 554 µs | 720 µs | 1.50 ms | 898.7 KiB | 1,805 |
| 640 | 1.00 ms | 1.06 ms | 2.02 ms | 1.8 MiB | 998 |
| 1280 | 1.86 ms | 1.97 ms | 2.57 ms | 3.5 MiB | 536 |
| 2560 | 3.73 ms | 4.12 ms | 3.97 ms | 6.9 MiB | 268 |
| 5120 | 7.74 ms | 8.70 ms | 7.81 ms | 13.8 MiB | 129 |
| 10240 | 17.5 ms | 18.8 ms | 18.0 ms | 27.7 MiB | 57 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 54.2 µs | 67.0 µs | 57.0 µs | 56.4 KiB | 18,446 |
| 40 | 97.1 µs | 110 µs | 100 µs | 111.7 KiB | 10,298 |
| 80 | 190 µs | 209 µs | 193 µs | 222.3 KiB | 5,253 |
| 160 | 346 µs | 389 µs | 1.38 ms | 443.6 KiB | 2,892 |
| 320 | 584 µs | 617 µs | 1.65 ms | 886.1 KiB | 1,712 |
| 640 | 1.04 ms | 1.10 ms | 2.29 ms | 1.7 MiB | 962 |
| 1280 | 2.02 ms | 2.35 ms | 3.69 ms | 3.5 MiB | 496 |
| 2560 | 3.89 ms | 3.95 ms | 5.42 ms | 6.9 MiB | 257 |
| 5120 | 7.84 ms | 8.04 ms | 10.3 ms | 13.8 MiB | 128 |
| 10240 | 16.1 ms | 16.5 ms | 21.0 ms | 27.7 MiB | 62 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 80 checks** (whole operation: 397 µs)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 158 µs | 158 µs | 40% |
| `run-policies` | 1 | 71.6 µs | 71.6 µs | 18% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 167 µs | 42% |

**At 10240 checks** (whole operation: 40.4 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 21.6 ms | 21.6 ms | 54% |
| `run-policies` | 1 | 15.9 ms | 15.9 ms | 39% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 2.82 ms | 7.0% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-21T09:38:45.408Z` → `2026-12-21T09:39:50.385Z` (65 s), ci: CI (run 50769704516)
- Machine: AMD EPYC 9V45 96-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `c87692cc9da3b27d2cfd53aca1e6b2cc18d61598` on `dependabot/npm_and_yarn/dev-dependencies-af1490af1f`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 checks: One check result entering evidence assembly and policy evaluation. 80 is a large real repository's contract; the ladder shows how both stages scale well beyond it.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

