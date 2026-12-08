import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

describe("connection-test's guide", () => {
  it("sends its example check with no redirect followed, since the form may hold a key", () => {
    const doc = readFileSync(
      new URL("../../../docs/forms/connection-test.md", import.meta.url),
      "utf8",
    );
    const example = /```ts\n([\s\S]*?)```/.exec(doc)?.[1] ?? "";
    const calls = example.match(/fetch\([\s\S]*?\);/g) ?? [];
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('redirect: "error"');
  });
});
