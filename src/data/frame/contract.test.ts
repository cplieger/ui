import { describe, expect, it } from "vitest";

import { applyEvent } from "./apply.js";
import type { Frame, FrameType } from "./frame.js";
import { MAX_VALUES } from "./limits.js";
import { door, readCount, readFrame, readRead, TYPES } from "./read.js";

// Vite's import.meta.glob, which vitest resolves when it serves the file.
type Glob = (
  pattern: string,
  options: { eager: true; import: "default" },
) => Record<string, unknown>;

// The contract's fixtures as the browser loads them, so each engine reads
// every one; the node suites hold each fixture's own expectations.
const FIXTURES = Object.entries(
  (import.meta as ImportMeta & { readonly glob: Glob }).glob("./contract/fixtures/*.json", {
    eager: true,
    import: "default",
  }),
)
  .map(([path, v]) => [path.slice(path.lastIndexOf("/") + 1), v] as const)
  .sort(([a], [b]) => a.localeCompare(b));

const named = (prefix: string) => FIXTURES.filter(([f]) => f.startsWith(prefix));

const ALL = Object.keys(TYPES) as FrameType[];
const read = (v: unknown): Frame => readFrame(v, "data", door("test", MAX_VALUES), ALL);

function refusal(f: () => unknown): Error {
  try {
    f();
  } catch (e) {
    return e as Error;
  }
  throw new Error("read the fixture");
}

const frame = (name: string): Frame =>
  read(FIXTURES.find(([f]) => f === `frame-${name}.json`)?.[1]);

describe("chartdata's contract fixtures in this engine", () => {
  it("loads every fixture the contract ships", () => {
    expect(FIXTURES).toHaveLength(56);
  });

  it.each(named("frame-"))("reads %s to an equal copy", (_, given) => {
    const copy = read(given);
    expect(copy).toStrictEqual(given);
    expect(copy).not.toBe(given);
  });

  it.each(named("count-"))("reads %s to an equal copy", (_, given) => {
    expect(readCount(given)).toStrictEqual(given);
  });

  it.each(named("read-"))("reads %s to an equal copy", (_, given) => {
    expect(readRead(given)).toStrictEqual(given);
  });

  it.each(named("event-"))("applies %s to a frame it reads again unchanged", (name, given) => {
    const drawn = frame(name.includes("-bin") ? "bins" : "series");
    const o = given as Record<string, unknown>;
    const sent = ALL.find((t) => o[t] !== undefined);
    const next = applyEvent(sent === undefined ? drawn : read(o[sent]), given);
    expect(read(next)).toStrictEqual(next);
  });

  // A frame refusal's field is chartdata's builder argument, which the node
  // suite maps to the wire field; a read's field is the wire field itself.
  const reader = (o: Record<string, unknown>): readonly [() => unknown, string] =>
    o["frame"] !== undefined
      ? [() => read(o["frame"]), "test: data."]
      : o["count"] !== undefined
        ? [() => readCount(o["count"]), `readCount: count.${String(o["field"])}`]
        : [() => readRead(o["read"]), `readRead: read.${String(o["field"])}`];

  it.each(named("refusal-"))("refuses %s by the reader its envelope names", (_, given) => {
    const o = given as Record<string, unknown>;
    const [run, prefix] = reader(o);
    const e = refusal(run);
    expect([TypeError, RangeError]).toContain(e.constructor);
    expect(e.message.startsWith(prefix), e.message).toBe(true);
  });

  const SENT = named("refusal-").filter(([, v]) => Object.hasOwn(v as object, "frame"));

  it.each(SENT)("refuses a set of %s under the event", (_, given) => {
    const sent = (given as { readonly frame: { readonly type: FrameType } }).frame;
    const e = refusal(() =>
      applyEvent(frame(sent.type), { kind: "set", key: "k", [sent.type]: sent }),
    );
    expect([TypeError, RangeError]).toContain(e.constructor);
    expect(e.message.startsWith(`applyEvent: event.${sent.type}.`), e.message).toBe(true);
  });
});
