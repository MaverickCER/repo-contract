# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **640 entrys** per operation, routing the work through `repo-contract` adds **2.19 ms** per operation compared with a bare-minimum baseline (**255% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 0.99). At list prices that is on the order of **~$0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (640 entrys) | Largest (10240 entrys) |
| --- | --- | --- |
| Added latency per operation | 2.19 ms | 37.7 ms |
| Added latency, relative to baseline | 255% | 395% |
| Added CPU time per operation | 1.79 ms | 38.4 ms |
| Added memory per operation (heap delta) | 1.5 MiB | 23.8 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 457 ops/s | 27 ops/s |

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
| 20 | 43.2 µs | 407 µs | 365 µs | 844% | 1.19 ms | $0.00076 – $0.013 |
| 40 | 72.0 µs | 554 µs | 485 µs | 674% | 1.59 ms | $0.001 – $0.018 |
| 80 | 124 µs | 595 µs | 470 µs | 378% | 1.93 ms | $0.00098 – $0.022 |
| 160 | 240 µs | 1.12 ms | 870 µs | 362% | 1.99 ms | $0.0018 – $0.022 |
| 320 | 474 µs | 1.75 ms | 1.32 ms | 278% | 2.07 ms | $0.0028 – $0.023 |
| 640 | 857 µs | 3.04 ms | 2.19 ms | 255% | 1.79 ms | $0.0046 – $0.020 |
| 1280 | 1.44 ms | 5.66 ms | 4.37 ms | 304% | 4.05 ms | $0.0091 – $0.046 |
| 2560 | 2.56 ms | 10.5 ms | 7.93 ms | 309% | 7.77 ms | $0.017 – $0.087 |
| 5120 | 4.82 ms | 22.3 ms | 17.5 ms | 363% | 17.4 ms | $0.036 – $0.196 |
| 10240 | 9.54 ms | 47.4 ms | 37.7 ms | 395% | 38.4 ms | $0.079 – $0.431 |

**How the total grows:** O(n) (linear), exponent 0.99 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 640 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `reconcileExceptions` | entry | O(n) | O(n) | ✅ matches | 370 µs | 4.17 ms |
| `reconcileExceptions` | existing-records | O(n) | O(n log n) | 🟡 close (neighbouring class) | 59.2 µs | 1.39 ms |
| `loadExceptionRegistry` | entry | O(n) | O(n) | ✅ matches | 717 µs | 7.64 ms |
| `writeExceptionRegistry` | entry | O(n log n) | O(n) | 🟡 close (neighbouring class) | 1.97 ms | 33.1 ms |
| `resolveExceptionPolicy` (glob-match) | entry | O(n) | O(n) | ✅ matches | 39.1 ms | 586 ms |
| `resolveExceptionPolicy` (every-category) | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 157 µs | 4.50 ms |
| `evaluateExceptionRecord` | entry | O(n) | O(n) | ✅ matches | 69.9 ms | 1.11 s |
| `evaluateExceptionRecord` | rules | O(n) | O(n) | ✅ matches | 35.7 ms | 577 ms |
| `validateExceptionPolicyConfig` | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 86.3 µs | 3.51 ms |
| `validateExceptionPolicyConfig` | valid-requirements | O(n) | O(n) | ✅ matches | 13.2 µs | 144 µs |
| `hashRequirementFields` | entry | O(n) | O(n) | ✅ matches | 164 µs | 2.45 ms |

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

**Measured: O(n)** (exponent 0.90, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 113 µs | 163 µs | 401 µs | 115.6 KiB | 8,859 |
| 40 | 79.9 µs | 113 µs | 298 µs | 99.2 KiB | 12,516 |
| 80 | 79.7 µs | 90.6 µs | 252 µs | 120.8 KiB | 12,553 |
| 160 | 105 µs | 107 µs | 317 µs | 159.3 KiB | 9,547 |
| 320 | 150 µs | 167 µs | 461 µs | 237.4 KiB | 6,655 |
| 640 | 370 µs | 561 µs | 1.08 ms | 656.2 KiB | 2,706 |
| 1280 | 530 µs | 559 µs | 1.30 ms | 1.0 MiB | 1,887 |
| 2560 | 1.05 ms | 1.08 ms | 2.55 ms | 2.1 MiB | 950 |
| 5120 | 2.11 ms | 2.19 ms | 3.59 ms | 4.3 MiB | 475 |
| 10240 | 4.17 ms | 4.44 ms | 4.93 ms | 8.6 MiB | 240 |

##### Varying `existing-records`

How many records the registry already holds.

**Expected: O(n).** Each existing record is indexed once and checked for staleness once.

**Measured: O(n log n)** (exponent 1.15, 10 sizes): 🟡 close (neighbouring class).

| existing-records | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 11.6 µs | 12.2 µs | 45.5 µs | 17.0 KiB | 86,521 |
| 40 | 12.1 µs | 12.9 µs | 47.1 µs | 16.3 KiB | 82,401 |
| 80 | 14.6 µs | 15.5 µs | 53.4 µs | 20.5 KiB | 68,533 |
| 160 | 22.6 µs | 23.9 µs | 84.3 µs | 28.6 KiB | 44,190 |
| 320 | 34.0 µs | 35.7 µs | 115 µs | 48.2 KiB | 29,420 |
| 640 | 59.2 µs | 62.5 µs | 187 µs | 86.8 KiB | 16,905 |
| 1280 | 115 µs | 127 µs | 341 µs | 166.1 KiB | 8,706 |
| 2560 | 256 µs | 268 µs | 814 µs | 335.9 KiB | 3,902 |
| 5120 | 610 µs | 638 µs | 1.52 ms | 634.3 KiB | 1,639 |
| 10240 | 1.39 ms | 1.48 ms | 3.58 ms | 1.3 MiB | 719 |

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

**Measured: O(n)** (exponent 0.87, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 205 µs | 239 µs | 582 µs | 12.0 KiB | 4,876 |
| 40 | 143 µs | 161 µs | 306 µs | 17.5 KiB | 7,012 |
| 80 | 269 µs | 339 µs | 881 µs | 30.0 KiB | 3,714 |
| 160 | 283 µs | 379 µs | 965 µs | 53.8 KiB | 3,533 |
| 320 | 410 µs | 450 µs | 813 µs | 101.0 KiB | 2,436 |
| 640 | 717 µs | 764 µs | 1.31 ms | 196.3 KiB | 1,395 |
| 1280 | 1.25 ms | 1.45 ms | 2.64 ms | 387.2 KiB | 803 |
| 2560 | 2.27 ms | 2.81 ms | 3.85 ms | 767.2 KiB | 441 |
| 5120 | 4.71 ms | 5.04 ms | 6.59 ms | 1.5 MiB | 212 |
| 10240 | 7.64 ms | 8.96 ms | 9.94 ms | 3.0 MiB | 131 |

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
| 20 | 88.3 µs | 103 µs | 304 µs | 44.3 KiB | 11,322 |
| 40 | 153 µs | 167 µs | 448 µs | 83.3 KiB | 6,517 |
| 80 | 283 µs | 310 µs | 786 µs | 162.0 KiB | 3,529 |
| 160 | 528 µs | 574 µs | 1.30 ms | 319.5 KiB | 1,894 |
| 320 | 1.05 ms | 1.18 ms | 2.59 ms | 634.7 KiB | 951 |
| 640 | 1.97 ms | 2.06 ms | 3.52 ms | 1.2 MiB | 508 |
| 1280 | 3.67 ms | 3.80 ms | 5.32 ms | 2.5 MiB | 272 |
| 2560 | 7.22 ms | 7.51 ms | 9.08 ms | 4.9 MiB | 139 |
| 5120 | 14.7 ms | 15.1 ms | 16.8 ms | 9.8 MiB | 68 |
| 10240 | 33.1 ms | 33.4 ms | 36.0 ms | 19.7 MiB | 30 |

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

**Measured: O(n)** (exponent 0.98, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.94 ms | 2.66 ms | 4.19 ms | 653.2 KiB | 515 |
| 40 | 2.53 ms | 3.92 ms | 4.08 ms | 1.3 MiB | 396 |
| 80 | 4.74 ms | 6.39 ms | 6.30 ms | 2.6 MiB | 211 |
| 160 | 9.27 ms | 12.4 ms | 10.9 ms | 5.3 MiB | 108 |
| 320 | 18.1 ms | 21.7 ms | 20.0 ms | 10.6 MiB | 55 |
| 640 | 39.1 ms | 39.9 ms | 44.3 ms | 21.5 MiB | 26 |
| 1280 | 72.0 ms | 73.1 ms | 74.3 ms | 43.7 MiB | 14 |
| 2560 | 144 ms | 145 ms | 147 ms | 25.9 MiB | 7 |
| 5120 | 295 ms | 296 ms | 305 ms | 54.2 MiB | 3 |
| 10240 | 586 ms | 594 ms | 599 ms | 47.0 MiB | 2 |

#### Variant `every-category`

The category is `*`: every rule is combined with the stricter-of rule.

**Measured: O(n log n)** (exponent 1.17, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 7.86 µs | 9.70 µs | 8.08 µs | 7.4 KiB | 127,219 |
| 40 | 11.7 µs | 14.2 µs | 41.6 µs | 14.0 KiB | 85,602 |
| 80 | 21.6 µs | 24.8 µs | 70.0 µs | 27.3 KiB | 46,211 |
| 160 | 41.5 µs | 46.6 µs | 128 µs | 53.9 KiB | 24,120 |
| 320 | 82.0 µs | 92.3 µs | 255 µs | 107.0 KiB | 12,191 |
| 640 | 157 µs | 184 µs | 472 µs | 213.3 KiB | 6,364 |
| 1280 | 533 µs | 574 µs | 1.32 ms | 516.0 KiB | 1,877 |
| 2560 | 1.09 ms | 1.17 ms | 2.68 ms | 1.0 MiB | 918 |
| 5120 | 2.13 ms | 2.36 ms | 3.80 ms | 2.1 MiB | 470 |
| 10240 | 4.50 ms | 4.66 ms | 6.73 ms | 4.2 MiB | 222 |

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
| 20 | 2.58 ms | 2.64 ms | 4.55 ms | 1.2 MiB | 387 |
| 40 | 4.74 ms | 6.17 ms | 6.70 ms | 2.5 MiB | 211 |
| 80 | 9.10 ms | 9.29 ms | 11.1 ms | 5.0 MiB | 110 |
| 160 | 17.8 ms | 24.3 ms | 19.9 ms | 10.0 MiB | 56 |
| 320 | 35.1 ms | 35.7 ms | 37.4 ms | 20.0 MiB | 28 |
| 640 | 69.9 ms | 70.3 ms | 72.3 ms | 40.1 MiB | 14 |
| 1280 | 143 ms | 147 ms | 147 ms | 16.1 MiB | 7 |
| 2560 | 277 ms | 278 ms | 279 ms | 32.3 MiB | 4 |
| 5120 | 554 ms | 554 ms | 557 ms | 707.4 KiB | 2 |
| 10240 | 1.11 s | 1.11 s | 1.11 s | 1.4 MiB | 1 |

##### Varying `rules`

How many rules the policy group has.

**Expected: O(n).** Each classification scans the group's rules once.

**Measured: O(n)** (exponent 1.00, 10 sizes): ✅ matches.

| rules | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.48 ms | 1.54 ms | 3.44 ms | 645.7 KiB | 674 |
| 40 | 2.57 ms | 2.60 ms | 4.54 ms | 1.3 MiB | 388 |
| 80 | 4.73 ms | 4.88 ms | 6.72 ms | 2.5 MiB | 211 |
| 160 | 9.15 ms | 9.21 ms | 11.2 ms | 5.2 MiB | 109 |
| 320 | 17.9 ms | 18.1 ms | 20.0 ms | 10.6 MiB | 56 |
| 640 | 35.7 ms | 36.3 ms | 38.1 ms | 21.4 MiB | 28 |
| 1280 | 71.3 ms | 71.4 ms | 73.6 ms | 43.6 MiB | 14 |
| 2560 | 144 ms | 144 ms | 146 ms | 25.7 MiB | 7 |
| 5120 | 288 ms | 290 ms | 292 ms | 53.9 MiB | 3 |
| 10240 | 577 ms | 579 ms | 582 ms | 46.2 MiB | 2 |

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

**Measured: O(n log n)** (exponent 1.26, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 5.66 µs | 14.1 µs | 5.82 µs | 9.3 KiB | 176,717 |
| 40 | 7.61 µs | 9.47 µs | 29.9 µs | 8.4 KiB | 131,440 |
| 80 | 12.4 µs | 13.0 µs | 43.0 µs | 16.2 KiB | 80,575 |
| 160 | 23.2 µs | 23.8 µs | 75.3 µs | 31.8 KiB | 43,106 |
| 320 | 44.1 µs | 50.1 µs | 136 µs | 63.1 KiB | 22,684 |
| 640 | 86.3 µs | 87.9 µs | 260 µs | 127.7 KiB | 11,588 |
| 1280 | 440 µs | 450 µs | 1.24 ms | 340.8 KiB | 2,271 |
| 2560 | 790 µs | 816 µs | 1.60 ms | 694.2 KiB | 1,265 |
| 5120 | 1.71 ms | 1.84 ms | 3.42 ms | 1.3 MiB | 584 |
| 10240 | 3.51 ms | 3.60 ms | 5.37 ms | 2.7 MiB | 285 |

##### Varying `valid-requirements`

How many requirement names are valid.

**Expected: O(n).** Each requirement is looked up by scanning the list of valid names.

**Measured: O(n)** (exponent 0.87, 10 sizes): ✅ matches.

| valid-requirements | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 4.35 µs | 4.54 µs | 9.30 µs | 4.5 KiB | 229,732 |
| 40 | 4.68 µs | 4.92 µs | 14.8 µs | 4.5 KiB | 213,507 |
| 80 | 5.41 µs | 5.63 µs | 22.2 µs | 4.5 KiB | 184,925 |
| 160 | 6.48 µs | 6.75 µs | 25.2 µs | 4.5 KiB | 154,263 |
| 320 | 9.07 µs | 9.49 µs | 35.3 µs | 4.5 KiB | 110,287 |
| 640 | 13.2 µs | 13.5 µs | 45.1 µs | 4.5 KiB | 75,503 |
| 1280 | 21.9 µs | 22.7 µs | 72.5 µs | 4.5 KiB | 45,635 |
| 2560 | 38.7 µs | 40.6 µs | 121 µs | 4.5 KiB | 25,868 |
| 5120 | 76.5 µs | 78.5 µs | 240 µs | 4.5 KiB | 13,071 |
| 10240 | 144 µs | 157 µs | 420 µs | 4.5 KiB | 6,946 |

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

**Measured: O(n)** (exponent 1.00, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 12.0 µs | 14.1 µs | 12.3 µs | 3.6 KiB | 83,407 |
| 40 | 19.0 µs | 21.2 µs | 19.3 µs | 6.4 KiB | 52,519 |
| 80 | 31.3 µs | 34.1 µs | 109 µs | 11.7 KiB | 31,899 |
| 160 | 52.0 µs | 61.1 µs | 193 µs | 22.4 KiB | 19,235 |
| 320 | 85.4 µs | 95.5 µs | 262 µs | 44.8 KiB | 11,706 |
| 640 | 164 µs | 180 µs | 482 µs | 92.1 KiB | 6,098 |
| 1280 | 307 µs | 326 µs | 837 µs | 191.5 KiB | 3,260 |
| 2560 | 702 µs | 787 µs | 1.52 ms | 360.0 KiB | 1,424 |
| 5120 | 1.45 ms | 1.72 ms | 3.17 ms | 685.2 KiB | 692 |
| 10240 | 2.45 ms | 3.22 ms | 4.25 ms | 1.3 MiB | 408 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 640 entrys** (whole operation: 3.04 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 1.97 ms | 1.97 ms | 65% |
| `load-exception-registry` | 1 | 717 µs | 717 µs | 24% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 348 µs | 11% |

**At 10240 entrys** (whole operation: 47.4 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 33.1 ms | 33.1 ms | 70% |
| `load-exception-registry` | 1 | 7.64 ms | 7.64 ms | 16% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 6.61 ms | 14% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-07T09:50:51.948Z` → `2026-12-07T09:51:53.858Z` (62 s), ci: CI (run 47790011052)
- Machine: AMD EPYC 7763 64-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.22.3, GitHub Actions
- Git: `71ea3e252705024496f118795a13668b87f9d995` on `dependabot/npm_and_yarn/dev-dependencies-882a5474e5`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 entrys: One entry of the main input a helper reads, writes or judges: an exception record, a finding, a rule of a policy config, a requirement field or a classification. Each function says which. 640 is a very large registry.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

