# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **640 entrys** per operation, routing the work through `repo-contract` adds **1.21 ms** per operation compared with a bare-minimum baseline (**273% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 1.01). At list prices that is on the order of **~$0.001 – $0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (640 entrys) | Largest (10240 entrys) |
| --- | --- | --- |
| Added latency per operation | 1.21 ms | 20.5 ms |
| Added latency, relative to baseline | 273% | 370% |
| Added CPU time per operation | 1.09 ms | 20.2 ms |
| Added memory per operation (heap delta) | 1.5 MiB | 23.8 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.001 – $0.01 | ~$0.1 |
| Single-core throughput ceiling of the overhead alone | 829 ops/s | 49 ops/s |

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
| 20 | 26.0 µs | 231 µs | 200 µs | 768% | 616 µs | $0.00042 – $0.0069 |
| 40 | 39.8 µs | 250 µs | 208 µs | 522% | 231 µs | $0.00043 – $0.0026 |
| 80 | 68.5 µs | 484 µs | 417 µs | 609% | 1.20 ms | $0.00087 – $0.013 |
| 160 | 135 µs | 554 µs | 409 µs | 304% | 1.42 ms | $0.00085 – $0.016 |
| 320 | 257 µs | 857 µs | 601 µs | 234% | 1.63 ms | $0.0013 – $0.018 |
| 640 | 442 µs | 1.64 ms | 1.21 ms | 273% | 1.09 ms | $0.0025 – $0.012 |
| 1280 | 738 µs | 2.92 ms | 2.18 ms | 295% | 2.01 ms | $0.0045 – $0.023 |
| 2560 | 1.35 ms | 6.13 ms | 4.80 ms | 355% | 4.71 ms | $0.01 – $0.053 |
| 5120 | 2.66 ms | 12.6 ms | 9.91 ms | 373% | 10.0 ms | $0.021 – $0.113 |
| 10240 | 5.53 ms | 26.0 ms | 20.5 ms | 370% | 20.2 ms | $0.043 – $0.227 |

**How the total grows:** O(n) (linear), exponent 1.01 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 640 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `reconcileExceptions` | entry | O(n) | O(n) | ✅ matches | 174 µs | 2.54 ms |
| `reconcileExceptions` | existing-records | O(n) | O(n log n) | 🟡 close (neighbouring class) | 32.3 µs | 838 µs |
| `loadExceptionRegistry` | entry | O(n) | O(n) | ✅ matches | 427 µs | 4.08 ms |
| `writeExceptionRegistry` | entry | O(n log n) | O(n) | 🟡 close (neighbouring class) | 1.07 ms | 18.2 ms |
| `resolveExceptionPolicy` (glob-match) | entry | O(n) | O(n) | ✅ matches | 19.7 ms | 322 ms |
| `resolveExceptionPolicy` (every-category) | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 74.4 µs | 2.74 ms |
| `evaluateExceptionRecord` | entry | O(n) | O(n) | ✅ matches | 40.3 ms | 626 ms |
| `evaluateExceptionRecord` | rules | O(n) | O(n) | ✅ matches | 20.1 ms | 331 ms |
| `validateExceptionPolicyConfig` | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 40.1 µs | 2.36 ms |
| `validateExceptionPolicyConfig` | valid-requirements | O(n) | O(n) | ✅ matches | 6.52 µs | 70.0 µs |
| `hashRequirementFields` | entry | O(n) | O(n) | ✅ matches | 84.3 µs | 1.37 ms |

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

**Measured: O(n)** (exponent 0.98, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 55.9 µs | 67.0 µs | 177 µs | 120.0 KiB | 17,888 |
| 40 | 35.3 µs | 36.5 µs | 97.8 µs | 97.3 KiB | 28,294 |
| 80 | 41.4 µs | 43.9 µs | 113 µs | 123.7 KiB | 24,128 |
| 160 | 54.9 µs | 56.7 µs | 143 µs | 158.1 KiB | 18,229 |
| 320 | 82.6 µs | 86.9 µs | 217 µs | 239.2 KiB | 12,102 |
| 640 | 174 µs | 220 µs | 530 µs | 524.5 KiB | 5,743 |
| 1280 | 298 µs | 313 µs | 660 µs | 1.0 MiB | 3,352 |
| 2560 | 564 µs | 581 µs | 1.06 ms | 2.1 MiB | 1,775 |
| 5120 | 1.29 ms | 1.33 ms | 2.27 ms | 4.3 MiB | 775 |
| 10240 | 2.54 ms | 2.60 ms | 3.40 ms | 8.6 MiB | 394 |

##### Varying `existing-records`

How many records the registry already holds.

**Expected: O(n).** Each existing record is indexed once and checked for staleness once.

**Measured: O(n log n)** (exponent 1.20, 10 sizes): 🟡 close (neighbouring class).

| existing-records | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 6.05 µs | 6.41 µs | 22.8 µs | 17.0 KiB | 165,167 |
| 40 | 5.51 µs | 6.25 µs | 18.2 µs | 16.3 KiB | 181,618 |
| 80 | 7.38 µs | 8.05 µs | 24.8 µs | 20.5 KiB | 135,548 |
| 160 | 10.3 µs | 12.5 µs | 33.3 µs | 28.6 KiB | 96,875 |
| 320 | 17.2 µs | 18.2 µs | 49.4 µs | 48.2 KiB | 58,291 |
| 640 | 32.3 µs | 33.5 µs | 88.9 µs | 86.6 KiB | 30,946 |
| 1280 | 63.8 µs | 70.3 µs | 174 µs | 167.5 KiB | 15,685 |
| 2560 | 137 µs | 141 µs | 328 µs | 338.6 KiB | 7,308 |
| 5120 | 375 µs | 382 µs | 784 µs | 668.2 KiB | 2,666 |
| 10240 | 838 µs | 864 µs | 1.56 ms | 1.3 MiB | 1,193 |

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

**Measured: O(n)** (exponent 0.85, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 126 µs | 168 µs | 368 µs | 12.1 KiB | 7,926 |
| 40 | 64.5 µs | 147 µs | 65.3 µs | 18.0 KiB | 15,498 |
| 80 | 84.8 µs | 90.0 µs | 168 µs | 29.5 KiB | 11,795 |
| 160 | 186 µs | 198 µs | 433 µs | 53.6 KiB | 5,381 |
| 320 | 254 µs | 269 µs | 504 µs | 101.1 KiB | 3,941 |
| 640 | 427 µs | 608 µs | 1.46 ms | 197.3 KiB | 2,344 |
| 1280 | 599 µs | 732 µs | 1.11 ms | 389.5 KiB | 1,670 |
| 2560 | 1.43 ms | 1.66 ms | 2.57 ms | 767.4 KiB | 697 |
| 5120 | 2.42 ms | 2.99 ms | 3.70 ms | 1.5 MiB | 413 |
| 10240 | 4.08 ms | 4.55 ms | 5.56 ms | 3.0 MiB | 245 |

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
| 20 | 41.4 µs | 49.0 µs | 138 µs | 43.9 KiB | 24,159 |
| 40 | 69.8 µs | 75.9 µs | 188 µs | 82.8 KiB | 14,328 |
| 80 | 136 µs | 145 µs | 348 µs | 161.5 KiB | 7,341 |
| 160 | 260 µs | 275 µs | 613 µs | 318.6 KiB | 3,844 |
| 320 | 493 µs | 531 µs | 1.02 ms | 632.2 KiB | 2,028 |
| 640 | 1.07 ms | 1.12 ms | 2.14 ms | 1.2 MiB | 930 |
| 1280 | 2.05 ms | 2.13 ms | 3.22 ms | 2.5 MiB | 488 |
| 2560 | 3.78 ms | 3.88 ms | 5.03 ms | 4.9 MiB | 264 |
| 5120 | 7.67 ms | 7.92 ms | 9.18 ms | 9.8 MiB | 130 |
| 10240 | 18.2 ms | 24.3 ms | 20.0 ms | 19.7 MiB | 55 |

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
| 20 | 1.11 ms | 1.35 ms | 2.59 ms | 652.5 KiB | 902 |
| 40 | 1.39 ms | 2.09 ms | 2.46 ms | 1.3 MiB | 718 |
| 80 | 2.60 ms | 3.42 ms | 3.66 ms | 2.6 MiB | 385 |
| 160 | 5.07 ms | 6.94 ms | 6.19 ms | 5.2 MiB | 197 |
| 320 | 10.2 ms | 12.4 ms | 11.3 ms | 10.6 MiB | 98 |
| 640 | 19.7 ms | 20.0 ms | 20.9 ms | 21.4 MiB | 51 |
| 1280 | 39.5 ms | 42.8 ms | 41.0 ms | 43.7 MiB | 25 |
| 2560 | 79.4 ms | 82.6 ms | 81.0 ms | 25.9 MiB | 13 |
| 5120 | 162 ms | 162 ms | 164 ms | 54.2 MiB | 6 |
| 10240 | 322 ms | 324 ms | 330 ms | 47.0 MiB | 3 |

#### Variant `every-category`

The category is `*`: every rule is combined with the stricter-of rule.

**Measured: O(n log n)** (exponent 1.25, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 3.87 µs | 4.71 µs | 3.94 µs | 7.4 KiB | 258,596 |
| 40 | 5.44 µs | 6.69 µs | 17.6 µs | 14.0 KiB | 183,679 |
| 80 | 9.64 µs | 10.8 µs | 28.4 µs | 27.3 KiB | 103,746 |
| 160 | 18.4 µs | 23.7 µs | 50.2 µs | 53.9 KiB | 54,244 |
| 320 | 36.2 µs | 41.9 µs | 97.1 µs | 107.0 KiB | 27,610 |
| 640 | 74.4 µs | 88.0 µs | 204 µs | 213.3 KiB | 13,432 |
| 1280 | 298 µs | 308 µs | 677 µs | 515.9 KiB | 3,356 |
| 2560 | 604 µs | 623 µs | 1.23 ms | 1.0 MiB | 1,655 |
| 5120 | 1.31 ms | 1.42 ms | 2.48 ms | 2.1 MiB | 761 |
| 10240 | 2.74 ms | 2.87 ms | 4.21 ms | 4.2 MiB | 365 |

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
| 20 | 1.46 ms | 1.51 ms | 2.85 ms | 1.2 MiB | 686 |
| 40 | 2.68 ms | 2.74 ms | 4.09 ms | 2.5 MiB | 373 |
| 80 | 5.12 ms | 5.47 ms | 6.54 ms | 5.0 MiB | 195 |
| 160 | 10.0 ms | 10.3 ms | 11.5 ms | 10.0 MiB | 100 |
| 320 | 20.2 ms | 31.7 ms | 21.8 ms | 20.0 MiB | 49 |
| 640 | 40.3 ms | 42.3 ms | 41.7 ms | 40.1 MiB | 25 |
| 1280 | 79.0 ms | 79.4 ms | 80.9 ms | 16.1 MiB | 13 |
| 2560 | 159 ms | 161 ms | 161 ms | 32.3 MiB | 6 |
| 5120 | 311 ms | 348 ms | 314 ms | 708.6 KiB | 3 |
| 10240 | 626 ms | 635 ms | 629 ms | 1.4 MiB | 2 |

##### Varying `rules`

How many rules the policy group has.

**Expected: O(n).** Each classification scans the group's rules once.

**Measured: O(n)** (exponent 1.01, 10 sizes): ✅ matches.

| rules | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 726 µs | 752 µs | 1.43 ms | 643.3 KiB | 1,378 |
| 40 | 1.45 ms | 1.55 ms | 2.85 ms | 1.3 MiB | 691 |
| 80 | 2.68 ms | 2.75 ms | 4.10 ms | 2.5 MiB | 373 |
| 160 | 5.18 ms | 5.24 ms | 6.61 ms | 5.2 MiB | 193 |
| 320 | 10.4 ms | 18.0 ms | 11.9 ms | 10.6 MiB | 96 |
| 640 | 20.1 ms | 20.3 ms | 21.6 ms | 21.4 MiB | 50 |
| 1280 | 41.1 ms | 41.5 ms | 42.6 ms | 43.6 MiB | 24 |
| 2560 | 82.9 ms | 83.7 ms | 84.7 ms | 25.7 MiB | 12 |
| 5120 | 166 ms | 170 ms | 168 ms | 53.9 MiB | 6 |
| 10240 | 331 ms | 346 ms | 334 ms | 46.2 MiB | 3 |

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

**Measured: O(n log n)** (exponent 1.39, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 3.01 µs | 7.36 µs | 3.09 µs | 9.3 KiB | 332,432 |
| 40 | 3.52 µs | 4.15 µs | 12.5 µs | 8.4 KiB | 283,856 |
| 80 | 5.99 µs | 6.36 µs | 18.3 µs | 16.2 KiB | 167,055 |
| 160 | 11.0 µs | 11.4 µs | 31.2 µs | 31.8 KiB | 90,737 |
| 320 | 22.9 µs | 25.9 µs | 71.2 µs | 63.1 KiB | 43,653 |
| 640 | 40.1 µs | 41.8 µs | 106 µs | 127.8 KiB | 24,913 |
| 1280 | 255 µs | 280 µs | 628 µs | 352.8 KiB | 3,929 |
| 2560 | 527 µs | 541 µs | 1.11 ms | 694.2 KiB | 1,899 |
| 5120 | 1.14 ms | 1.18 ms | 2.33 ms | 1.3 MiB | 877 |
| 10240 | 2.36 ms | 2.41 ms | 3.67 ms | 2.7 MiB | 424 |

##### Varying `valid-requirements`

How many requirement names are valid.

**Expected: O(n).** Each requirement is looked up by scanning the list of valid names.

**Measured: O(n)** (exponent 0.86, 10 sizes): ✅ matches.

| valid-requirements | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 2.26 µs | 2.39 µs | 7.12 µs | 4.5 KiB | 441,575 |
| 40 | 2.23 µs | 2.39 µs | 8.78 µs | 4.5 KiB | 448,453 |
| 80 | 2.60 µs | 2.80 µs | 9.86 µs | 4.5 KiB | 385,063 |
| 160 | 3.52 µs | 3.89 µs | 13.0 µs | 4.5 KiB | 284,041 |
| 320 | 4.39 µs | 4.65 µs | 14.2 µs | 4.5 KiB | 227,569 |
| 640 | 6.52 µs | 7.02 µs | 19.5 µs | 4.5 KiB | 153,388 |
| 1280 | 11.0 µs | 12.7 µs | 30.7 µs | 4.5 KiB | 91,069 |
| 2560 | 19.1 µs | 25.8 µs | 51.7 µs | 4.5 KiB | 52,267 |
| 5120 | 38.1 µs | 47.5 µs | 111 µs | 4.5 KiB | 26,263 |
| 10240 | 70.0 µs | 90.5 µs | 185 µs | 4.5 KiB | 14,294 |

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

**Measured: O(n)** (exponent 1.01, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 6.33 µs | 7.58 µs | 6.44 µs | 3.6 KiB | 157,954 |
| 40 | 9.52 µs | 10.4 µs | 9.64 µs | 6.3 KiB | 105,011 |
| 80 | 15.7 µs | 16.7 µs | 62.9 µs | 11.6 KiB | 63,553 |
| 160 | 25.7 µs | 29.4 µs | 90.6 µs | 22.3 KiB | 38,846 |
| 320 | 45.4 µs | 50.0 µs | 141 µs | 44.5 KiB | 22,040 |
| 640 | 84.3 µs | 91.9 µs | 227 µs | 89.7 KiB | 11,863 |
| 1280 | 167 µs | 177 µs | 465 µs | 186.4 KiB | 5,993 |
| 2560 | 314 µs | 342 µs | 718 µs | 382.2 KiB | 3,184 |
| 5120 | 698 µs | 742 µs | 1.32 ms | 683.1 KiB | 1,433 |
| 10240 | 1.37 ms | 1.45 ms | 2.61 ms | 1.3 MiB | 728 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 640 entrys** (whole operation: 1.64 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 1.07 ms | 1.07 ms | 65% |
| `load-exception-registry` | 1 | 427 µs | 427 µs | 26% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 140 µs | 8.5% |

**At 10240 entrys** (whole operation: 26.0 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 18.2 ms | 18.2 ms | 70% |
| `load-exception-registry` | 1 | 4.08 ms | 4.08 ms | 16% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 3.73 ms | 14% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-21T09:43:05.339Z` → `2026-12-21T09:43:47.360Z` (42 s), ci: CI (run 50769704516)
- Machine: AMD EPYC 9V45 96-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `c87692cc9da3b27d2cfd53aca1e6b2cc18d61598` on `dependabot/npm_and_yarn/dev-dependencies-af1490af1f`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 entrys: One entry of the main input a helper reads, writes or judges: an exception record, a finding, a rule of a policy config, a requirement field or a classification. Each function says which. 640 is a very large registry.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

