# lefthook

**In its words.** "A Git hooks manager for Node.js, Ruby, Python and many other types of projects." It says it "Can run commands in parallel" and is a "single dependency-free binary". (evilmartians/lefthook `README.md` at a45e9fa8e8e6,
read 2026-12-23.)

**Where repo-contract differs.** lefthook decides when commands run and passes each by its exit code. repo-contract
decides what each tool's result means: a policy reads the evidence, may read another check's evidence too, and
returns `pass`, `warn` or `fail` with a reason. repo-contract also runs checks in parallel, bounded by cores and
memory.

**Use lefthook instead when** you want a fast, language-neutral hook runner and exit codes are judgement enough.

## Move a repository over

Keep lefthook as the hook runner and let it call the contract:

```yaml
# lefthook.yml
pre-push:
  commands:
    contract:
      run: npm run contract
```

Move one command at a time out of `lefthook.yml` and into `repo-contract.config.mts` as a check, starting with the one
whose result most needs a reason ([Adopt one check](../recipes/adopt-one-check.md)).

Next: [pre-commit](pre-commit.md)
