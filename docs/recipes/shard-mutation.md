<!-- Reader: a developer with one task to finish. Goal: finish it. Framework: Diátaxis how-to, numbered steps, a working result at the end, then a Next: link. -->

# Split mutation testing across CI jobs

Mutation testing is slow. Split the targets into shards that finish together, run one per job, and merge the reports.

1. Plan the shards. This prints a GitHub Actions matrix as JSON:

   ```sh
   npx repo-contract affected --plan-shards --target-minutes 10 --max-shards 8 --timings timings.json
   ```

   `timings.json` maps each file to milliseconds from an earlier run. Without it every file weighs the same.

2. In each matrix job, take that job's share of the targets:

   ```sh
   npx repo-contract affected --mutate --shard 2/3 --timings timings.json
   ```

3. Run Stryker on those files and upload each job's JSON report.
4. In one last job, merge the reports:

   ```sh
   npx repo-contract merge-mutation --total 3 --out reports/mutation.json 1=s1.json 2=s2.json 3=s3.json
   ```

   It exits 1 and writes nothing when a shard is missing, repeated or unreadable, so a lost shard never reads as a
   better score.

The result: one mutation report, made by several jobs in the time of one.

Next: [Upload results to code scanning](upload-sarif.md)
