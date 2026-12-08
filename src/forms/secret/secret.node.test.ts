import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

describe("secret's copyable markup", () => {
  it("ships each of its inputs disabled, so a form sends nothing before the script runs", () => {
    const doc = readFileSync(new URL("../../../docs/forms/secret.md", import.meta.url), "utf8");
    const markup = /```html\n([\s\S]*?)```/.exec(doc)?.[1] ?? "";
    const inputs = markup.match(/<input\b[^>]*>/g) ?? [];
    expect(inputs).toHaveLength(2);
    for (const input of inputs) {
      expect(input).toMatch(/\sdisabled[\s>]/);
    }
    expect(inputs[0]).toMatch(/autocomplete="off"/);
  });
});
