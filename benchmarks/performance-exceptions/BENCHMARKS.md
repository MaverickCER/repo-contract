# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **640 entrys** per operation, routing the work through `repo-contract` adds **1.35 ms** per operation compared with a bare-minimum baseline (**244% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 0.97). At list prices that is on the order of **~$0.001 – $0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (640 entrys) | Largest (10240 entrys) |
| --- | --- | --- |
| Added latency per operation | 1.35 ms | 21.1 ms |
| Added latency, relative to baseline | 244% | 354% |
| Added CPU time per operation | 1.11 ms | 21.7 ms |
| Added memory per operation (heap delta) | 1.5 MiB | 23.8 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.001 – $0.01 | ~$0.1 |
| Single-core throughput ceiling of the overhead alone | 739 ops/s | 47 ops/s |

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
| 20 | 34.3 µs | 500 µs | 460 µs | 14× baseline | 1.64 ms | $0.00096 – $0.018 |
| 40 | 50.3 µs | 415 µs | 366 µs | 728% | 1.27 ms | $0.00076 – $0.014 |
| 80 | 82.5 µs | 455 µs | 372 µs | 452% | 1.28 ms | $0.00078 – $0.014 |
| 160 | 150 µs | 839 µs | 690 µs | 461% | 2.00 ms | $0.0014 – $0.023 |
| 320 | 295 µs | 1.25 ms | 954 µs | 324% | 2.18 ms | $0.002 – $0.025 |
| 640 | 555 µs | 1.91 ms | 1.35 ms | 244% | 1.11 ms | $0.0028 – $0.012 |
| 1280 | 875 µs | 3.19 ms | 2.32 ms | 265% | 2.34 ms | $0.0048 – $0.026 |
| 2560 | 1.53 ms | 6.16 ms | 4.62 ms | 301% | 4.62 ms | $0.0096 – $0.052 |
| 5120 | 3.01 ms | 13.6 ms | 10.5 ms | 349% | 10.9 ms | $0.022 – $0.123 |
| 10240 | 5.95 ms | 27.2 ms | 21.1 ms | 354% | 21.7 ms | $0.044 – $0.244 |

**How the total grows:** O(n) (linear), exponent 0.97 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 640 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `reconcileExceptions` | entry | O(n) | O(n) | ✅ matches | 299 µs | 2.91 ms |
| `reconcileExceptions` | existing-records | O(n) | O(n log n) | 🟡 close (neighbouring class) | 46.0 µs | 1.10 ms |
| `loadExceptionRegistry` | entry | O(n) | O(n) | ✅ matches | 429 µs | 4.62 ms |
| `writeExceptionRegistry` | entry | O(n log n) | O(n) | 🟡 close (neighbouring class) | 1.28 ms | 19.3 ms |
| `resolveExceptionPolicy` (glob-match) | entry | O(n) | O(n) | ✅ matches | 22.7 ms | 370 ms |
| `resolveExceptionPolicy` (every-category) | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 100 µs | 3.24 ms |
| `evaluateExceptionRecord` | entry | O(n) | O(n) | ✅ matches | 44.4 ms | 702 ms |
| `evaluateExceptionRecord` | rules | O(n) | O(n) | ✅ matches | 22.8 ms | 369 ms |
| `validateExceptionPolicyConfig` | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 61.9 µs | 2.63 ms |
| `validateExceptionPolicyConfig` | valid-requirements | O(n) | O(n) | ✅ matches | 9.17 µs | 107 µs |
| `hashRequirementFields` | entry | O(n) | O(n) | ✅ matches | 119 µs | 1.71 ms |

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

**Measured: O(n)** (exponent 0.84, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 80.5 µs | 102 µs | 315 µs | 117.8 KiB | 12,428 |
| 40 | 48.2 µs | 50.7 µs | 142 µs | 97.3 KiB | 20,741 |
| 80 | 63.9 µs | 67.1 µs | 229 µs | 120.4 KiB | 15,659 |
| 160 | 77.7 µs | 81.1 µs | 241 µs | 158.4 KiB | 12,875 |
| 320 | 118 µs | 121 µs | 393 µs | 237.1 KiB | 8,478 |
| 640 | 299 µs | 478 µs | 1.09 ms | 656.2 KiB | 3,341 |
| 1280 | 414 µs | 425 µs | 1.23 ms | 1.0 MiB | 2,418 |
| 2560 | 708 µs | 736 µs | 1.52 ms | 2.1 MiB | 1,412 |
| 5120 | 1.52 ms | 1.58 ms | 2.93 ms | 4.3 MiB | 658 |
| 10240 | 2.91 ms | 2.93 ms | 4.14 ms | 8.6 MiB | 344 |

##### Varying `existing-records`

How many records the registry already holds.

**Expected: O(n).** Each existing record is indexed once and checked for staleness once.

**Measured: O(n log n)** (exponent 1.16, 10 sizes): 🟡 close (neighbouring class).

| existing-records | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 7.71 µs | 8.34 µs | 7.98 µs | 17.0 KiB | 129,761 |
| 40 | 8.17 µs | 8.49 µs | 8.36 µs | 16.3 KiB | 122,384 |
| 80 | 10.8 µs | 11.1 µs | 33.7 µs | 20.5 KiB | 92,702 |
| 160 | 15.8 µs | 16.4 µs | 64.6 µs | 28.6 KiB | 63,337 |
| 320 | 24.5 µs | 25.9 µs | 91.4 µs | 48.1 KiB | 40,774 |
| 640 | 46.0 µs | 47.8 µs | 154 µs | 86.7 KiB | 21,759 |
| 1280 | 92.6 µs | 95.4 µs | 281 µs | 169.1 KiB | 10,798 |
| 2560 | 191 µs | 197 µs | 539 µs | 343.9 KiB | 5,224 |
| 5120 | 493 µs | 512 µs | 1.46 ms | 634.3 KiB | 2,030 |
| 10240 | 1.10 ms | 1.29 ms | 3.35 ms | 1.3 MiB | 911 |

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
| 20 | 114 µs | 132 µs | 272 µs | 11.7 KiB | 8,790 |
| 40 | 105 µs | 123 µs | 228 µs | 17.6 KiB | 9,540 |
| 80 | 152 µs | 592 µs | 156 µs | 31.1 KiB | 6,568 |
| 160 | 174 µs | 359 µs | 177 µs | 53.9 KiB | 5,758 |
| 320 | 225 µs | 280 µs | 625 µs | 101.0 KiB | 4,447 |
| 640 | 429 µs | 583 µs | 1.23 ms | 196.5 KiB | 2,331 |
| 1280 | 809 µs | 1.10 ms | 2.49 ms | 387.4 KiB | 1,236 |
| 2560 | 1.40 ms | 1.64 ms | 3.22 ms | 767.4 KiB | 713 |
| 5120 | 2.86 ms | 3.01 ms | 4.81 ms | 1.5 MiB | 350 |
| 10240 | 4.62 ms | 5.02 ms | 6.87 ms | 3.0 MiB | 216 |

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

**Measured: O(n)** (exponent 0.97, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 56.1 µs | 65.5 µs | 225 µs | 44.0 KiB | 17,812 |
| 40 | 94.3 µs | 105 µs | 320 µs | 83.0 KiB | 10,602 |
| 80 | 171 µs | 181 µs | 498 µs | 161.5 KiB | 5,864 |
| 160 | 321 µs | 337 µs | 858 µs | 318.6 KiB | 3,118 |
| 320 | 603 µs | 648 µs | 1.42 ms | 632.2 KiB | 1,658 |
| 640 | 1.28 ms | 1.51 ms | 2.93 ms | 1.2 MiB | 781 |
| 1280 | 2.33 ms | 2.64 ms | 4.06 ms | 2.5 MiB | 429 |
| 2560 | 4.44 ms | 5.34 ms | 6.29 ms | 4.9 MiB | 225 |
| 5120 | 8.75 ms | 8.96 ms | 10.9 ms | 9.8 MiB | 114 |
| 10240 | 19.3 ms | 19.8 ms | 21.9 ms | 19.7 MiB | 52 |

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

**Measured: O(n)** (exponent 1.01, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.39 ms | 1.70 ms | 3.67 ms | 652.5 KiB | 719 |
| 40 | 1.70 ms | 2.52 ms | 3.34 ms | 1.3 MiB | 590 |
| 80 | 3.15 ms | 3.91 ms | 4.80 ms | 2.6 MiB | 318 |
| 160 | 6.01 ms | 7.67 ms | 7.69 ms | 5.3 MiB | 166 |
| 320 | 11.7 ms | 12.9 ms | 13.8 ms | 10.6 MiB | 85 |
| 640 | 22.7 ms | 24.0 ms | 24.5 ms | 21.4 MiB | 44 |
| 1280 | 45.8 ms | 46.1 ms | 48.1 ms | 43.7 MiB | 22 |
| 2560 | 92.2 ms | 93.3 ms | 94.7 ms | 25.9 MiB | 11 |
| 5120 | 186 ms | 186 ms | 195 ms | 54.2 MiB | 5 |
| 10240 | 370 ms | 371 ms | 380 ms | 47.0 MiB | 3 |

#### Variant `every-category`

The category is `*`: every rule is combined with the stricter-of rule.

**Measured: O(n log n)** (exponent 1.18, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 4.81 µs | 5.71 µs | 5.00 µs | 7.4 KiB | 207,834 |
| 40 | 8.41 µs | 8.88 µs | 26.0 µs | 14.0 KiB | 118,923 |
| 80 | 16.7 µs | 17.8 µs | 17.0 µs | 27.3 KiB | 59,823 |
| 160 | 27.3 µs | 30.2 µs | 91.5 µs | 53.9 KiB | 36,676 |
| 320 | 51.6 µs | 55.6 µs | 164 µs | 107.0 KiB | 19,377 |
| 640 | 100 µs | 110 µs | 311 µs | 213.3 KiB | 9,990 |
| 1280 | 418 µs | 429 µs | 1.28 ms | 516.0 KiB | 2,393 |
| 2560 | 739 µs | 765 µs | 1.62 ms | 1.0 MiB | 1,352 |
| 5120 | 1.46 ms | 1.85 ms | 3.33 ms | 2.1 MiB | 683 |
| 10240 | 3.24 ms | 3.41 ms | 5.77 ms | 4.0 MiB | 308 |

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

**Measured: O(n)** (exponent 1.00, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.72 ms | 1.77 ms | 3.80 ms | 1.2 MiB | 583 |
| 40 | 3.11 ms | 3.20 ms | 5.20 ms | 2.5 MiB | 321 |
| 80 | 5.85 ms | 8.17 ms | 7.96 ms | 5.0 MiB | 171 |
| 160 | 11.3 ms | 11.5 ms | 13.4 ms | 10.0 MiB | 88 |
| 320 | 22.3 ms | 22.6 ms | 24.4 ms | 20.0 MiB | 45 |
| 640 | 44.4 ms | 45.2 ms | 46.4 ms | 40.1 MiB | 23 |
| 1280 | 88.3 ms | 94.1 ms | 90.7 ms | 16.1 MiB | 11 |
| 2560 | 176 ms | 177 ms | 178 ms | 32.3 MiB | 6 |
| 5120 | 350 ms | 351 ms | 353 ms | 708.6 KiB | 3 |
| 10240 | 702 ms | 715 ms | 705 ms | 1.4 MiB | 1 |

##### Varying `rules`

How many rules the policy group has.

**Expected: O(n).** Each classification scans the group's rules once.

**Measured: O(n)** (exponent 1.00, 10 sizes): ✅ matches.

| rules | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.01 ms | 1.06 ms | 3.10 ms | 645.6 KiB | 993 |
| 40 | 1.71 ms | 1.76 ms | 3.79 ms | 1.3 MiB | 584 |
| 80 | 3.10 ms | 3.15 ms | 5.18 ms | 2.5 MiB | 323 |
| 160 | 5.90 ms | 5.96 ms | 8.00 ms | 5.2 MiB | 169 |
| 320 | 11.5 ms | 11.7 ms | 13.6 ms | 10.6 MiB | 87 |
| 640 | 22.8 ms | 23.0 ms | 24.9 ms | 21.4 MiB | 44 |
| 1280 | 45.6 ms | 45.7 ms | 47.7 ms | 43.6 MiB | 22 |
| 2560 | 91.4 ms | 91.5 ms | 93.8 ms | 25.7 MiB | 11 |
| 5120 | 184 ms | 185 ms | 187 ms | 53.9 MiB | 5 |
| 10240 | 369 ms | 370 ms | 373 ms | 46.1 MiB | 3 |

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

**Measured: O(n log n)** (exponent 1.29, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 3.68 µs | 9.87 µs | 3.75 µs | 9.3 KiB | 272,093 |
| 40 | 5.07 µs | 5.91 µs | 5.13 µs | 8.4 KiB | 197,065 |
| 80 | 9.08 µs | 9.60 µs | 36.1 µs | 16.2 KiB | 110,120 |
| 160 | 16.3 µs | 17.2 µs | 58.8 µs | 31.8 KiB | 61,331 |
| 320 | 30.0 µs | 31.1 µs | 98.8 µs | 63.1 KiB | 33,291 |
| 640 | 61.9 µs | 69.8 µs | 213 µs | 127.8 KiB | 16,155 |
| 1280 | 317 µs | 324 µs | 884 µs | 352.8 KiB | 3,151 |
| 2560 | 612 µs | 624 µs | 1.47 ms | 694.2 KiB | 1,633 |
| 5120 | 1.33 ms | 1.39 ms | 3.12 ms | 1.3 MiB | 754 |
| 10240 | 2.63 ms | 2.67 ms | 4.55 ms | 2.7 MiB | 381 |

##### Varying `valid-requirements`

How many requirement names are valid.

**Expected: O(n).** Each requirement is looked up by scanning the list of valid names.

**Measured: O(n)** (exponent 0.90, 10 sizes): ✅ matches.

| valid-requirements | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 2.78 µs | 3.04 µs | 2.81 µs | 4.5 KiB | 359,816 |
| 40 | 3.08 µs | 3.33 µs | 3.11 µs | 4.5 KiB | 324,363 |
| 80 | 3.51 µs | 3.78 µs | 3.54 µs | 4.5 KiB | 285,062 |
| 160 | 4.38 µs | 4.70 µs | 4.42 µs | 4.5 KiB | 228,426 |
| 320 | 6.34 µs | 6.58 µs | 9.97 µs | 4.5 KiB | 157,760 |
| 640 | 9.17 µs | 9.67 µs | 36.1 µs | 4.5 KiB | 109,104 |
| 1280 | 15.4 µs | 16.3 µs | 57.6 µs | 4.5 KiB | 64,792 |
| 2560 | 27.1 µs | 30.4 µs | 90.8 µs | 4.5 KiB | 36,836 |
| 5120 | 55.9 µs | 57.6 µs | 201 µs | 4.5 KiB | 17,883 |
| 10240 | 107 µs | 110 µs | 367 µs | 4.5 KiB | 9,304 |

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

**Measured: O(n)** (exponent 0.98, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 9.04 µs | 10.5 µs | 9.28 µs | 3.6 KiB | 110,591 |
| 40 | 12.7 µs | 14.0 µs | 12.9 µs | 6.3 KiB | 78,920 |
| 80 | 21.1 µs | 22.7 µs | 21.5 µs | 11.6 KiB | 47,383 |
| 160 | 37.6 µs | 39.8 µs | 118 µs | 22.3 KiB | 26,619 |
| 320 | 66.1 µs | 69.2 µs | 251 µs | 44.8 KiB | 15,130 |
| 640 | 119 µs | 126 µs | 399 µs | 91.0 KiB | 8,394 |
| 1280 | 222 µs | 233 µs | 642 µs | 186.4 KiB | 4,509 |
| 2560 | 443 µs | 477 µs | 1.32 ms | 360.8 KiB | 2,255 |
| 5120 | 987 µs | 1.02 ms | 2.74 ms | 685.3 KiB | 1,014 |
| 10240 | 1.71 ms | 1.76 ms | 3.55 ms | 1.3 MiB | 585 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 640 entrys** (whole operation: 1.91 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 1.28 ms | 1.28 ms | 67% |
| `load-exception-registry` | 1 | 429 µs | 429 µs | 22% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 202 µs | 11% |

**At 10240 entrys** (whole operation: 27.2 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 19.3 ms | 19.3 ms | 71% |
| `load-exception-registry` | 1 | 4.62 ms | 4.62 ms | 17% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 3.23 ms | 12% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-24T05:41:47.298Z` → `2026-12-24T05:42:36.664Z` (49 s), ci: CI (run 51517569966)
- Machine: Intel(R) Xeon(R) 6975P-C, 4 logical core(s) (2 physical), 15701 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `27281060023d811d72d98edd16e888c25f7251d2` on `dependabot/npm_and_yarn/domutils-4.1.2`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 entrys: One entry of the main input a helper reads, writes or judges: an exception record, a finding, a rule of a policy config, a requirement field or a classification. Each function says which. 640 is a very large registry.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

