import { readFileSync } from "node:fs";

import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";

import { describeRead } from "./describe.js";
import { applyEvent, type SeriesFrame } from "./frame.js";
import { readCount } from "./read.js";

// frame.md's examples, run as written: the block holding `marker`, its
// imports dropped and its free names given by `scope`.
async function runExample(marker: string, scope: Record<string, unknown>): Promise<void> {
  const page = readFileSync(new URL("../../../docs/data/frame.md", import.meta.url), "utf8");
  const block = [...page.matchAll(/```ts\n([\s\S]*?)```/gu)]
    .map((m) => m[1] ?? "")
    .find((code) => code.includes(marker));
  if (block === undefined) {
    throw new Error(`frame.md holds no example with ${marker}`);
  }
  const js = ts.transpileModule(block.replaceAll(/^import .*$/gmu, ""), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const AsyncFunction = Object.getPrototypeOf(async () => undefined).constructor as new (
    ...args: string[]
  ) => (...values: unknown[]) => Promise<void>;
  await new AsyncFunction(...Object.keys(scope), js)(...Object.values(scope));
}

const series = (read?: SeriesFrame["read"]): SeriesFrame => ({
  type: "series",
  name: "waits",
  unit: "seconds",
  x: [1000],
  series: [{ key: "p95", values: [3] }],
  ...(read === undefined ? {} : { read }),
});

describe("frame.md's live-update example", () => {
  it("applies only its own chart's events, so another chart's set leaves it", async () => {
    let handler: ((e: { data: string }) => void) | undefined;
    const drawn: SeriesFrame[] = [];
    await runExample("applyEvent(drawn", {
      figure: {},
      page: {},
      fetch: () => Promise.resolve({ json: () => Promise.resolve(series()) }),
      source: {
        addEventListener: (_: string, h: (e: { data: string }) => void) => {
          handler = h;
        },
      },
      applyEvent,
      renderChart: () => ({
        update: (spec: { data: SeriesFrame }) => drawn.push(spec.data),
      }),
    });
    const set = (key: string, values: number[]) =>
      JSON.stringify({
        key,
        kind: "set",
        series: { ...series(), x: [2000], series: [{ key: "p95", values }] },
      });
    handler?.({ data: set("posts", [99]) });
    expect(drawn).toEqual([]);
    handler?.({ data: set("waits", [4]) });
    expect(drawn.map((f) => f.series[0]?.values)).toEqual([[4]]);
  });
});

describe("frame.md's count tile example", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  const tile = () => ({
    value: { hidden: false },
    number: { textContent: "" },
    kept: { hidden: true, textContent: "", dataset: {} as Record<string, string> },
  });
  const said: string[] = [];
  const refresh = (parts: ReturnType<typeof tile>, open: unknown) =>
    runExample("readCount(row.open)", {
      ...parts,
      row: { open },
      readCount,
      describeRead,
      announce: (text: string) => said.push(text),
    });

  it("clears the partial line once the read is complete, and says each change after the first fill once", async () => {
    // The line has the year of a moment in another one.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-20T09:00:00Z") });
    said.length = 0;
    const parts = tile();
    const asOf = "2026-11-18T14:05:00Z";
    await refresh(parts, { value: 412, state: "partial", as_of: asOf });
    expect(parts.kept).toMatchObject({
      hidden: false,
      textContent: "Partial read, last complete read at 18\u00A0Nov,\u00A014:05",
    });
    await refresh(parts, { value: 412, state: "partial", as_of: asOf });
    expect(said).toEqual([]);
    await refresh(parts, { value: 420, state: "complete", as_of: "2026-11-18T14:10:00Z" });
    expect(parts.kept).toMatchObject({ hidden: true, textContent: "" });
    expect(parts.number.textContent).toBe("420");
    await refresh(parts, { value: 420, state: "partial", as_of: "2026-11-18T14:10:00Z" });
    expect(said).toEqual([
      "Read complete",
      "Partial read, last complete read at 18\u00A0Nov,\u00A014:10",
    ]);
  });

  it("hides the value part before the first whole read and shows a 0 after it", async () => {
    const parts = tile();
    await refresh(parts, { value: null, state: "unread", as_of: null });
    expect(parts.value.hidden).toBe(true);
    expect(parts.kept.textContent).toBe("Not read yet");
    await refresh(parts, { value: 0, state: "complete", as_of: "2026-11-18T14:10:00Z" });
    expect([parts.value.hidden, parts.number.textContent]).toEqual([false, "0"]);
  });
});
