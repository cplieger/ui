// The synced base is cplieger/ci's; change it there, never here.
import tseslint from "typescript-eslint";

import baseConfig from "./eslint.config.base.mjs";

export default [
  ...baseConfig,
  // The gallery's own versions of the elements whose cards do not run on
  // src/ yet, each deleted as its card moves onto src/.
  { ignores: ["gallery/legacy/**"] },
  // chartdata's contract, vendored byte for byte by npm run frames:sync.
  { ignores: ["src/data/frame/contract/**"] },
  // The gallery suite the three gallery.<engine>.node.test.ts files run,
  // linted as those test files are.
  { files: ["gallery/test-helpers/**"], ...tseslint.configs.disableTypeChecked },
];
