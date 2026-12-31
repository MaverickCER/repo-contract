// Lives in src/helpers/suppression-scan.ts, where `repo-contract suppression-governance` shares it.
// This module keeps the path this repository's tests import it from.
export {
  coverageRecognizer,
  eslintRecognizer,
  prettierRecognizer,
  recognizeSuppression,
  strykerRecognizer,
  typescriptRecognizer,
} from "../../src/helpers/suppression-scan.js"
