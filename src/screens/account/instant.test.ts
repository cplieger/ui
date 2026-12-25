import { parseInstant } from "@cplieger/httpwire";
import { describe, expect, it } from "vitest";

import { time } from "./dom.js";

describe("time", () => {
  it("formats a nine-digit fraction as its instant, with a datetime HTML accepts", () => {
    const t = time("2026-11-14T09:00:00.123456789+02:00", { dateStyle: "medium" });
    expect(t).toBeInstanceOf(HTMLTimeElement);
    expect((t as HTMLTimeElement).dateTime).toBe("2026-11-14T07:00:00.123Z");
    expect(t.textContent).toBe(
      new Date(Date.UTC(2026, 10, 14, 7, 0, 0, 123))
        .toLocaleString(undefined, { dateStyle: "medium" })
        .replace(/\s/g, "\u00a0"),
    );
  });

  it.each([
    ["0001-01-01T00:00:00+01:00", "0001-01-01T00:00:00.000+01:00"],
    ["9999-12-31T23:00:00.123456789-05:00", "9999-12-31T23:00:00.123-05:00"],
  ])("keeps the offset of %j, whose UTC year HTML cannot spell", (text, spelling) => {
    const t = time(text, { dateStyle: "medium" });
    expect(t).toBeInstanceOf(HTMLTimeElement);
    expect((t as HTMLTimeElement).dateTime).toBe(spelling);
    expect(Date.parse(spelling)).toBe(parseInstant(text));
  });

  it.each([
    ["0000-12-31T23:30:00Z", "0001-01-01T00:00:00.000+00:30"],
    ["0001-01-01T00:30:00.000+01:00", "0001-01-01T00:30:00.000+01:00"],
    ["0000-12-31T23:30:00+01:00", "0001-01-01T00:00:00.000+01:30"],
    ["0000-12-31T00:01:00Z", "0001-01-01T00:00:00.000+23:59"],
    ["0000-12-31T23:59:59.9999Z", "0001-01-01T00:00:59.999+00:01"],
  ])("spells %j, in UTC year 0, with an offset that reaches year 1", (text, spelling) => {
    const t = time(text, { dateStyle: "medium" });
    expect(t).toBeInstanceOf(HTMLTimeElement);
    expect((t as HTMLTimeElement).dateTime).toBe(spelling);
    expect(Date.parse(spelling)).toBe(parseInstant(text));
  });

  it("writes plain text for an instant in year 0 that an offset of 23:59 leaves in year 0", () => {
    expect(time("0000-12-31T00:00:59.999Z", { dateStyle: "medium" })).not.toBeInstanceOf(
      HTMLTimeElement,
    );
  });

  it("writes plain text for an instant in year 0, which HTML has no spelling for", () => {
    const t = time("0000-06-01T00:00:00Z", { dateStyle: "medium" });
    expect(t).not.toBeInstanceOf(HTMLTimeElement);
    expect(t.textContent).toBe(
      new Date(parseInstant("0000-06-01T00:00:00Z"))
        .toLocaleString(undefined, { dateStyle: "medium" })
        .replace(/\s/g, "\u00a0"),
    );
  });
});
