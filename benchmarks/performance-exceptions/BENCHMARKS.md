# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **640 entrys** per operation, routing the work through `repo-contract` adds **1.52 ms** per operation compared with a bare-minimum baseline (**266% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 1.01). At list prices that is on the order of **~$0.001 – $0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (640 entrys) | Largest (10240 entrys) |
| --- | --- | --- |
| Added latency per operation | 1.52 ms | 26.5 ms |
| Added latency, relative to baseline | 266% | 360% |
| Added CPU time per operation | 1.38 ms | 26.8 ms |
| Added memory per operation (heap delta) | 1.5 MiB | 23.8 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.001 – $0.01 | ~$0.1 |
| Single-core throughput ceiling of the overhead alone | 660 ops/s | 38 ops/s |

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
| 20 | 32.5 µs | 293 µs | 255 µs | 783% | 752 µs | $0.00053 – $0.0085 |
| 40 | 51.8 µs | 315 µs | 263 µs | 507% | 745 µs | $0.00055 – $0.0084 |
| 80 | 90.6 µs | 468 µs | 373 µs | 411% | 1.54 ms | $0.00078 – $0.017 |
| 160 | 173 µs | 649 µs | 482 µs | 278% | 1.66 ms | $0.001 – $0.019 |
| 320 | 337 µs | 1.20 ms | 864 µs | 257% | 1.46 ms | $0.0018 – $0.016 |
| 640 | 569 µs | 2.11 ms | 1.52 ms | 266% | 1.38 ms | $0.0032 – $0.016 |
| 1280 | 960 µs | 3.87 ms | 2.90 ms | 303% | 2.64 ms | $0.006 – $0.030 |
| 2560 | 1.83 ms | 7.62 ms | 5.81 ms | 317% | 5.59 ms | $0.012 – $0.063 |
| 5120 | 3.74 ms | 17.0 ms | 13.2 ms | 354% | 13.3 ms | $0.028 – $0.149 |
| 10240 | 7.36 ms | 33.8 ms | 26.5 ms | 360% | 26.8 ms | $0.055 – $0.302 |

**How the total grows:** O(n) (linear), exponent 1.01 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 640 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `reconcileExceptions` | entry | O(n) | O(n) | ✅ matches | 285 µs | 3.43 ms |
| `reconcileExceptions` | existing-records | O(n) | O(n log n) | 🟡 close (neighbouring class) | 44.8 µs | 1.13 ms |
| `loadExceptionRegistry` | entry | O(n) | O(n) | ✅ matches | 560 µs | 5.80 ms |
| `writeExceptionRegistry` | entry | O(n log n) | O(n) | 🟡 close (neighbouring class) | 1.41 ms | 24.9 ms |
| `resolveExceptionPolicy` (glob-match) | entry | O(n) | O(n) | ✅ matches | 30.8 ms | 469 ms |
| `resolveExceptionPolicy` (every-category) | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 106 µs | 3.53 ms |
| `evaluateExceptionRecord` | entry | O(n) | O(n) | ✅ matches | 55.6 ms | 878 ms |
| `evaluateExceptionRecord` | rules | O(n) | O(n) | ✅ matches | 28.3 ms | 463 ms |
| `validateExceptionPolicyConfig` | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 60.4 µs | 2.90 ms |
| `validateExceptionPolicyConfig` | valid-requirements | O(n) | O(n) | ✅ matches | 9.98 µs | 113 µs |
| `hashRequirementFields` | entry | O(n) | O(n) | ✅ matches | 121 µs | 1.93 ms |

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

**Measured: O(n)** (exponent 0.93, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 79.3 µs | 99.6 µs | 263 µs | 117.8 KiB | 12,613 |
| 40 | 49.2 µs | 51.2 µs | 145 µs | 97.7 KiB | 20,339 |
| 80 | 59.3 µs | 69.5 µs | 176 µs | 122.1 KiB | 16,862 |
| 160 | 74.8 µs | 78.6 µs | 213 µs | 158.7 KiB | 13,377 |
| 320 | 108 µs | 112 µs | 289 µs | 237.8 KiB | 9,218 |
| 640 | 285 µs | 327 µs | 886 µs | 656.2 KiB | 3,511 |
| 1280 | 390 µs | 399 µs | 815 µs | 1.0 MiB | 2,563 |
| 2560 | 746 µs | 802 µs | 1.38 ms | 2.1 MiB | 1,340 |
| 5120 | 1.67 ms | 1.73 ms | 2.77 ms | 4.3 MiB | 600 |
| 10240 | 3.43 ms | 3.55 ms | 4.50 ms | 8.6 MiB | 291 |

##### Varying `existing-records`

How many records the registry already holds.

**Expected: O(n).** Each existing record is indexed once and checked for staleness once.

**Measured: O(n log n)** (exponent 1.18, 10 sizes): 🟡 close (neighbouring class).

| existing-records | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 8.37 µs | 8.72 µs | 32.6 µs | 17.0 KiB | 119,465 |
| 40 | 8.67 µs | 9.17 µs | 33.5 µs | 16.3 KiB | 115,321 |
| 80 | 10.6 µs | 11.6 µs | 37.4 µs | 20.5 KiB | 94,591 |
| 160 | 14.7 µs | 15.3 µs | 48.9 µs | 28.6 KiB | 67,847 |
| 320 | 23.9 µs | 25.6 µs | 74.0 µs | 48.1 KiB | 41,885 |
| 640 | 44.8 µs | 49.8 µs | 134 µs | 86.7 KiB | 22,330 |
| 1280 | 87.3 µs | 91.3 µs | 253 µs | 171.2 KiB | 11,455 |
| 2560 | 180 µs | 184 µs | 457 µs | 343.9 KiB | 5,566 |
| 5120 | 504 µs | 520 µs | 1.28 ms | 634.3 KiB | 1,984 |
| 10240 | 1.13 ms | 1.16 ms | 2.93 ms | 1.3 MiB | 884 |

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

**Measured: O(n)** (exponent 0.86, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 166 µs | 188 µs | 470 µs | 12.0 KiB | 6,042 |
| 40 | 89.4 µs | 107 µs | 189 µs | 17.5 KiB | 11,181 |
| 80 | 217 µs | 268 µs | 705 µs | 30.0 KiB | 4,606 |
| 160 | 191 µs | 201 µs | 375 µs | 53.2 KiB | 5,229 |
| 320 | 337 µs | 419 µs | 898 µs | 101.3 KiB | 2,966 |
| 640 | 560 µs | 588 µs | 1.05 ms | 196.3 KiB | 1,787 |
| 1280 | 1.07 ms | 1.14 ms | 2.13 ms | 387.2 KiB | 934 |
| 2560 | 1.89 ms | 2.18 ms | 3.13 ms | 767.2 KiB | 528 |
| 5120 | 3.81 ms | 4.04 ms | 5.23 ms | 1.5 MiB | 263 |
| 10240 | 5.80 ms | 6.14 ms | 7.69 ms | 3.0 MiB | 172 |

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

**Measured: O(n)** (exponent 1.03, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 60.1 µs | 74.8 µs | 213 µs | 44.1 KiB | 16,648 |
| 40 | 98.0 µs | 122 µs | 275 µs | 83.0 KiB | 10,199 |
| 80 | 189 µs | 216 µs | 489 µs | 161.6 KiB | 5,295 |
| 160 | 347 µs | 401 µs | 752 µs | 318.6 KiB | 2,882 |
| 320 | 659 µs | 705 µs | 1.29 ms | 632.1 KiB | 1,518 |
| 640 | 1.41 ms | 1.49 ms | 2.74 ms | 1.2 MiB | 707 |
| 1280 | 2.61 ms | 2.75 ms | 3.92 ms | 2.5 MiB | 383 |
| 2560 | 5.06 ms | 5.23 ms | 6.60 ms | 4.9 MiB | 198 |
| 5120 | 10.7 ms | 10.8 ms | 12.7 ms | 9.8 MiB | 94 |
| 10240 | 24.9 ms | 29.5 ms | 27.5 ms | 19.7 MiB | 40 |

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
| 20 | 1.49 ms | 1.88 ms | 3.33 ms | 652.5 KiB | 673 |
| 40 | 1.99 ms | 3.00 ms | 3.30 ms | 1.3 MiB | 503 |
| 80 | 3.80 ms | 4.69 ms | 5.18 ms | 2.6 MiB | 263 |
| 160 | 7.42 ms | 9.67 ms | 9.07 ms | 5.3 MiB | 135 |
| 320 | 14.4 ms | 17.1 ms | 16.1 ms | 10.6 MiB | 69 |
| 640 | 30.8 ms | 32.7 ms | 34.2 ms | 21.4 MiB | 32 |
| 1280 | 56.6 ms | 60.3 ms | 58.9 ms | 43.7 MiB | 18 |
| 2560 | 116 ms | 119 ms | 119 ms | 25.9 MiB | 9 |
| 5120 | 233 ms | 234 ms | 237 ms | 54.2 MiB | 4 |
| 10240 | 469 ms | 496 ms | 480 ms | 47.0 MiB | 2 |

#### Variant `every-category`

The category is `*`: every rule is combined with the stricter-of rule.

**Measured: O(n log n)** (exponent 1.21, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 5.63 µs | 7.40 µs | 5.95 µs | 7.4 KiB | 177,588 |
| 40 | 8.73 µs | 9.57 µs | 33.2 µs | 14.0 KiB | 114,552 |
| 80 | 15.1 µs | 17.9 µs | 49.3 µs | 27.3 KiB | 66,266 |
| 160 | 28.2 µs | 34.1 µs | 83.5 µs | 53.9 KiB | 35,510 |
| 320 | 54.3 µs | 61.9 µs | 157 µs | 107.0 KiB | 18,403 |
| 640 | 106 µs | 127 µs | 299 µs | 213.3 KiB | 9,443 |
| 1280 | 414 µs | 456 µs | 1.08 ms | 516.0 KiB | 2,415 |
| 2560 | 763 µs | 801 µs | 1.47 ms | 1.0 MiB | 1,310 |
| 5120 | 1.67 ms | 1.89 ms | 3.07 ms | 2.1 MiB | 600 |
| 10240 | 3.53 ms | 3.65 ms | 5.43 ms | 4.2 MiB | 283 |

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
| 20 | 2.03 ms | 2.08 ms | 3.71 ms | 1.2 MiB | 492 |
| 40 | 3.79 ms | 3.89 ms | 5.50 ms | 2.5 MiB | 264 |
| 80 | 7.23 ms | 7.43 ms | 8.94 ms | 5.0 MiB | 138 |
| 160 | 14.2 ms | 14.3 ms | 16.4 ms | 10.0 MiB | 71 |
| 320 | 28.0 ms | 31.6 ms | 30.4 ms | 20.0 MiB | 36 |
| 640 | 55.6 ms | 61.2 ms | 58.4 ms | 40.1 MiB | 18 |
| 1280 | 111 ms | 114 ms | 113 ms | 16.1 MiB | 9 |
| 2560 | 220 ms | 224 ms | 222 ms | 32.3 MiB | 5 |
| 5120 | 438 ms | 444 ms | 441 ms | 707.4 KiB | 2 |
| 10240 | 878 ms | 905 ms | 880 ms | 1.4 MiB | 1 |

##### Varying `rules`

How many rules the policy group has.

**Expected: O(n).** Each classification scans the group's rules once.

**Measured: O(n)** (exponent 1.01, 10 sizes): ✅ matches.

| rules | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.17 ms | 1.20 ms | 2.95 ms | 645.6 KiB | 852 |
| 40 | 2.01 ms | 2.07 ms | 3.89 ms | 1.3 MiB | 498 |
| 80 | 3.79 ms | 4.00 ms | 5.73 ms | 2.5 MiB | 264 |
| 160 | 7.27 ms | 7.34 ms | 9.37 ms | 5.2 MiB | 138 |
| 320 | 14.3 ms | 14.4 ms | 16.5 ms | 10.6 MiB | 70 |
| 640 | 28.3 ms | 32.2 ms | 30.6 ms | 21.4 MiB | 35 |
| 1280 | 56.5 ms | 56.7 ms | 58.9 ms | 43.6 MiB | 18 |
| 2560 | 115 ms | 115 ms | 117 ms | 25.7 MiB | 9 |
| 5120 | 232 ms | 235 ms | 235 ms | 53.9 MiB | 4 |
| 10240 | 463 ms | 466 ms | 467 ms | 46.2 MiB | 2 |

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

**Measured: O(n log n)** (exponent 1.33, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 4.33 µs | 8.94 µs | 4.46 µs | 9.3 KiB | 230,867 |
| 40 | 5.53 µs | 6.71 µs | 22.8 µs | 8.4 KiB | 180,698 |
| 80 | 9.03 µs | 9.52 µs | 32.3 µs | 16.2 KiB | 110,777 |
| 160 | 16.6 µs | 20.3 µs | 54.7 µs | 31.8 KiB | 60,081 |
| 320 | 31.3 µs | 32.2 µs | 94.2 µs | 63.1 KiB | 31,965 |
| 640 | 60.4 µs | 61.9 µs | 174 µs | 127.6 KiB | 16,543 |
| 1280 | 314 µs | 319 µs | 772 µs | 352.8 KiB | 3,186 |
| 2560 | 635 µs | 725 µs | 1.33 ms | 694.2 KiB | 1,575 |
| 5120 | 1.41 ms | 1.44 ms | 2.89 ms | 1.3 MiB | 711 |
| 10240 | 2.90 ms | 2.96 ms | 4.55 ms | 2.7 MiB | 344 |

##### Varying `valid-requirements`

How many requirement names are valid.

**Expected: O(n).** Each requirement is looked up by scanning the list of valid names.

**Measured: O(n)** (exponent 0.88, 10 sizes): ✅ matches.

| valid-requirements | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 3.30 µs | 3.37 µs | 7.24 µs | 4.5 KiB | 303,056 |
| 40 | 3.40 µs | 3.57 µs | 10.9 µs | 4.5 KiB | 293,806 |
| 80 | 4.02 µs | 4.23 µs | 4.08 µs | 4.5 KiB | 248,896 |
| 160 | 4.71 µs | 4.95 µs | 18.9 µs | 4.5 KiB | 212,280 |
| 320 | 6.82 µs | 7.27 µs | 27.4 µs | 4.5 KiB | 146,704 |
| 640 | 9.98 µs | 10.4 µs | 34.8 µs | 4.5 KiB | 100,245 |
| 1280 | 16.5 µs | 18.9 µs | 50.6 µs | 4.5 KiB | 60,609 |
| 2560 | 30.0 µs | 31.0 µs | 90.3 µs | 4.5 KiB | 33,342 |
| 5120 | 57.3 µs | 61.3 µs | 169 µs | 4.5 KiB | 17,452 |
| 10240 | 113 µs | 119 µs | 322 µs | 4.5 KiB | 8,833 |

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

**Measured: O(n)** (exponent 1.02, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 10.2 µs | 12.1 µs | 10.6 µs | 3.6 KiB | 97,705 |
| 40 | 13.9 µs | 15.1 µs | 14.2 µs | 6.3 KiB | 72,007 |
| 80 | 23.7 µs | 25.7 µs | 99.8 µs | 11.6 KiB | 42,159 |
| 160 | 38.3 µs | 41.3 µs | 141 µs | 22.3 KiB | 26,089 |
| 320 | 67.1 µs | 74.4 µs | 216 µs | 44.8 KiB | 14,902 |
| 640 | 121 µs | 148 µs | 345 µs | 91.0 KiB | 8,281 |
| 1280 | 238 µs | 262 µs | 684 µs | 191.5 KiB | 4,204 |
| 2560 | 466 µs | 510 µs | 1.18 ms | 360.8 KiB | 2,146 |
| 5120 | 1.06 ms | 1.16 ms | 2.56 ms | 685.2 KiB | 945 |
| 10240 | 1.93 ms | 2.35 ms | 3.53 ms | 1.3 MiB | 517 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 640 entrys** (whole operation: 2.11 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 1.41 ms | 1.41 ms | 67% |
| `load-exception-registry` | 1 | 560 µs | 560 µs | 27% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 132 µs | 6.3% |

**At 10240 entrys** (whole operation: 33.8 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 24.9 ms | 24.9 ms | 74% |
| `load-exception-registry` | 1 | 5.80 ms | 5.80 ms | 17% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 3.12 ms | 9.2% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-11-30T09:47:56.526Z` → `2026-11-30T09:48:48.682Z` (52 s), ci: CI (run 46390625467)
- Machine: AMD EPYC 9V74 80-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.22.3, GitHub Actions
- Git: `caab813b05c78662019dc3b9755bb88860ec8b20` on `dependabot/npm_and_yarn/dev-dependencies-b5b6f19dfd`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 entrys: One entry of the main input a helper reads, writes or judges: an exception record, a finding, a rule of a policy config, a requirement field or a classification. Each function says which. 640 is a very large registry.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

