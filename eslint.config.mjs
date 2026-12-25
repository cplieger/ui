// The synced base is cplieger/ci's; change it there, never here.
import tseslint from "typescript-eslint";

import baseConfig from "./eslint.config.base.mjs";

const DOM_CLASS =
  "/^(Node|Element|Document|DocumentFragment|DocumentType|ShadowRoot|Attr|Text|CDATASection|Comment|ProcessingInstruction|CharacterData|EventTarget|(HTML|SVG|MathML)\\w*Element|\\w*Event|(CSS)?Animation|CSSTransition|KeyframeEffect|(Abstract|Static)?Range|Selection|(VTT|TextTrack)Cue|TextTrack|MediaStream|NodeList|HTMLCollection|DOMRect(ReadOnly)?|File|Blob|Window)$/";
const REALM = "Use the check in src/core/realm/realm.ts, which holds in a frame's realm too.";

export default [
  ...baseConfig,
  // chartdata's contract, vendored byte for byte by npm run frames:sync.
  { ignores: ["src/data/frame/contract/**"] },
  // Written by npm run system:sync, esbuild's output byte for byte.
  { ignores: ["bin/**"] },
  // Written from the trial app before its scenes.
  { ignores: ["pages/trial/web/*/api.gen.ts"] },
  // Node's types would reach every browser module through tsconfig.json, so
  // the command is checked under tsconfig.test.json, which carries them.
  {
    files: ["src/foundations/colour/shell-colours.cli.ts"],
    languageOptions: { parserOptions: { projectService: false, project: "./tsconfig.test.json" } },
  },
  // A DOM class answers instanceof only for an object of this window, so a
  // node or event of a same-origin frame fails it; src/core/realm/realm.ts
  // reads the object itself.
  {
    files: ["src/**/*.ts"],
    ignores: ["**/*.test.ts", "**/test-helpers/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: `BinaryExpression[operator='instanceof'][right.name=${DOM_CLASS}]`,
          message: REALM,
        },
        {
          selector: `BinaryExpression[operator='instanceof'][right.property.name=${DOM_CLASS}]`,
          message: REALM,
        },
      ],
    },
  },
  // The gallery suite the three gallery.<engine>.node.test.ts files run,
  // linted as those test files are.
  { files: ["gallery/test-helpers/**"], ...tseslint.configs.disableTypeChecked },
  // The scenes the three *.scene.test.ts files play, linted as those are; what
  // they read inside a page has no types there.
  { files: ["pages/scenes/**", "pages/trial/**"], ...tseslint.configs.disableTypeChecked },
];
