# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **640 entrys** per operation, routing the work through `repo-contract` adds **1.88 ms** per operation compared with a bare-minimum baseline (**261% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 0.99). At list prices that is on the order of **~$0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (640 entrys) | Largest (10240 entrys) |
| --- | --- | --- |
| Added latency per operation | 1.88 ms | 31.7 ms |
| Added latency, relative to baseline | 261% | 396% |
| Added CPU time per operation | 1.68 ms | 31.0 ms |
| Added memory per operation (heap delta) | 1.5 MiB | 23.8 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 532 ops/s | 32 ops/s |

## 1. End-to-end: the package's total impact

Shows what a check pays, once per run, to read an exception registry, reconcile it with what the check found and write it back, compared with the bare minimum of parsing the file and matching ids by hand. It is pure in-memory work, paid by every check that keeps a registry.

- **Baseline (no package):** Parse the registry JSON and match each finding to a record by id with a Map -- the least anyone would do.
- **With the package:** `loadExceptionRegistry` reads the registry, `reconcileExceptions` matches the findings and `writeExceptionRegistry` serializes it back.

Both sides use empty or minimal functions on purpose. The difference is then the package's own cost, not the cost of the work an application would plug into it. Real applications add their own work on top; this is the floor the package imposes.

**Variables that could change this result**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| entries | swept | The tier axis: how many entries the main input holds (records, findings, rules, fields or classifications, as each function says). |
| filesystem | fixed at "an in-memory stand-in" | A real disk adds its own latency; the benchmark isolates the package's own work, as the standard asks (no real I/O). |
| runtime | fixed at "Node (V8)" | Measured on Node only. |
| match rate | fixed at "every finding matches a record" | A registry with stale or new entries does a little more work. |

The baseline is an empty or minimal function, so it costs almost nothing. The _relative_ overhead can then look enormous (shown as a multiple of the baseline). Read the absolute columns (time, CPU and dollars added): they are what a bill and a latency budget are made of.

| entrys | Baseline | With package | Added | Added vs baseline | Added CPU | Est. $ / 1M ops |
| --- | --- | --- | --- | --- | --- | --- |
| 20 | 45.3 µs | 324 µs | 284 µs | 627% | 805 µs | $0.00059 – $0.0091 |
| 40 | 67.2 µs | 651 µs | 584 µs | 869% | 1.83 ms | $0.0012 – $0.021 |
| 80 | 111 µs | 789 µs | 664 µs | 599% | 2.22 ms | $0.0014 – $0.025 |
| 160 | 203 µs | 923 µs | 716 µs | 353% | 2.49 ms | $0.0015 – $0.028 |
| 320 | 393 µs | 1.53 ms | 1.14 ms | 289% | 2.80 ms | $0.0024 – $0.032 |
| 640 | 720 µs | 2.61 ms | 1.88 ms | 261% | 1.68 ms | $0.0039 – $0.019 |
| 1280 | 1.13 ms | 4.62 ms | 3.46 ms | 306% | 3.26 ms | $0.0072 – $0.037 |
| 2560 | 1.99 ms | 9.57 ms | 7.54 ms | 378% | 7.32 ms | $0.016 – $0.082 |
| 5120 | 3.98 ms | 19.3 ms | 15.3 ms | 384% | 15.2 ms | $0.032 – $0.171 |
| 10240 | 8.00 ms | 39.7 ms | 31.7 ms | 396% | 31.0 ms | $0.066 – $0.348 |

**How the total grows:** O(n) (linear), exponent 0.99 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 640 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `reconcileExceptions` | entry | O(n) | O(n) | ✅ matches | 366 µs | 3.67 ms |
| `reconcileExceptions` | existing-records | O(n) | O(n log n) | 🟡 close (neighbouring class) | 59.8 µs | 1.34 ms |
| `loadExceptionRegistry` | entry | O(n) | O(n) | ✅ matches | 555 µs | 6.11 ms |
| `writeExceptionRegistry` | entry | O(n log n) | O(n) | 🟡 close (neighbouring class) | 1.71 ms | 28.1 ms |
| `resolveExceptionPolicy` (glob-match) | entry | O(n) | O(n) | ✅ matches | 32.9 ms | 504 ms |
| `resolveExceptionPolicy` (every-category) | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 145 µs | 4.28 ms |
| `evaluateExceptionRecord` | entry | O(n) | O(n) | ✅ matches | 60.0 ms | 954 ms |
| `evaluateExceptionRecord` | rules | O(n) | O(n) | ✅ matches | 30.8 ms | 497 ms |
| `validateExceptionPolicyConfig` | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 79.1 µs | 3.46 ms |
| `validateExceptionPolicyConfig` | valid-requirements | O(n) | O(n) | ✅ matches | 13.3 µs | 131 µs |
| `hashRequirementFields` | entry | O(n) | O(n) | ✅ matches | 151 µs | 2.03 ms |

### `reconcileExceptions`

**Why we benchmark it.** Every check that keeps an exception registry reconciles it with what it found on every run, so its cost is paid by every contract run that has exceptions.

**What poor performance would mean.** Slower runs in proportion to the registry and the findings, and a quadratic match would punish the repositories with the most exceptions.

**Expected growth: O(n).** It indexes the existing records by id in a Map and looks each finding up once, so cost is proportional to the findings plus the records.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| findings | swept | The tier axis: findings to match. |
| existing-records | swept | How many records the registry already holds. |
| match rate | fixed at "findings carry the even ids 0, 2, 4 ...; each one below the registry's size matches a record" | Matched findings reuse a record; the rest create a stub. With the registry at its base size of 640 records at most 320 findings match (half of them at 640 findings); on the registry sweep, every finding matches once the registry holds twice as many records. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Called once per run, between reading and writing the registry, but not attributed: the end-to-end run reconciles a registry in which every finding matches, while this benchmark holds the registry at 640 records with only some findings matching, so its time would misstate that share.

**Measured: O(n)** (exponent 0.85, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 107 µs | 139 µs | 426 µs | 115.4 KiB | 9,346 |
| 40 | 76.9 µs | 84.9 µs | 309 µs | 98.8 KiB | 13,007 |
| 80 | 80.9 µs | 87.1 µs | 281 µs | 120.4 KiB | 12,359 |
| 160 | 110 µs | 113 µs | 387 µs | 159.3 KiB | 9,118 |
| 320 | 148 µs | 155 µs | 478 µs | 237.1 KiB | 6,745 |
| 640 | 366 µs | 539 µs | 1.31 ms | 656.2 KiB | 2,732 |
| 1280 | 540 µs | 553 µs | 1.55 ms | 1.0 MiB | 1,853 |
| 2560 | 1.05 ms | 1.08 ms | 2.89 ms | 2.1 MiB | 955 |
| 5120 | 1.93 ms | 2.03 ms | 3.69 ms | 4.3 MiB | 519 |
| 10240 | 3.67 ms | 3.77 ms | 4.78 ms | 8.6 MiB | 273 |

##### Varying `existing-records`

How many records the registry already holds.

**Expected: O(n).** Each existing record is indexed once and checked for staleness once.

**Measured: O(n log n)** (exponent 1.13, 10 sizes): 🟡 close (neighbouring class).

| existing-records | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 11.1 µs | 11.6 µs | 11.3 µs | 17.0 KiB | 89,886 |
| 40 | 11.5 µs | 12.0 µs | 11.8 µs | 16.3 KiB | 87,046 |
| 80 | 14.8 µs | 15.5 µs | 21.8 µs | 20.5 KiB | 67,483 |
| 160 | 21.6 µs | 22.3 µs | 57.8 µs | 28.6 KiB | 46,277 |
| 320 | 35.8 µs | 37.4 µs | 116 µs | 48.4 KiB | 27,962 |
| 640 | 59.8 µs | 67.1 µs | 209 µs | 86.7 KiB | 16,709 |
| 1280 | 122 µs | 125 µs | 415 µs | 166.1 KiB | 8,215 |
| 2560 | 253 µs | 260 µs | 793 µs | 329.7 KiB | 3,951 |
| 5120 | 622 µs | 642 µs | 1.81 ms | 634.3 KiB | 1,609 |
| 10240 | 1.34 ms | 1.38 ms | 4.11 ms | 1.3 MiB | 744 |

### `loadExceptionRegistry`

**Why we benchmark it.** Every check that keeps a registry reads it at the start of every run.

**What poor performance would mean.** Slower starts for every check in proportion to the registry, which is the part of a contract run that cannot be skipped.

**Expected growth: O(n).** The file is parsed once and its array is handed to the schema once, so cost is proportional to the size of the registry.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| records | swept | The tier axis: records in the registry. |
| filesystem | fixed at "an in-memory stand-in" | A real disk adds its own latency; the benchmark isolates the package's own work, as the standard asks (no real I/O). |
| schema | fixed at "accepts every array" | A caller's own schema adds its own validation cost on top. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Once per run, before reconciling.

**Measured: O(n)** (exponent 0.88, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 106 µs | 344 µs | 109 µs | 12.4 KiB | 9,431 |
| 40 | 93.2 µs | 160 µs | 346 µs | 17.7 KiB | 10,733 |
| 80 | 345 µs | 419 µs | 1.10 ms | 30.2 KiB | 2,898 |
| 160 | 271 µs | 778 µs | 280 µs | 54.8 KiB | 3,689 |
| 320 | 309 µs | 441 µs | 958 µs | 101.1 KiB | 3,234 |
| 640 | 555 µs | 598 µs | 1.53 ms | 196.5 KiB | 1,803 |
| 1280 | 1.07 ms | 1.44 ms | 3.11 ms | 387.4 KiB | 938 |
| 2560 | 2.08 ms | 2.39 ms | 3.86 ms | 767.4 KiB | 480 |
| 5120 | 3.84 ms | 4.03 ms | 6.19 ms | 1.5 MiB | 260 |
| 10240 | 6.11 ms | 6.85 ms | 8.85 ms | 3.0 MiB | 164 |

### `writeExceptionRegistry`

**Why we benchmark it.** Every check that reconciles a registry writes it back when it changed.

**What poor performance would mean.** Slower runs whenever a registry changes, in proportion to its size.

**Expected growth: O(n log n).** Each record's keys are put in canonical order and the whole registry is serialized once, so cost grows a little faster than the number of records.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| records | swept | The tier axis: records written. |
| filesystem | fixed at "an in-memory stand-in" | A real disk adds its own latency; the benchmark isolates the package's own work, as the standard asks (no real I/O). |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Once per run, after reconciling, when the registry changed.

**Measured: O(n)** (exponent 1.01, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 87.3 µs | 104 µs | 362 µs | 44.3 KiB | 11,453 |
| 40 | 147 µs | 192 µs | 535 µs | 83.3 KiB | 6,810 |
| 80 | 272 µs | 297 µs | 930 µs | 162.0 KiB | 3,670 |
| 160 | 490 µs | 531 µs | 1.46 ms | 319.5 KiB | 2,041 |
| 320 | 970 µs | 1.04 ms | 2.93 ms | 634.7 KiB | 1,031 |
| 640 | 1.71 ms | 1.80 ms | 3.69 ms | 1.2 MiB | 584 |
| 1280 | 3.10 ms | 3.26 ms | 5.17 ms | 2.5 MiB | 323 |
| 2560 | 5.98 ms | 6.19 ms | 8.20 ms | 4.9 MiB | 167 |
| 5120 | 12.3 ms | 12.6 ms | 14.8 ms | 9.8 MiB | 82 |
| 10240 | 28.1 ms | 28.5 ms | 31.4 ms | 19.7 MiB | 36 |

### `resolveExceptionPolicy`

**Why we benchmark it.** It decides, for each exception record, which policy applies, and runs once per classification of every record.

**What poor performance would mean.** Slower judgement of every record in proportion to how many rules a policy has.

**Expected growth: O(n).** It scans the group's rules for an exact match and then for glob matches, so cost is proportional to the number of rules.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| rules | swept | The tier axis: rules in the group. |
| category | variant | An exact rule, a category matched by a glob, or every category at once. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation, which reads and writes a registry.

#### Variant `glob-match`

The category matches one glob rule.

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.86 ms | 2.13 ms | 4.69 ms | 652.5 KiB | 539 |
| 40 | 2.24 ms | 3.46 ms | 4.26 ms | 1.3 MiB | 446 |
| 80 | 4.18 ms | 5.47 ms | 6.21 ms | 2.6 MiB | 239 |
| 160 | 8.20 ms | 9.87 ms | 10.3 ms | 5.3 MiB | 122 |
| 320 | 16.1 ms | 19.6 ms | 18.6 ms | 10.6 MiB | 62 |
| 640 | 32.9 ms | 33.8 ms | 38.9 ms | 21.5 MiB | 30 |
| 1280 | 63.6 ms | 65.2 ms | 66.9 ms | 43.7 MiB | 16 |
| 2560 | 126 ms | 130 ms | 130 ms | 25.9 MiB | 8 |
| 5120 | 255 ms | 255 ms | 259 ms | 54.2 MiB | 4 |
| 10240 | 504 ms | 509 ms | 517 ms | 47.0 MiB | 2 |

#### Variant `every-category`

The category is `*`: every rule is combined with the stricter-of rule.

**Measured: O(n log n)** (exponent 1.17, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 6.76 µs | 9.09 µs | 7.18 µs | 7.4 KiB | 147,969 |
| 40 | 11.6 µs | 12.4 µs | 24.1 µs | 14.0 KiB | 86,546 |
| 80 | 21.0 µs | 23.4 µs | 80.7 µs | 27.3 KiB | 47,646 |
| 160 | 38.7 µs | 43.4 µs | 137 µs | 53.9 KiB | 25,859 |
| 320 | 73.1 µs | 85.4 µs | 240 µs | 107.0 KiB | 13,683 |
| 640 | 145 µs | 169 µs | 477 µs | 213.3 KiB | 6,917 |
| 1280 | 542 µs | 585 µs | 1.56 ms | 516.0 KiB | 1,844 |
| 2560 | 1.11 ms | 1.19 ms | 3.19 ms | 1.0 MiB | 905 |
| 5120 | 2.04 ms | 2.25 ms | 4.11 ms | 2.1 MiB | 490 |
| 10240 | 4.28 ms | 4.44 ms | 6.90 ms | 4.2 MiB | 234 |

### `evaluateExceptionRecord`

**Why we benchmark it.** It decides whether one record is permitted, and runs for every record of a registry.

**What poor performance would mean.** Slower judgement of a whole registry, multiplied by the number of classifications each record carries and the rules each policy has.

**Expected growth: O(n).** Each classification is resolved once, so cost is proportional to the number of classifications.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| classifications | swept | The tier axis: classifications the record is judged under. |
| rules | swept | How many rules the policy group has. |
| requirements | fixed at 4 | How many fields the policy's matching rule requires. Each costs one field read and one trim, which is too small next to resolving the rules to measure a growth rate of its own. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation, which reads and writes a registry.

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 2.24 ms | 2.35 ms | 4.76 ms | 1.2 MiB | 445 |
| 40 | 4.08 ms | 4.30 ms | 6.63 ms | 2.5 MiB | 245 |
| 80 | 7.78 ms | 7.95 ms | 10.3 ms | 5.0 MiB | 129 |
| 160 | 15.2 ms | 23.3 ms | 17.7 ms | 10.0 MiB | 66 |
| 320 | 30.4 ms | 31.0 ms | 33.1 ms | 20.0 MiB | 33 |
| 640 | 60.0 ms | 60.7 ms | 63.4 ms | 40.1 MiB | 17 |
| 1280 | 121 ms | 125 ms | 124 ms | 16.1 MiB | 8 |
| 2560 | 241 ms | 244 ms | 245 ms | 32.3 MiB | 4 |
| 5120 | 472 ms | 477 ms | 476 ms | 708.6 KiB | 2 |
| 10240 | 954 ms | 963 ms | 958 ms | 1.4 MiB | 1 |

##### Varying `rules`

How many rules the policy group has.

**Expected: O(n).** Each classification scans the group's rules once.

**Measured: O(n)** (exponent 1.00, 10 sizes): ✅ matches.

| rules | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.31 ms | 1.39 ms | 3.80 ms | 645.7 KiB | 762 |
| 40 | 2.23 ms | 2.32 ms | 4.74 ms | 1.3 MiB | 448 |
| 80 | 4.05 ms | 4.23 ms | 6.59 ms | 2.5 MiB | 247 |
| 160 | 7.79 ms | 8.10 ms | 10.4 ms | 5.2 MiB | 128 |
| 320 | 15.4 ms | 15.8 ms | 18.0 ms | 10.6 MiB | 65 |
| 640 | 30.8 ms | 31.4 ms | 33.5 ms | 21.4 MiB | 32 |
| 1280 | 61.2 ms | 61.6 ms | 64.2 ms | 43.6 MiB | 16 |
| 2560 | 123 ms | 123 ms | 126 ms | 25.7 MiB | 8 |
| 5120 | 248 ms | 251 ms | 253 ms | 53.9 MiB | 4 |
| 10240 | 497 ms | 505 ms | 502 ms | 46.2 MiB | 2 |

### `validateExceptionPolicyConfig`

**Why we benchmark it.** A check validates its policy config before it judges a single record, once per run.

**What poor performance would mean.** Slower starts for every check in proportion to how large its policy is.

**Expected growth: O(n).** Each rule is validated once, and each required field is looked up in the list of valid ones.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| rules | swept | The tier axis: rules in the config. |
| valid-requirements | swept | How many requirement names are valid. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation, which reads and writes a registry.

**Measured: O(n log n)** (exponent 1.28, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 5.16 µs | 10.2 µs | 5.37 µs | 9.3 KiB | 193,872 |
| 40 | 6.88 µs | 8.30 µs | 7.69 µs | 8.4 KiB | 145,288 |
| 80 | 12.1 µs | 12.7 µs | 49.3 µs | 16.2 KiB | 82,963 |
| 160 | 22.1 µs | 22.9 µs | 84.4 µs | 31.8 KiB | 45,334 |
| 320 | 40.9 µs | 44.1 µs | 140 µs | 63.1 KiB | 24,434 |
| 640 | 79.1 µs | 80.4 µs | 260 µs | 127.8 KiB | 12,641 |
| 1280 | 461 µs | 474 µs | 1.51 ms | 340.8 KiB | 2,171 |
| 2560 | 816 µs | 834 µs | 1.85 ms | 694.2 KiB | 1,226 |
| 5120 | 1.76 ms | 1.80 ms | 3.93 ms | 1.3 MiB | 567 |
| 10240 | 3.46 ms | 3.54 ms | 5.82 ms | 2.7 MiB | 289 |

##### Varying `valid-requirements`

How many requirement names are valid.

**Expected: O(n).** Each requirement is looked up by scanning the list of valid names.

**Measured: O(n)** (exponent 0.83, 10 sizes): ✅ matches.

| valid-requirements | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 3.87 µs | 4.08 µs | 3.92 µs | 4.5 KiB | 258,073 |
| 40 | 4.15 µs | 4.33 µs | 4.19 µs | 4.5 KiB | 241,207 |
| 80 | 4.75 µs | 4.95 µs | 4.83 µs | 4.5 KiB | 210,468 |
| 160 | 5.98 µs | 6.22 µs | 6.10 µs | 4.5 KiB | 167,252 |
| 320 | 8.60 µs | 8.93 µs | 15.8 µs | 4.5 KiB | 116,241 |
| 640 | 13.3 µs | 13.8 µs | 50.0 µs | 4.5 KiB | 75,321 |
| 1280 | 21.8 µs | 22.6 µs | 84.3 µs | 4.5 KiB | 45,785 |
| 2560 | 38.1 µs | 39.9 µs | 139 µs | 4.5 KiB | 26,261 |
| 5120 | 70.2 µs | 73.2 µs | 234 µs | 4.5 KiB | 14,247 |
| 10240 | 131 µs | 147 µs | 374 µs | 4.5 KiB | 7,659 |

### `hashRequirementFields`

**Why we benchmark it.** It fingerprints the fields of a record that a policy requires, so a record that changed after review can be told from one that did not.

**What poor performance would mean.** Slower review checks for every record in proportion to how many fields a policy requires.

**Expected growth: O(n).** Each field's value is read once and the whole list is hashed once, so cost is proportional to the number of fields.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| fields | swept | The tier axis: fields hashed. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation, which reads and writes a registry.

**Measured: O(n)** (exponent 0.95, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 12.1 µs | 15.2 µs | 12.4 µs | 3.7 KiB | 82,428 |
| 40 | 17.3 µs | 19.1 µs | 17.6 µs | 6.3 KiB | 57,865 |
| 80 | 27.8 µs | 30.2 µs | 28.4 µs | 11.7 KiB | 35,924 |
| 160 | 47.5 µs | 50.4 µs | 50.8 µs | 22.4 KiB | 21,034 |
| 320 | 83.3 µs | 89.8 µs | 327 µs | 45.0 KiB | 12,006 |
| 640 | 151 µs | 170 µs | 548 µs | 92.1 KiB | 6,607 |
| 1280 | 292 µs | 326 µs | 964 µs | 191.5 KiB | 3,430 |
| 2560 | 537 µs | 598 µs | 1.57 ms | 360.0 KiB | 1,862 |
| 5120 | 1.18 ms | 1.28 ms | 3.22 ms | 685.3 KiB | 848 |
| 10240 | 2.03 ms | 2.18 ms | 4.20 ms | 1.3 MiB | 491 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 640 entrys** (whole operation: 2.61 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 1.71 ms | 1.71 ms | 66% |
| `load-exception-registry` | 1 | 555 µs | 555 µs | 21% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 347 µs | 13% |

**At 10240 entrys** (whole operation: 39.7 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 28.1 ms | 28.1 ms | 71% |
| `load-exception-registry` | 1 | 6.11 ms | 6.11 ms | 15% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 5.45 ms | 14% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-23T15:28:50.338Z` → `2026-12-23T15:29:49.848Z` (60 s), ci: CI (run 51364442531)
- Machine: INTEL(R) XEON(R) PLATINUM 8573C, 4 logical core(s) (2 physical), 15982 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `32b06e305f46d264f2ad2210d42af7108f2a0830` on `dependabot/npm_and_yarn/postcss-selector-parser-7.2.1`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 entrys: One entry of the main input a helper reads, writes or judges: an exception record, a finding, a rule of a policy config, a requirement field or a classification. Each function says which. 640 is a very large registry.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

