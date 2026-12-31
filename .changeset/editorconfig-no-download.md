---
"repo-contract": minor
---

`createEditorconfigCheck()` no longer runs `editorconfig-checker`, whose npm launcher downloads a binary on first run without checking a hash. It now runs `repo-contract editorconfig`, which loads your project's `editorconfig` package (the EditorConfig core library) and checks `charset`, `end_of_line`, `insert_final_newline`, `trim_trailing_whitespace`, `indent_style`, `indent_size` and `max_line_length` for every file git tracks or would track, with editorconfig-checker's default excludes, its inline disable comments, and the new `exclude` and `ignoreDefaults` options. Install it with `npm install --save-dev editorconfig`. A repository with no `.editorconfig` at its root now fails, and a path that starts with `-` is refused.
