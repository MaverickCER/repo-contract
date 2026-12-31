---
"repo-contract": patch
---

Config, tier overrides, preset options and parsed report JSON are read through their own fields only. A field another library put on `Object.prototype`, such as `shell: true` or `Lint: false`, no longer reads as a setting.
