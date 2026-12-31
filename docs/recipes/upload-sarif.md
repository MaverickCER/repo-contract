<!-- Reader: a developer with one task to finish. Goal: finish it. Framework: Diátaxis how-to, numbered steps, a working result at the end, then a Next: link. -->

# Upload results to code scanning

GitHub code scanning reads SARIF. The runner `init` writes can produce it, so each failing check shows as an alert.

1. Write the report with the runner's `--format` and `--output` flags:

   ```sh
   npm run contract -- --format=sarif --output=contract.sarif
   ```

2. Upload it in the workflow. The job needs `security-events: write`; pin the action by its full commit SHA:

   ```yaml
   permissions:
     contents: read
     security-events: write
   steps:
     - run: npm run contract -- --format=sarif --output=contract.sarif
     - if: always()
       uses: github/codeql-action/upload-sarif@<full commit SHA>
       with:
         sarif_file: contract.sarif
   ```

   `if: always()` uploads the report when the contract fails, which is when you want it.

3. Open the repository's Security tab. Each `fail` is an error and each `warn` a warning, with the rationale and
   fix as the message.

The result: contract findings sit beside your other code scanning alerts. The
[Guide](../../GUIDE.md#upload-results-to-code-scanning-sarif) has the options, such as waived findings.

Next: [Post the summary on the pull request](summary-as-pr-comment.md)
