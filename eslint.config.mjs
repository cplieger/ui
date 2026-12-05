// The synced base is cplieger/ci's; change it there, never here.
import baseConfig from "./eslint.config.base.mjs";

export default [
  ...baseConfig,
  // The gallery's own versions of the elements whose cards do not run on
  // src/ yet, each deleted as its card moves onto src/.
  { ignores: ["gallery/legacy/**"] },
  // chartdata's contract, vendored byte for byte by npm run frames:sync.
  { ignores: ["src/data/frame/contract/**"] },
  // The account route table names every credential-bearing client method;
  // only the credential module may hold it.
  {
    files: ["src/**/*.ts", "gallery/**/*.ts"],
    ignores: ["src/screens/account/credential/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^|/)credential/raw(\\.[jt]s)?$",
              message: "Import ./credential/index.js; raw.ts is the credential module's own.",
            },
          ],
        },
      ],
    },
  },
];
