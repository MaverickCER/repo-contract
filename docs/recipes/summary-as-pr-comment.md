<!-- Reader: a developer with one task to finish. Goal: finish it. Framework: Diátaxis how-to, numbered steps, a working result at the end, then a Next: link. -->

# Post the summary on the pull request

A Markdown summary lists failures with their full reason, then warnings and passes, then the slowest checks. Text a
check printed shows as written, so a file name from the pull request cannot add markup.

1. Write the summary with the runner:

   ```sh
   npm run contract -- --format=markdown --output=contract.md
   ```

2. Show it on the run's summary page, in GitHub Actions:

   ```yaml
   - if: always()
     run: cat contract.md >> "$GITHUB_STEP_SUMMARY"
   ```

3. Or post it on the pull request with the GitHub CLI, in a job with `pull-requests: write`:

   ```yaml
   - if: always() && github.event_name == 'pull_request'
     run: gh pr comment "${{ github.event.pull_request.number }}" --body-file contract.md
     env:
       GH_TOKEN: ${{ github.token }}
   ```

The result: a reviewer reads what failed and what to do, on the pull request itself.

Next: [Run a contract per workspace in a monorepo](monorepo.md)
