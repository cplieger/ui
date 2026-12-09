/**
 * read.ts — the one door frame data passes before an element reads it: each
 * frame, count and read checked by the rules chartdata's constructors hold
 * it to, and copied.
 * @module
 */
import { localDay, midnight, withinTime } from "../scale/time.js";
import { ENUM_VALUES } from "./contract/types.gen.js";
import type {
  Count,
  EventsFrame,
  Frame,
  FrameBoxes,
  FrameFlowLink,
  FrameMeter,
  FrameNote,
  FramePoints,
  FrameRef,
  FrameSeries,
  FrameTreeGroup,
  FrameTreePart,
  FrameType,
  Read,
  ReadState,
} from "./frame.js";
import { MAX_CALENDAR_DAYS, MAX_MAGNITUDE, MAX_ROWS, MAX_SUB_ROWS, MAX_VALUES } from "./limits.js";

// A field's name, or what builds it, so the entries of a long list build
// theirs only for an error.
type Field = string | (() => string);

const nameOf = (field: Field): string => (typeof field === "string" ? field : field());

const indexed = (field: string, i: number): string => `${field}[${String(i)}]`;

const place =
  (field: Field, i: number, then = "") =>
  (): string =>
    `${indexed(nameOf(field), i)}${then}`;

type Fail = (message: string, type?: ErrorConstructor) => never;

interface List {
  /** The copy of the entry at `i`, read once. */
  readonly each?: (v: unknown, i: number) => unknown;
  readonly most?: number;
  readonly why?: string;
  /** What the list adds to the values count, from its length alone. */
  readonly charge?: (length: number) => number;
  /** The one length the list may have, and the words for why. */
  readonly per?: readonly [number, string];
}

interface Door {
  /** A copy of array `v`, read by index, each entry through `each`. Its one
   *  length read must be a whole number from 0 to `most`, and `per`'s length
   *  if given; `charge` of it joins the values count before an entry is read. */
  readonly list: (v: unknown, field: Field, options?: List) => unknown[];
  readonly add: (n: number, field: Field) => void;
  /** The values counted so far. */
  readonly count: () => number;
  readonly fail: Fail;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A door whose errors start with `prefix` and whose lists together hold at
 *  most `most` values; one door reads all the frames one element draws. */
export function door(prefix: string, most: number): Door {
  let count = 0;
  const fail: Fail = (message, type = TypeError) => {
    throw new type(`${prefix}: ${message}`);
  };
  const add = (n: number, field: Field): void => {
    count += n;
    if (count > most) {
      fail(
        `${nameOf(field)} must not take the data past ${String(most)} values, its samples, bins, bars, dots, cells, parts, links, refs and notes together`,
        RangeError,
      );
    }
  };
  const list = (v: unknown, field: Field, options: List = {}): unknown[] => {
    if (!Array.isArray(v)) {
      return fail(`${nameOf(field)} must be an array`);
    }
    const {
      each,
      most: limit = most,
      why = "the most values a frame holds",
      charge,
      per,
    } = options;
    // A Proxy over an array may claim any length, NaN included.
    const length: unknown = v.length;
    if (!(
      typeof length === "number" &&
      Number.isInteger(length) &&
      length >= 0 &&
      length <= limit
    )) {
      return fail(
        `${nameOf(field)} must hold at most ${String(limit)} entries, ${why}`,
        RangeError,
      );
    }
    if (per !== undefined && length !== per[0]) {
      fail(`${nameOf(field)} must hold ${String(per[0])} entries, ${per[1]}`);
    }
    if (charge !== undefined) {
      add(charge(length), field);
    }
    const out: unknown[] = [];
    for (let i = 0; i < length; i++) {
      out.push(each === undefined ? v[i] : each(v[i], i));
    }
    return out;
  };
  return { list, add, count: () => count, fail };
}

/** Every frame type, so a type the contract adds fails the type check here. */
export const TYPES = {
  series: true,
  bins: true,
  categories: true,
  boxes: true,
  points: true,
  grid: true,
  calendar: true,
  tree: true,
  flow: true,
  events: true,
  states: true,
  value: true,
} satisfies Record<FrameType, true>;

const isType = (v: unknown): v is FrameType => typeof v === "string" && Object.hasOwn(TYPES, v);

const ALL = (length: number): number => length;

// A series or a row is one value at least, as chartdata charges it.
const ONE_AT_LEAST = (length: number): number => Math.max(1, length);

/** The largest magnitude a value may have, as an error writes it. */
export const MAGNITUDE = String(MAX_MAGNITUDE).replace("e+", "e");

/** `types` quoted and joined as a sentence lists them: "a", "b" or "c". */
export const words = (types: readonly string[]): string => {
  const quoted = types.map((t) => JSON.stringify(t));
  return quoted.length < 2
    ? (quoted[0] ?? "a frame type")
    : `${quoted.slice(0, -1).join(", ")} or ${quoted.at(-1) ?? ""}`;
};

/** The checks every frame's fields share, over door `d`. */
export function checks(d: Door) {
  const { list, fail } = d;
  const record = (v: unknown, field: Field): Record<string, unknown> =>
    isRecord(v) ? v : fail(`${nameOf(field)} must be an object`);
  const string = (v: unknown, field: Field): string =>
    typeof v === "string" ? v : fail(`${nameOf(field)} must be a string`);
  const optional = <T>(v: unknown, read: (v: unknown) => T): T | undefined =>
    v === undefined ? undefined : read(v);
  const boolean = (v: unknown, field: Field): boolean =>
    typeof v === "boolean" ? v : fail(`${nameOf(field)} must be a boolean`);
  const finite = (v: unknown, field: Field): number => {
    if (typeof v !== "number") {
      return fail(`${nameOf(field)} must be a number`);
    }
    if (!Number.isFinite(v)) {
      fail(`${nameOf(field)} must be finite`, RangeError);
    }
    if (Math.abs(v) > MAX_MAGNITUDE) {
      fail(`${nameOf(field)} must lie within ±${MAGNITUDE}`, RangeError);
    }
    return v;
  };
  // chartdata's UnixMilli, whose Range is the integers a number holds exactly.
  const millis = (v: unknown, field: Field): number => {
    if (typeof v !== "number") {
      return fail(`${nameOf(field)} must be a number`);
    }
    if (!Number.isFinite(v)) {
      fail(`${nameOf(field)} must be finite`, RangeError);
    }
    if (!Number.isSafeInteger(v)) {
      fail(`${nameOf(field)} must be whole milliseconds within ±(2^53−1)`, RangeError);
    }
    return v;
  };
  const numbers =
    (field: Field) =>
    (v: unknown, i: number): number =>
      typeof v === "number" && Math.abs(v) <= MAX_MAGNITUDE ? v : finite(v, place(field, i));
  // A value or a gap: null, or NaN from a frame built in TS.
  const gaps =
    (field: Field) =>
    (v: unknown, i: number): number | null => {
      if (
        v === null ||
        (typeof v === "number" && (Math.abs(v) <= MAX_MAGNITUDE || Number.isNaN(v)))
      ) {
        return v;
      }
      return typeof v === "number"
        ? finite(v, place(field, i))
        : fail(`${place(field, i)()} must be a number or null`);
    };
  const ordered = (
    field: Field,
    ties: boolean,
    number: (v: unknown, i: number) => number = numbers(field),
  ) => {
    let before = Number.NEGATIVE_INFINITY;
    return (v: unknown, i: number): number => {
      const n = number(v, i);
      if (ties ? n < before : n <= before) {
        fail(
          `${place(field, i)()} must ${ties ? "never decrease" : "strictly increase"}`,
          RangeError,
        );
      }
      before = n;
      return n;
    };
  };
  // A key no sibling has; empty, as a label value may be, unless `named`.
  const unique = (named: boolean) => {
    const seen = new Set<string>();
    return (v: unknown, field: Field): string => {
      const s = string(v, field);
      if (named && s === "") {
        fail(`${nameOf(field)} must not be empty`, RangeError);
      }
      if (seen.has(s)) {
        fail(`${nameOf(field)} must not repeat ${JSON.stringify(s)}`, RangeError);
      }
      seen.add(s);
      return s;
    };
  };
  const nameList = (v: unknown, field: string, options: List = {}): string[] => {
    const name = unique(true);
    return list(v, field, { ...options, each: (n, i) => name(n, place(field, i)) }) as string[];
  };
  const refs = (v: unknown, field: string): FrameRef[] =>
    list(v, field, {
      charge: ALL,
      each: (r, i) => {
        const o = record(r, place(field, i));
        return {
          key: string(o["key"], place(field, i, ".key")),
          value: finite(o["value"], place(field, i, ".value")),
        };
      },
    }) as FrameRef[];
  const notes = (v: unknown, field: string): FrameNote[] =>
    list(v, field, {
      charge: ALL,
      each: (r, i) => {
        const o = record(r, place(field, i));
        return {
          key: string(o["key"], place(field, i, ".key")),
          at: finite(o["at"], place(field, i, ".at")),
        };
      },
    }) as FrameNote[];
  // A tree part's or a flow link's value: 0 or more, or null for no data.
  const part = (v: unknown, field: Field): number | null => {
    if (v === null || (typeof v === "number" && Number.isNaN(v))) {
      return v;
    }
    if (typeof v !== "number") {
      return fail(`${nameOf(field)} must be a number or null`);
    }
    if (finite(v, field) < 0) {
      fail(`${nameOf(field)} must be 0 or more, a part of the whole`, RangeError);
    }
    return v;
  };
  // Series of a value per entry of a list `n` long, charged as chartdata
  // charges them once that list's `n` is: max(1, n) each.
  const series = (
    v: unknown,
    field: string,
    n: number,
    per: string,
    rows?: List,
  ): FrameSeries[] => {
    const key = unique(false);
    return list(v, field, {
      ...rows,
      charge: (s) => (s === 0 ? 0 : s * Math.max(1, n) - n),
      each: (e, s) => {
        const o = record(e, place(field, s));
        const values = place(field, s, ".values");
        return {
          key: key(o["key"], place(field, s, ".key")),
          values: list(o["values"], values, {
            per: [n, `one per ${per}`],
            each: gaps(values),
          }),
        };
      },
    }) as FrameSeries[];
  };
  return {
    ...d,
    record,
    string,
    optional,
    boolean,
    finite,
    millis,
    numbers,
    gaps,
    ordered,
    unique,
    nameList,
    refs,
    notes,
    part,
    series,
  };
}

type Checks = ReturnType<typeof checks>;

/** The longest array JavaScript holds (ECMA-262 ArrayCreate), for a list
 *  chartdata bounds by no limit. */
const ANY = 2 ** 32 - 1;

/** Instants in UnixMilli at `field`, in order; `ties` lets one repeat. */
const instants = (c: Checks, field: string, ties: boolean) =>
  c.ordered(field, ties, (v, i) => c.millis(v, place(field, i)));

// The span an axis covers: two finite numbers, a low below a high.
function domain(c: Checks, v: unknown, field: string): number[] {
  const ends = c.list(v, field, {
    per: [2, "a low and a high"],
    each: c.numbers(field),
  }) as number[];
  if (!((ends[0] ?? 0) < (ends[1] ?? 0))) {
    c.fail(`${field} must run from a low to a high`, RangeError);
  }
  return ends;
}

// The fields a series and a bins frame share past their x.
function along(c: Checks, o: Record<string, unknown>, f: string) {
  const domainOf = c.optional(o["domain"], (v) => domain(c, v, `${f}.domain`));
  const resets = c.optional(o["resets"], (v) =>
    c.list(v, `${f}.resets`, {
      most: ANY,
      why: "the longest array",
      each: instants(c, `${f}.resets`, false),
    }),
  );
  const open = c.optional(o["open"], (v) => c.boolean(v, `${f}.open`));
  return {
    ...(domainOf === undefined ? {} : { domain: domainOf }),
    ...(resets === undefined ? {} : { resets: resets as number[] }),
    ...(open === undefined ? {} : { open }),
  };
}

function seriesFrame(c: Checks, o: Record<string, unknown>, f: string) {
  const x = c.list(o["x"], `${f}.x`, { charge: ALL, each: c.ordered(`${f}.x`, false) }) as number[];
  return { x, series: c.series(o["series"], `${f}.series`, x.length, "x"), ...along(c, o, f) };
}

function binsFrame(c: Checks, o: Record<string, unknown>, f: string) {
  const axis = o["axis"];
  if (axis !== "time" && axis !== "value") {
    return c.fail(`${f}.axis must be "time" or "value"`);
  }
  const x1 = c.list(o["x1"], `${f}.x1`, {
    charge: ALL,
    each: c.ordered(`${f}.x1`, false),
  }) as number[];
  const x2 = c.list(o["x2"], `${f}.x2`, {
    per: [x1.length, "one per x1"],
    each: c.ordered(`${f}.x2`, true),
  }) as number[];
  x1.forEach((from, i) => {
    if (!((x2[i] ?? 0) > from)) {
      c.fail(`${indexed(`${f}.x2`, i)} must be above its x1, where its bin starts`, RangeError);
    }
  });
  return {
    axis,
    x1,
    x2,
    series: c.series(o["series"], `${f}.series`, x1.length, "bin"),
    ...along(c, o, f),
  };
}

const ROWS = "the most rows a band plot holds";

function categoriesFrame(c: Checks, o: Record<string, unknown>, f: string) {
  const names = c.nameList(o["names"], `${f}.names`, { most: MAX_ROWS, why: ROWS, charge: ALL });
  return {
    names,
    series: c.series(o["series"], `${f}.series`, names.length, "name", {
      most: MAX_ROWS,
      why: `${ROWS}, since a slope draws each series on a line of its own`,
    }),
  };
}

const FIVE = ["low", "q1", "median", "q3", "high"] as const;

const isGap = (v: unknown): boolean => v === null || Number.isNaN(v);

// The chart computes no quartile, so each category's five numbers come as
// sent, all or none, in order, with its outliers beyond them.
function boxesFrame(c: Checks, o: Record<string, unknown>, f: string) {
  const names = c.nameList(o["names"], `${f}.names`, { most: MAX_ROWS, why: ROWS, charge: ALL });
  const n = names.length;
  const key = c.unique(false);
  const series = c.list(o["series"], `${f}.series`, {
    ...(n === 0
      ? {}
      : {
          most: Math.floor(MAX_SUB_ROWS / n),
          why: `a sub-row per series in each of its ${String(n)} names, ${String(MAX_SUB_ROWS)} at most`,
        }),
    charge: (s) => (s === 0 ? 0 : s * Math.max(1, n) - n),
    each: (e, s) => {
      const at = indexed(`${f}.series`, s);
      const one = c.record(e, at);
      const boxes: Record<string, unknown> = { key: key(one["key"], `${at}.key`) };
      for (const field of FIVE) {
        boxes[field] = c.list(one[field], `${at}.${field}`, {
          per: [n, "one per name"],
          each: c.gaps(`${at}.${field}`),
        });
      }
      const outliers = c.optional(one["outliers"], (v) =>
        c.list(v, `${at}.outliers`, {
          per: [n, "a list per name"],
          each: (list, i) =>
            c.list(list, place(`${at}.outliers`, i), {
              charge: ALL,
              each: c.numbers(indexed(`${at}.outliers`, i)),
            }),
        }),
      ) as number[][] | undefined;
      names.forEach((name, i) => {
        checkBox(c, boxes, outliers?.[i] ?? [], at, name, i);
      });
      return outliers === undefined ? boxes : { ...boxes, outliers };
    },
  }) as FrameBoxes[];
  return { names, series };
}

function checkBox(
  c: Checks,
  boxes: Record<string, unknown>,
  outliers: readonly number[],
  at: string,
  name: string,
  i: number,
): void {
  const five = FIVE.map((field) => (boxes[field] as readonly (number | null)[])[i] ?? null);
  const where = `${at} at ${JSON.stringify(name)}`;
  const gaps = five.filter(isGap).length;
  if (gaps === FIVE.length) {
    if (outliers.length > 0) {
      c.fail(`${where} has outliers but no five numbers for them to lie beyond`);
    }
    return;
  }
  if (gaps > 0) {
    c.fail(`${where} must have all five numbers, low, q1, median, q3 and high, or none`);
  }
  const [low = 0, , , , high = 0] = five as number[];
  if (five.some((v, k) => k > 0 && (v ?? 0) < (five[k - 1] ?? 0))) {
    c.fail(`${where} must have low ≤ q1 ≤ median ≤ q3 ≤ high`, RangeError);
  }
  outliers.forEach((v, k) => {
    if (v >= low && v <= high) {
      c.fail(
        `${at}.outliers[${String(i)}][${String(k)}] must lie below low or above high, beyond the whiskers`,
        RangeError,
      );
    }
  });
}

// A point's name tells it apart in the readings and the table, so each is
// unique across the frame.
function pointsFrame(c: Checks, o: Record<string, unknown>, f: string) {
  const u = c.record(o["units"], `${f}.units`);
  const r = c.optional(u["r"], (v) => c.string(v, `${f}.units.r`));
  const units = {
    x: c.string(u["x"], `${f}.units.x`),
    y: c.string(u["y"], `${f}.units.y`),
    ...(r === undefined ? {} : { r }),
  };
  const key = c.unique(false);
  const name = c.unique(true);
  const series = c.list(o["series"], `${f}.series`, {
    each: (e, s) => {
      const at = indexed(`${f}.series`, s);
      const one = c.record(e, at);
      const id = key(one["key"], `${at}.key`);
      const names = c.list(one["names"], `${at}.names`, {
        charge: ONE_AT_LEAST,
        each: (v, i) => name(v, place(`${at}.names`, i)),
      }) as string[];
      const per = [names.length, "one per name"] as const;
      const channel = (field: string): (number | null)[] =>
        c.list(one[field], `${at}.${field}`, { per, each: c.gaps(`${at}.${field}`) }) as (
          number | null
        )[];
      const points: FramePoints = { key: id, names, x: channel("x"), y: channel("y") };
      if (r === undefined) {
        if (one["r"] !== undefined) {
          c.fail(`${at}.r has no place without ${f}.units.r, the unit its sizes are in`);
        }
        return points;
      }
      // chartdata's omitempty drops a group's r when it has no points.
      const sizes = names.length === 0 && one["r"] === undefined ? [] : channel("r");
      sizes.forEach((v, i) => {
        if (v !== null && v < 0) {
          c.fail(`${at}.r[${String(i)}] must be 0 or more, an area`, RangeError);
        }
      });
      return { ...points, r: sizes };
    },
  }) as FramePoints[];
  return { units, series };
}

// A grid axis names its categories or gives its bins' edges, one more than
// its bins; `charge` is what its entries add to the count.
function gridAxis(
  c: Checks,
  v: unknown,
  field: string,
  rows: boolean,
  charge: (entries: number) => number,
): { readonly axis: { names?: string[]; edges?: number[] }; readonly entries: number } {
  const a = c.record(v, field);
  const names = a["names"];
  const edges = a["edges"];
  if ((names === undefined) === (edges === undefined)) {
    c.fail(
      `${field} must hold names or edges${names === undefined ? "" : ", not both"}, its categories' names or its bins' edges`,
    );
  }
  if (names !== undefined) {
    const list = c.nameList(names, `${field}.names`, {
      ...(rows ? { most: MAX_ROWS, why: ROWS } : {}),
      charge,
    });
    if (list.length === 0) {
      c.fail(`${field}.names must hold a name`, RangeError);
    }
    return { axis: { names: list }, entries: list.length };
  }
  const list = c.list(edges, `${field}.edges`, {
    most: (rows ? MAX_ROWS : MAX_VALUES) + 1,
    why: rows
      ? `${ROWS}, a bin each, on one more edge`
      : "a bin per value a frame holds, on one more edge",
    charge: (n) => charge(Math.max(0, n - 1)),
    each: c.ordered(`${field}.edges`, false),
  }) as number[];
  if (list.length < 2) {
    c.fail(`${field}.edges must hold two or more, a bin's low and high edges`, RangeError);
  }
  return { axis: { edges: list }, entries: list.length - 1 };
}

function gridFrame(c: Checks, o: Record<string, unknown>, f: string) {
  const x = gridAxis(c, o["x"], `${f}.x`, false, ALL);
  const columns = x.entries;
  const y = gridAxis(c, o["y"], `${f}.y`, true, (rows) =>
    rows === 0 ? 0 : rows * Math.max(1, columns) - columns,
  );
  const values = c.list(o["values"], `${f}.values`, {
    per: [y.entries, "one row per y entry"],
    each: (row, r) =>
      c.list(row, place(`${f}.values`, r), {
        per: [columns, "one per x entry"],
        each: c.gaps(indexed(`${f}.values`, r)),
      }),
  }) as (number | null)[][];
  return { x: x.axis, y: y.axis, values };
}

// An offset, which a browser takes as a zone, is no IANA name; the rest are
// names time.LoadLocation loads that chartdata's NewCalendarFrame refuses.
const isZoneName = (zone: string): boolean =>
  !(
    /^[+-]/u.test(zone) ||
    ["", "Local", "localtime", "posixrules", "Factory"].includes(zone) ||
    zone.startsWith("posix/") ||
    zone.startsWith("right/")
  );

function calendarFrame(c: Checks, o: Record<string, unknown>, f: string) {
  const zone = c.string(o["zone"], `${f}.zone`);
  if (!isZoneName(zone)) {
    c.fail(`${f}.zone must be an IANA zone name, not ${JSON.stringify(zone)}`, RangeError);
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
  } catch {
    c.fail(
      `${f}.zone must name a time zone the browser knows, not ${JSON.stringify(zone)}`,
      RangeError,
    );
  }
  const start = c.millis(o["start"], `${f}.start`);
  try {
    withinTime(start, `${f}.start`);
  } catch (e) {
    c.fail((e as Error).message, RangeError);
  }
  if (midnight(localDay(start, zone), zone) !== start) {
    c.fail(`${f}.start must be the first instant of a day in ${zone}`, RangeError);
  }
  const values = c.list(o["values"], `${f}.values`, {
    most: MAX_CALENDAR_DAYS,
    why: `the most days ${String(MAX_ROWS)} weeks hold at any week start`,
    charge: ALL,
    each: c.gaps(`${f}.values`),
  }) as (number | null)[];
  const open = c.optional(o["open"], (v) => c.boolean(v, `${f}.open`));
  return { zone, values, start, ...(open === undefined ? {} : { open }) };
}

// A tree's siblings' keys tell them apart in the legend row, the readings and
// the table; two groups may each hold an "Other".
function parts(c: Checks, v: unknown, field: string): FrameTreePart[] {
  const key = c.unique(true);
  return c.list(v, field, {
    charge: ALL,
    each: (e, i) => {
      const one = c.record(e, place(field, i));
      const id = key(one["key"], place(field, i, ".key"));
      return { key: id, value: c.part(one["value"], place(field, i, ".value")) };
    },
  }) as FrameTreePart[];
}

function treeFrame(c: Checks, o: Record<string, unknown>, f: string) {
  const one = o["parts"];
  const two = o["groups"];
  if (one !== undefined && two !== undefined) {
    c.fail(
      `${f}.groups has no place beside ${f}.parts: a tree holds one level of parts or two of groups`,
    );
  }
  if (two === undefined) {
    return one === undefined ? {} : { parts: parts(c, one, `${f}.parts`) };
  }
  const key = c.unique(true);
  const groups = c.list(two, `${f}.groups`, {
    charge: ALL,
    each: (e, i) => {
      const at = indexed(`${f}.groups`, i);
      const group = c.record(e, at);
      const id = key(group["key"], `${at}.key`);
      const children = parts(c, group["children"], `${at}.children`);
      if (children.length === 0) {
        c.fail(`${at}.children must hold a part`, RangeError);
      }
      return { key: id, children };
    },
  }) as FrameTreeGroup[];
  return { groups };
}

function flowFrame(c: Checks, o: Record<string, unknown>, f: string) {
  const stages = c.optional(o["stages"], (v) =>
    c.nameList(v, `${f}.stages`, { most: ANY, why: "the longest array" }),
  );
  if (stages !== undefined && stages.length < 2) {
    c.fail(`${f}.stages must hold two or more, joined stage to stage`, RangeError);
  }
  const field = `${f}.links`;
  const end = (v: unknown, at: Field): string => {
    const s = c.string(v, at);
    if (s === "") {
      c.fail(`${nameOf(at)} must name a node`, RangeError);
    }
    return s;
  };
  const links = c.list(o["links"], field, {
    charge: ALL,
    each: (e, i) => {
      const one = c.record(e, place(field, i));
      const link: FrameFlowLink = {
        from: end(one["from"], place(field, i, ".from")),
        to: end(one["to"], place(field, i, ".to")),
        value: c.part(one["value"], place(field, i, ".value")),
      };
      const stage = one["stage"];
      if (stage !== undefined) {
        link.stage = c.string(stage, place(field, i, ".stage"));
      }
      return link;
    },
  }) as FrameFlowLink[];
  const nodes = c.optional(o["nodes"], (v) => {
    const key = c.unique(true);
    return c.list(v, `${f}.nodes`, {
      charge: ALL,
      each: (e, i) => ({
        key: key(c.record(e, place(`${f}.nodes`, i))["key"], place(`${f}.nodes`, i, ".key")),
      }),
    }) as { key: string }[];
  });
  if (nodes !== undefined) {
    listed(c, f, nodes, links);
  }
  const joined = new Set<string>();
  const order = new Map<string, number>(stages?.map((s, k) => [s, k]));
  links.forEach((link, i) => {
    const stage = linkStage(c, f, place(field, i), link, stages, order);
    const join = JSON.stringify([link.from, link.to, stage]);
    if (joined.has(join)) {
      c.fail(
        `${indexed(field, i)} must not join ${JSON.stringify(link.from)} to ${JSON.stringify(link.to)} again`,
        RangeError,
      );
    }
    joined.add(join);
  });
  if (stages === undefined) {
    acyclic(c, f, links);
  }
  return {
    ...(nodes === undefined ? {} : { nodes }),
    ...(stages === undefined ? {} : { stages }),
    links,
  };
}

// Nodes, when given, list every node a link names and only those.
function listed(
  c: Checks,
  f: string,
  nodes: readonly { key: string }[],
  links: readonly FrameFlowLink[],
): void {
  const named = new Map(nodes.map((n) => [n.key, false]));
  links.forEach((link, i) => {
    for (const side of ["from", "to"] as const) {
      if (!named.has(link[side])) {
        c.fail(
          `${indexed(`${f}.links`, i)}.${side} must name a node ${f}.nodes lists, not ${JSON.stringify(link[side])}`,
          RangeError,
        );
      }
      named.set(link[side], true);
    }
  });
  nodes.forEach((n, i) => {
    if (named.get(n.key) !== true) {
      c.fail(
        `${indexed(`${f}.nodes`, i)} must be a node a link names, not ${JSON.stringify(n.key)}`,
        RangeError,
      );
    }
  });
}

// The stage a link leaves: the first with two stages and none named, none
// in a Sankey diagram, whose nodes are columns of their own.
function linkStage(
  c: Checks,
  f: string,
  at: () => string,
  link: FrameFlowLink,
  stages: readonly string[] | undefined,
  order: ReadonlyMap<string, number>,
): string {
  const { stage } = link;
  if (stages === undefined) {
    if (stage !== undefined) {
      c.fail(`${at()}.stage has no place without ${f}.stages`);
    }
    if (link.from === link.to) {
      c.fail(
        `${at()} must join two nodes, since a node joined to itself has no column`,
        RangeError,
      );
    }
    return "";
  }
  if (stage === undefined || stage === "") {
    if (stages.length === 2) {
      return stages[0] ?? "";
    }
    return c.fail(
      `${at()}.stage must name the stage it leaves, with three stages or more`,
      RangeError,
    );
  }
  const k = order.get(stage) ?? -1;
  if (k < 0) {
    c.fail(
      `${at()}.stage must name a stage ${f}.stages lists, not ${JSON.stringify(stage)}`,
      RangeError,
    );
  }
  if (k === stages.length - 1) {
    c.fail(`${at()}.stage must not be the last stage, which has no next`, RangeError);
  }
  return stage;
}

// Kahn's sort leaves the nodes on or after a loop unsorted.
function acyclic(c: Checks, f: string, links: readonly FrameFlowLink[]): void {
  const next = new Map<string, string[]>();
  const incoming = new Map<string, number>();
  for (const { from, to } of links) {
    const out = next.get(from);
    if (out === undefined) {
      next.set(from, [to]);
    } else {
      out.push(to);
    }
    incoming.set(to, (incoming.get(to) ?? 0) + 1);
    incoming.set(from, incoming.get(from) ?? 0);
  }
  const ready = [...incoming].filter(([, k]) => k === 0).map(([n]) => n);
  let sorted = 0;
  for (let n = ready.pop(); n !== undefined; n = ready.pop()) {
    sorted++;
    for (const m of next.get(n) ?? []) {
      const k = (incoming.get(m) ?? 0) - 1;
      incoming.set(m, k);
      if (k === 0) {
        ready.push(m);
      }
    }
  }
  if (sorted < incoming.size) {
    c.fail(`${f}.links must not lead from a node back to it, a loop with no column`, RangeError);
  }
}

function eventsFrame(c: Checks, o: Record<string, unknown>, f: string) {
  const key = c.unique(false);
  const rows = c.list(o["rows"], `${f}.rows`, {
    most: MAX_ROWS,
    why: "the most rows a strip holds",
    each: (e, r) => {
      const at = indexed(`${f}.rows`, r);
      const row = c.record(e, at);
      return {
        key: key(row["key"], `${at}.key`),
        at: c.list(row["at"], `${at}.at`, {
          charge: ONE_AT_LEAST,
          each: instants(c, `${at}.at`, true),
        }),
      };
    },
  }) as EventsFrame["rows"];
  return { rows };
}

function statesFrame(c: Checks, o: Record<string, unknown>, f: string) {
  const keys = c.list(o["keys"], `${f}.keys`, {
    charge: ALL,
    // chartdata's NewStatesFrame writes an empty key as the gap it means.
    each: (v, i) =>
      v === null || v === ""
        ? null
        : typeof v === "string"
          ? v
          : c.fail(`${indexed(`${f}.keys`, i)} must be a string or null`),
  }) as (string | null)[];
  const at = c.list(o["at"], `${f}.at`, {
    per: [keys.length, "one per key"],
    each: instants(c, `${f}.at`, false),
  }) as number[];
  return { keys, at };
}

const BOUNDS = ["low", "high", "optimum"] as const;

function valueFrame(c: Checks, o: Record<string, unknown>, f: string) {
  const key = c.unique(false);
  const field = `${f}.meters`;
  const meters = c.list(o["meters"], field, {
    charge: ALL,
    each: (e, i) => {
      const one = c.record(e, place(field, i));
      const id = key(one["key"], place(field, i, ".key"));
      const min = c.finite(one["min"], place(field, i, ".min"));
      const max = c.finite(one["max"], place(field, i, ".max"));
      if (!(min < max)) {
        c.fail(`${indexed(field, i)} must have min below max`, RangeError);
      }
      const inside = (v: unknown, name: string): number => {
        const n = c.finite(v, place(field, i, `.${name}`));
        if (n < min || n > max) {
          c.fail(`${indexed(field, i)}.${name} must lie from min to max`, RangeError);
        }
        return n;
      };
      const meter: FrameMeter = { key: id, value: inside(one["value"], "value"), min, max };
      for (const name of BOUNDS) {
        const v = one[name];
        if (v !== undefined) {
          meter[name] = inside(v, name);
        }
      }
      if (meter.low !== undefined && meter.high !== undefined && meter.low > meter.high) {
        c.fail(`${indexed(field, i)} must have low at or below high`, RangeError);
      }
      return meter;
    },
  }) as FrameMeter[];
  return { meters };
}

// chartdata's MaxReasonBytes.
const MAX_REASON = 64;

const CODE = /^[a-z0-9_]*$/u;

// Any length of year matches, so a year past 9999 is refused as out of range.
const INSTANT = /^(\d+)-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(\.\d+)?(?:Z|([+-])(\d\d):(\d\d))$/u;

// Go's zero time.Time, 0001-01-01T00:00:00Z, in Unix ms.
const ZERO_TIME = -62_135_596_800_000;

const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const daysIn = (year: number, month: number): number =>
  (DAYS[month - 1] ?? 0) +
  (month === 2 && year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 1 : 0);

// An instant as time.Time's JSON writes it, or null before the first whole read.
function instant(c: Checks, v: unknown, field: string): string | null {
  if (v === null) {
    return null;
  }
  const s = typeof v === "string" ? v : "";
  const m = INSTANT.exec(s);
  if (m === null) {
    return c.fail(`${field} must be an RFC 3339 instant or null`);
  }
  const year = m[1] ?? "";
  const n = (i: number): number => Number(m[i] ?? 0);
  if (!(
    year.length === 4 &&
    n(2) >= 1 &&
    n(2) <= 12 &&
    n(3) >= 1 &&
    n(3) <= daysIn(Number(year), n(2)) &&
    n(4) <= 23 &&
    n(5) <= 59 &&
    n(6) <= 59 &&
    n(9) <= 23 &&
    n(10) <= 59
  )) {
    c.fail(
      `${field} must be an instant RFC 3339 can write: a date and time in a year from 0 to 9999, a zone offset under 24 hours`,
      RangeError,
    );
  }
  // time.Time keeps nine fraction digits and drops the rest.
  if (instantMs(s) === ZERO_TIME && !/[1-9]/u.test((m[7] ?? "").slice(1, 10))) {
    c.fail(
      `${field} must not be the zero time, which chartdata reads as none: send null`,
      RangeError,
    );
  }
  return s;
}

/** The Unix ms of `s`, an `as_of` readFrame, readRead or readCount passed,
 *  its fraction cut to the millisecond. */
export function instantMs(s: string): number {
  const m = INSTANT.exec(s) ?? [];
  const n = (i: number): number => Number(m[i] ?? 0);
  // Days since 1970-01-01 of the proleptic Gregorian date, after
  // https://howardhinnant.github.io/date_algorithms.html#days_from_civil.
  const year = n(1) - (n(2) <= 2 ? 1 : 0);
  const era = Math.floor(year / 400);
  const yoe = year - era * 400;
  const doy = Math.floor((153 * ((n(2) + 9) % 12) + 2) / 5) + n(3) - 1;
  const days = era * 146_097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  const seconds = (days - 719_468) * 86_400 + n(4) * 3_600 + n(5) * 60 + n(6);
  const offset = (m[8] === "-" ? -1 : 1) * (n(9) * 3_600 + n(10) * 60);
  return (seconds - offset) * 1_000 + Number((m[7] ?? ".").slice(1, 4).padEnd(3, "0"));
}

// Rule read's checks on a frame's read, a Read and a Count alike.
function readOf(
  c: Checks,
  o: Record<string, unknown>,
  f: string,
  states: readonly ReadState[],
): Read {
  const state = o["state"];
  if (!(typeof state === "string" && (states as readonly string[]).includes(state))) {
    return c.fail(
      `${f}.state must be ${words(states)}${typeof state === "string" ? `, not ${JSON.stringify(state)}` : ""}`,
    );
  }
  const reason = c.optional(o["reason"], (v) => c.string(v, `${f}.reason`));
  if (reason !== undefined && reason !== "") {
    if (state === "complete") {
      c.fail(`${f}.reason has no place on a complete read`);
    }
    if (!CODE.test(reason)) {
      c.fail(`${f}.reason must be a code of a-z, 0-9 and _`, RangeError);
    }
    if (reason.length > MAX_REASON) {
      c.fail(`${f}.reason must hold at most ${String(MAX_REASON)} bytes`, RangeError);
    }
  }
  return {
    state: state as ReadState,
    as_of: instant(c, o["as_of"], `${f}.as_of`),
    ...(reason === undefined ? {} : { reason }),
  };
}

// A frame's read is absent when the read was whole, so it never names complete.
const NOT_WHOLE = ENUM_VALUES.ReadState.filter((s) => s !== "complete");

/** A copy of chartdata's `Read` `v`, checked by rule read; throws a
 *  `TypeError` or `RangeError` `readRead: read.<field> …` naming the first
 *  field that breaks it. */
export function readRead(v: unknown): Read {
  const c = checks(door("readRead", 0));
  const read = readOf(c, c.record(v, "read"), "read", ENUM_VALUES.ReadState);
  if (read.state === "complete" && read.as_of === null) {
    c.fail("read.as_of must be set on a complete read", RangeError);
  }
  return read;
}

/** A copy of chartdata's `Count` `v`, checked by rule read; throws a
 *  `TypeError` or `RangeError` `readCount: count.<field> …` naming the first
 *  field that breaks it. */
export function readCount(v: unknown): Count {
  const c = checks(door("readCount", 0));
  const o = c.record(v, "count");
  const read = readOf(c, o, "count", ENUM_VALUES.ReadState);
  if (read.state === "complete" && read.as_of === null) {
    c.fail("count.as_of must be set on a complete count", RangeError);
  }
  const given = o["value"];
  const value =
    given === null
      ? null
      : typeof given === "number"
        ? c.finite(given, "count.value")
        : c.fail("count.value must be a number or null");
  if (value === null && read.as_of !== null) {
    c.fail("count.value must hold the last whole read's value when as_of is set", RangeError);
  }
  if (value !== null && read.as_of === null) {
    c.fail("count.value must be null before the first whole read, when as_of is", RangeError);
  }
  return { value, ...read };
}

const DATA: Readonly<
  Record<FrameType, (c: Checks, o: Record<string, unknown>, f: string) => object>
> = {
  series: seriesFrame,
  bins: binsFrame,
  categories: categoriesFrame,
  boxes: boxesFrame,
  points: pointsFrame,
  grid: gridFrame,
  calendar: calendarFrame,
  tree: treeFrame,
  flow: flowFrame,
  events: eventsFrame,
  states: statesFrame,
  value: valueFrame,
};

// The frames whose values carry no one unit.
const NO_UNIT = new Set<FrameType>(["points", "events", "states"]);

/** A copy of frame `v`, of one of `types`, holding only the fields the
 *  contract names, each checked as chartdata's constructors check it and every list
 *  charged to `d` before it is read; throws a `TypeError` or `RangeError`
 *  naming the first field under `field` that breaks a rule. */
export function readFrame(v: unknown, field: string, d: Door, types: readonly FrameType[]): Frame {
  const c = checks(d);
  const o = c.record(v, field);
  const type = o["type"];
  if (!(isType(type) && types.includes(type))) {
    return c.fail(
      `${field}.type must be ${words(types)}${typeof type === "string" ? `, not ${JSON.stringify(type)}` : ""}`,
    );
  }
  const name = c.string(o["name"], `${field}.name`);
  if (name === "") {
    c.fail(`${field}.name must not be empty, the name of the declaration it draws`, RangeError);
  }
  const unit = NO_UNIT.has(type) ? {} : { unit: c.string(o["unit"], `${field}.unit`) };
  const data = DATA[type](c, o, field);
  const refs = c.optional(o["refs"], (r) => c.refs(r, `${field}.refs`));
  const notes = c.optional(o["notes"], (n) => c.notes(n, `${field}.notes`));
  const read = c.optional(o["read"], (r) =>
    readOf(c, c.record(r, `${field}.read`), `${field}.read`, NOT_WHOLE),
  );
  return {
    type,
    name,
    ...unit,
    ...data,
    ...(refs === undefined ? {} : { refs }),
    ...(notes === undefined ? {} : { notes }),
    ...(read === undefined ? {} : { read }),
  } as Frame;
}
