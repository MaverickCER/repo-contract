# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **640 entrys** per operation, routing the work through `repo-contract` adds **1.56 ms** per operation compared with a bare-minimum baseline (**269% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 1.04). At list prices that is on the order of **~$0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (640 entrys) | Largest (10240 entrys) |
| --- | --- | --- |
| Added latency per operation | 1.56 ms | 31.4 ms |
| Added latency, relative to baseline | 269% | 421% |
| Added CPU time per operation | 1.36 ms | 31.3 ms |
| Added memory per operation (heap delta) | 1.5 MiB | 23.8 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 642 ops/s | 32 ops/s |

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
| 20 | 33.2 µs | 229 µs | 196 µs | 590% | 197 µs | $0.00041 – $0.0022 |
| 40 | 52.2 µs | 342 µs | 290 µs | 556% | 1.13 ms | $0.0006 – $0.013 |
| 80 | 92.6 µs | 448 µs | 355 µs | 384% | 1.54 ms | $0.00074 – $0.017 |
| 160 | 176 µs | 774 µs | 579 µs | 329% | 1.67 ms | $0.0012 – $0.019 |
| 320 | 340 µs | 1.16 ms | 825 µs | 243% | 1.54 ms | $0.0017 – $0.017 |
| 640 | 579 µs | 2.16 ms | 1.56 ms | 269% | 1.36 ms | $0.0032 – $0.015 |
| 1280 | 988 µs | 4.07 ms | 3.09 ms | 313% | 2.88 ms | $0.0064 – $0.032 |
| 2560 | 1.85 ms | 8.03 ms | 6.20 ms | 334% | 6.00 ms | $0.013 – $0.067 |
| 5120 | 3.69 ms | 17.1 ms | 13.4 ms | 365% | 14.0 ms | $0.028 – $0.158 |
| 10240 | 7.46 ms | 38.9 ms | 31.4 ms | 421% | 31.3 ms | $0.065 – $0.352 |

**How the total grows:** O(n) (linear), exponent 1.04 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 640 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `reconcileExceptions` | entry | O(n) | O(n) | ✅ matches | 291 µs | 3.45 ms |
| `reconcileExceptions` | existing-records | O(n) | O(n log n) | 🟡 close (neighbouring class) | 45.8 µs | 1.09 ms |
| `loadExceptionRegistry` | entry | O(n) | O(n) | ✅ matches | 569 µs | 6.08 ms |
| `writeExceptionRegistry` | entry | O(n log n) | O(n) | 🟡 close (neighbouring class) | 1.45 ms | 25.9 ms |
| `resolveExceptionPolicy` (glob-match) | entry | O(n) | O(n) | ✅ matches | 28.3 ms | 463 ms |
| `resolveExceptionPolicy` (every-category) | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 107 µs | 3.56 ms |
| `evaluateExceptionRecord` | entry | O(n) | O(n) | ✅ matches | 55.6 ms | 890 ms |
| `evaluateExceptionRecord` | rules | O(n) | O(n) | ✅ matches | 28.7 ms | 468 ms |
| `validateExceptionPolicyConfig` | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 60.4 µs | 2.93 ms |
| `validateExceptionPolicyConfig` | valid-requirements | O(n) | O(n) | ✅ matches | 9.40 µs | 112 µs |
| `hashRequirementFields` | entry | O(n) | O(n) | ✅ matches | 120 µs | 1.82 ms |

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

**Measured: O(n)** (exponent 0.91, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 75.9 µs | 126 µs | 248 µs | 117.8 KiB | 13,177 |
| 40 | 49.6 µs | 51.4 µs | 146 µs | 97.7 KiB | 20,171 |
| 80 | 60.4 µs | 63.6 µs | 187 µs | 120.4 KiB | 16,552 |
| 160 | 76.8 µs | 79.3 µs | 215 µs | 158.7 KiB | 13,026 |
| 320 | 111 µs | 116 µs | 293 µs | 237.8 KiB | 9,012 |
| 640 | 291 µs | 381 µs | 852 µs | 656.2 KiB | 3,434 |
| 1280 | 427 µs | 441 µs | 1.06 ms | 1.0 MiB | 2,340 |
| 2560 | 741 µs | 764 µs | 1.32 ms | 2.1 MiB | 1,349 |
| 5120 | 1.69 ms | 1.74 ms | 2.86 ms | 4.3 MiB | 593 |
| 10240 | 3.45 ms | 3.58 ms | 4.50 ms | 8.6 MiB | 290 |

##### Varying `existing-records`

How many records the registry already holds.

**Expected: O(n).** Each existing record is indexed once and checked for staleness once.

**Measured: O(n log n)** (exponent 1.16, 10 sizes): 🟡 close (neighbouring class).

| existing-records | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 8.07 µs | 8.48 µs | 31.3 µs | 17.0 KiB | 123,886 |
| 40 | 8.00 µs | 8.39 µs | 28.9 µs | 16.3 KiB | 124,924 |
| 80 | 10.3 µs | 12.5 µs | 34.4 µs | 20.5 KiB | 97,150 |
| 160 | 15.4 µs | 17.9 µs | 48.7 µs | 28.6 KiB | 64,891 |
| 320 | 26.4 µs | 44.7 µs | 81.2 µs | 48.2 KiB | 37,843 |
| 640 | 45.8 µs | 47.2 µs | 125 µs | 86.7 KiB | 21,821 |
| 1280 | 88.4 µs | 92.2 µs | 243 µs | 171.2 KiB | 11,310 |
| 2560 | 171 µs | 178 µs | 441 µs | 343.9 KiB | 5,865 |
| 5120 | 483 µs | 613 µs | 1.23 ms | 634.3 KiB | 2,069 |
| 10240 | 1.09 ms | 1.20 ms | 2.88 ms | 1.3 MiB | 919 |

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

**Measured: O(n)** (exponent 0.89, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 130 µs | 218 µs | 449 µs | 12.1 KiB | 7,708 |
| 40 | 91.5 µs | 99.0 µs | 195 µs | 17.6 KiB | 10,929 |
| 80 | 249 µs | 316 µs | 712 µs | 30.2 KiB | 4,015 |
| 160 | 228 µs | 251 µs | 555 µs | 53.6 KiB | 4,376 |
| 320 | 323 µs | 342 µs | 644 µs | 101.1 KiB | 3,100 |
| 640 | 569 µs | 608 µs | 1.03 ms | 196.5 KiB | 1,759 |
| 1280 | 901 µs | 1.13 ms | 2.18 ms | 387.4 KiB | 1,110 |
| 2560 | 1.91 ms | 2.18 ms | 3.04 ms | 767.4 KiB | 524 |
| 5120 | 3.70 ms | 3.94 ms | 5.12 ms | 1.5 MiB | 270 |
| 10240 | 6.08 ms | 6.16 ms | 7.39 ms | 3.0 MiB | 164 |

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
| 20 | 62.5 µs | 78.4 µs | 220 µs | 44.1 KiB | 16,001 |
| 40 | 102 µs | 112 µs | 281 µs | 83.0 KiB | 9,795 |
| 80 | 195 µs | 205 µs | 511 µs | 161.6 KiB | 5,129 |
| 160 | 356 µs | 383 µs | 777 µs | 318.6 KiB | 2,808 |
| 320 | 678 µs | 873 µs | 1.31 ms | 632.2 KiB | 1,475 |
| 640 | 1.45 ms | 1.51 ms | 2.73 ms | 1.2 MiB | 691 |
| 1280 | 2.74 ms | 2.87 ms | 4.12 ms | 2.5 MiB | 366 |
| 2560 | 5.42 ms | 5.71 ms | 6.99 ms | 4.9 MiB | 184 |
| 5120 | 11.0 ms | 11.2 ms | 13.0 ms | 9.8 MiB | 91 |
| 10240 | 25.9 ms | 27.1 ms | 28.5 ms | 19.7 MiB | 39 |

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
| 20 | 1.50 ms | 1.83 ms | 3.37 ms | 652.5 KiB | 667 |
| 40 | 1.99 ms | 2.91 ms | 3.28 ms | 1.3 MiB | 502 |
| 80 | 3.77 ms | 4.51 ms | 5.08 ms | 2.6 MiB | 265 |
| 160 | 7.39 ms | 8.67 ms | 8.80 ms | 5.3 MiB | 135 |
| 320 | 14.7 ms | 18.3 ms | 16.9 ms | 10.6 MiB | 68 |
| 640 | 28.3 ms | 30.7 ms | 30.0 ms | 21.4 MiB | 35 |
| 1280 | 56.6 ms | 58.6 ms | 58.7 ms | 43.7 MiB | 18 |
| 2560 | 114 ms | 116 ms | 116 ms | 25.9 MiB | 9 |
| 5120 | 229 ms | 232 ms | 232 ms | 54.3 MiB | 4 |
| 10240 | 463 ms | 463 ms | 473 ms | 47.0 MiB | 2 |

#### Variant `every-category`

The category is `*`: every rule is combined with the stricter-of rule.

**Measured: O(n log n)** (exponent 1.21, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 5.38 µs | 6.59 µs | 5.46 µs | 7.4 KiB | 185,808 |
| 40 | 8.42 µs | 9.98 µs | 29.5 µs | 14.0 KiB | 118,753 |
| 80 | 15.2 µs | 16.0 µs | 48.0 µs | 27.3 KiB | 65,884 |
| 160 | 28.5 µs | 31.8 µs | 83.0 µs | 53.9 KiB | 35,041 |
| 320 | 54.4 µs | 62.4 µs | 156 µs | 107.0 KiB | 18,377 |
| 640 | 107 µs | 112 µs | 293 µs | 213.3 KiB | 9,332 |
| 1280 | 423 µs | 462 µs | 1.09 ms | 516.0 KiB | 2,364 |
| 2560 | 779 µs | 799 µs | 1.49 ms | 1.0 MiB | 1,283 |
| 5120 | 1.70 ms | 1.82 ms | 3.07 ms | 2.1 MiB | 588 |
| 10240 | 3.56 ms | 3.64 ms | 5.40 ms | 4.2 MiB | 281 |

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
| 20 | 2.02 ms | 2.17 ms | 3.67 ms | 1.2 MiB | 494 |
| 40 | 3.73 ms | 3.79 ms | 5.40 ms | 2.5 MiB | 268 |
| 80 | 7.24 ms | 7.38 ms | 9.11 ms | 5.0 MiB | 138 |
| 160 | 14.1 ms | 14.6 ms | 15.9 ms | 10.0 MiB | 71 |
| 320 | 28.0 ms | 28.4 ms | 30.2 ms | 20.0 MiB | 36 |
| 640 | 55.6 ms | 61.4 ms | 58.0 ms | 40.1 MiB | 18 |
| 1280 | 111 ms | 113 ms | 113 ms | 16.1 MiB | 9 |
| 2560 | 219 ms | 221 ms | 222 ms | 32.3 MiB | 5 |
| 5120 | 439 ms | 446 ms | 442 ms | 707.4 KiB | 2 |
| 10240 | 890 ms | 894 ms | 893 ms | 1.4 MiB | 1 |

##### Varying `rules`

How many rules the policy group has.

**Expected: O(n).** Each classification scans the group's rules once.

**Measured: O(n)** (exponent 1.01, 10 sizes): ✅ matches.

| rules | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.14 ms | 1.26 ms | 2.81 ms | 645.6 KiB | 874 |
| 40 | 2.03 ms | 2.11 ms | 3.74 ms | 1.3 MiB | 492 |
| 80 | 3.75 ms | 3.84 ms | 5.51 ms | 2.5 MiB | 267 |
| 160 | 7.26 ms | 7.37 ms | 9.13 ms | 5.2 MiB | 138 |
| 320 | 14.4 ms | 15.1 ms | 16.3 ms | 10.6 MiB | 69 |
| 640 | 28.7 ms | 28.8 ms | 30.8 ms | 21.4 MiB | 35 |
| 1280 | 57.6 ms | 58.0 ms | 59.7 ms | 43.6 MiB | 17 |
| 2560 | 116 ms | 117 ms | 119 ms | 25.7 MiB | 9 |
| 5120 | 233 ms | 233 ms | 236 ms | 53.9 MiB | 4 |
| 10240 | 468 ms | 469 ms | 472 ms | 46.2 MiB | 2 |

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

**Measured: O(n log n)** (exponent 1.34, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 4.16 µs | 10.2 µs | 4.27 µs | 9.3 KiB | 240,340 |
| 40 | 5.20 µs | 6.59 µs | 19.6 µs | 8.4 KiB | 192,145 |
| 80 | 8.58 µs | 8.93 µs | 27.7 µs | 16.2 KiB | 116,522 |
| 160 | 15.9 µs | 16.6 µs | 48.9 µs | 31.8 KiB | 62,803 |
| 320 | 30.4 µs | 31.4 µs | 88.9 µs | 63.1 KiB | 32,895 |
| 640 | 60.4 µs | 62.5 µs | 177 µs | 127.8 KiB | 16,564 |
| 1280 | 314 µs | 325 µs | 757 µs | 352.8 KiB | 3,180 |
| 2560 | 646 µs | 658 µs | 1.32 ms | 694.2 KiB | 1,548 |
| 5120 | 1.44 ms | 1.46 ms | 2.88 ms | 1.3 MiB | 696 |
| 10240 | 2.93 ms | 2.98 ms | 4.50 ms | 2.7 MiB | 341 |

##### Varying `valid-requirements`

How many requirement names are valid.

**Expected: O(n).** Each requirement is looked up by scanning the list of valid names.

**Measured: O(n)** (exponent 0.89, 10 sizes): ✅ matches.

| valid-requirements | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 3.17 µs | 3.31 µs | 10.1 µs | 4.5 KiB | 314,991 |
| 40 | 3.41 µs | 3.60 µs | 10.8 µs | 4.5 KiB | 293,290 |
| 80 | 3.97 µs | 4.14 µs | 12.6 µs | 4.5 KiB | 251,678 |
| 160 | 4.55 µs | 4.74 µs | 17.9 µs | 4.5 KiB | 219,672 |
| 320 | 6.18 µs | 6.59 µs | 21.7 µs | 4.5 KiB | 161,933 |
| 640 | 9.40 µs | 9.82 µs | 29.9 µs | 4.5 KiB | 106,420 |
| 1280 | 16.4 µs | 16.9 µs | 49.8 µs | 4.5 KiB | 60,900 |
| 2560 | 29.5 µs | 30.1 µs | 83.8 µs | 4.5 KiB | 33,879 |
| 5120 | 56.5 µs | 61.0 µs | 164 µs | 4.5 KiB | 17,708 |
| 10240 | 112 µs | 132 µs | 319 µs | 4.5 KiB | 8,917 |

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
| 20 | 9.33 µs | 10.9 µs | 9.52 µs | 3.6 KiB | 107,165 |
| 40 | 13.7 µs | 15.0 µs | 13.9 µs | 6.3 KiB | 72,872 |
| 80 | 23.0 µs | 24.4 µs | 93.9 µs | 11.6 KiB | 43,404 |
| 160 | 39.2 µs | 42.7 µs | 147 µs | 22.3 KiB | 25,495 |
| 320 | 69.4 µs | 73.8 µs | 234 µs | 45.0 KiB | 14,409 |
| 640 | 120 µs | 135 µs | 339 µs | 91.0 KiB | 8,353 |
| 1280 | 235 µs | 248 µs | 675 µs | 191.5 KiB | 4,256 |
| 2560 | 463 µs | 502 µs | 1.17 ms | 360.8 KiB | 2,159 |
| 5120 | 1.03 ms | 1.10 ms | 2.44 ms | 685.3 KiB | 974 |
| 10240 | 1.82 ms | 1.91 ms | 3.29 ms | 1.3 MiB | 551 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 640 entrys** (whole operation: 2.16 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 1.45 ms | 1.45 ms | 67% |
| `load-exception-registry` | 1 | 569 µs | 569 µs | 26% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 144 µs | 6.7% |

**At 10240 entrys** (whole operation: 38.9 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 25.9 ms | 25.9 ms | 67% |
| `load-exception-registry` | 1 | 6.08 ms | 6.08 ms | 16% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 6.92 ms | 18% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-23T15:25:54.506Z` → `2026-12-23T15:26:46.469Z` (52 s), ci: CI (run 51364138395)
- Machine: AMD EPYC 9V74 80-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `7f427ea0c531582c8f16408b225400bb28c08967` on `dependabot/npm_and_yarn/vite-8.4.5`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 entrys: One entry of the main input a helper reads, writes or judges: an exception record, a finding, a rule of a policy config, a requirement field or a classification. Each function says which. 640 is a very large registry.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

