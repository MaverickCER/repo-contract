# pre-commit

**In its words.** "It is a multi-language package manager for pre-commit hooks. You specify a list of hooks you want
and pre-commit manages the installation and execution of any hook written in any language before every commit."
(pre-commit/pre-commit.com `sections/intro.md` at 24ab96ad9938, read 2026-12-23.)

**Where repo-contract differs.** pre-commit installs each hook's tool for you, in any language. repo-contract bundles
no tools: it runs the ones your project already has (`init --install` adds a tier's tools to your devDependencies once,
when you ask), and adds policies, evidence documents with published schemas, and exceptions with expiry dates.

**Use pre-commit instead when** you want tools installed for you across languages, without a Node toolchain.

## Move a repository over

The two run side by side. Add the contract as a local hook, so pre-commit keeps installing the other tools:

```yaml
# .pre-commit-config.yaml
repos:
  - repo: local
    hooks:
      - id: repo-contract
        name: repo-contract
        entry: npm run contract
        language: system
        pass_filenames: false
        stages: [pre-push]
```

Next: [Trunk](trunk.md)
