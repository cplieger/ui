import { describe, expect, it } from "vitest";

import { iconNames, ownIconNames } from "../foundations/icons/icons.js";
import { ELEMENTS, ICONS, SEED_PROPERTIES, STYLE_PROPERTIES, SYSTEM_CLASSES } from "./testing.js";

describe("the generated lists", () => {
  it("hold the root class, the layout classes and the documented app properties", () => {
    expect(SYSTEM_CLASSES.has("cp")).toBe(true);
    expect(SYSTEM_CLASSES.has("cp-stack")).toBe(true);
    for (const name of ["--cp-track-at", "--cp-sticky-top", "--cp-list-h", "--cp-qr-size"]) {
      expect(STYLE_PROPERTIES.get(name), name).toBe("app");
    }
    expect(STYLE_PROPERTIES.has("all")).toBe(false);
    expect(ELEMENTS.size).toBe(0);
  });

  it("mark each property ui's own modules write as ui's", () => {
    for (const name of ["--cp-pill-x", "--cp-icon-image", "inset", "position"]) {
      expect(STYLE_PROPERTIES.get(name), name).toBe("ui");
    }
  });

  it("give an app the twelve seeds design-colour.md lists", () => {
    expect([...SEED_PROPERTIES].sort()).toEqual(
      ["accent", "neutral", "brand", "danger", "warning", "success"]
        .flatMap((s) => [`--cp-${s}-h`, `--cp-${s}-c`])
        .sort(),
    );
  });

  it("name every glyph the package ships, Lucide's and its own", () => {
    expect([...ICONS].sort()).toEqual([...iconNames, ...ownIconNames].sort());
  });
});
