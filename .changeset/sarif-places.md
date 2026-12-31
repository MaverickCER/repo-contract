---
"repo-contract": minor
---

`renderSarif()` points each result at the lines its check names, so code scanning shows a lint error on its line rather than on line 1 of your config.

- **Results are placed by default.** Each rationale line that starts with `file:line` or `file:line:column`, as the lint, secrets, GitHub Actions and network presets write them, becomes a location with `uriBaseId` `%SRCROOT%`. Pass `root`, the repository's absolute path, to place absolute paths; `repo-contract run --format=sarif` passes its working directory, and so does `renderReport()` when given `root`.
- **One result per place.** Code scanning annotates only a result's first location, so a check that names several places becomes one result each. Each message is that line's text, then `(place 2 of 5)` and the fix. A check with one place keeps its whole message.
- **Every result has a location.** Code scanning shows no result without one, so a check that names no place, a passed check and a waived finding point at `location`.
- **Every rule has `fullDescription.text`,** which GitHub marks as required, beside `shortDescription`.
- **Unsafe places are dropped.** A path outside the repository, a backslash or colon in the path, line 0 or below, a column below 1 and an exact repeat never reach the log. Two findings at one place with different messages both stay.
- **A log over 25,000 results is refused with a `RangeError`.** GitHub accepts at most 25,000 results in a run and rejects a second run of the same tool in one file. Nothing is dropped: render the checks in groups, each uploaded with its own category. `SARIF_RESULTS_PER_RUN` is the limit.
- **`groupSarifRuns(verdict, options)` gives a ready path past the cap.** It returns one group per check, each with the stable category `repo-contract/<check id>`, its part of the verdict and its waived findings. Render each with `renderSarif(group.verdict, { ...options, category: group.category, waived: group.waived })` and upload it on its own. A group's category never depends on counts, so alerts keep their identity when another check grows. A single check over the cap is refused, naming it.
- **`category` writes the run's `automationDetails.id`,** ending in `/` so all of it is the category. Leave the upload action's `category` input unset for such a log.
- **`places` takes your own reader,** `(check, result) => SarifPlace[]`, and `places: false` keeps the old behaviour, every result at `location`.
- **`getPlacesIn(rationale, { root })` is exported:** the reader the annotations and SARIF writers share. Each place carries its line's `message`.
