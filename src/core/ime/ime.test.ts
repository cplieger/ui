import { describe, expect, it } from "vitest";

import { isImeKey } from "./ime.js";
import { imeKey } from "./test-helpers/sequence.js";

describe("isImeKey", () => {
  it("marks every keydown of WebKit's composing sequence, the key after compositionend too", () => {
    const field = document.createElement("input");
    document.body.append(field);
    const seen: boolean[] = [];
    field.addEventListener("keydown", (e) => seen.push(isImeKey(e)));
    imeKey(field, "Enter");
    field.remove();
    expect(seen).toEqual([true, true]);
  });

  it("leaves a key no input method sent alone", () => {
    for (const init of [
      { key: "Enter" },
      { key: "Enter", keyCode: 13 },
      { key: "a", keyCode: 65 },
    ]) {
      expect(isImeKey(new KeyboardEvent("keydown", init))).toBe(false);
    }
  });
});
