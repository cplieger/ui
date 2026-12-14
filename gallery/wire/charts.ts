/**
 * charts.ts — the gallery wiring for the Charts page: grelot's four
 * statistics drawn by the library's chart from seeded data, the other time
 * series, bars and dots by category, slope and scatter charts, heatmaps and
 * box plots, pies and treemaps, small multiples, their loading, empty and
 * error states, and phone-width frames.
 */

import { renderChart, type Chart, type ChartSpec } from "@cplieger/ui/chart";
import type { BoxesFrame, CategoriesFrame, FrameBoxes, SeriesFrame } from "@cplieger/ui/frame";

const S = 1_000;
const MIN = 60 * S;
const HR = 60 * MIN;

// A fixed moment in the page's own time zone, so every capture draws the
// same charts: the ranges end at 2:00 PM and the data at 1:52 PM.
const END = new Date(2026, 10, 11, 14, 0).getTime();
const NOW = END - 8 * MIN;

// Mulberry32: a seeded generator, the same numbers in every engine.
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

// How busy the agents are at an instant, from 0.12 at night to 1 at noon.
function busy(t: number): number {
  const d = new Date(t);
  const h = d.getHours() + d.getMinutes() / 60;
  return h < 6 || h > 18 ? 0.12 : 0.12 + 0.88 * Math.sin((Math.PI * (h - 6)) / 12);
}

const KINDS = [
  ["Announce", 0.38],
  ["Path", 0.31],
  ["Direct", 0.2],
  ["Cards", 0.11],
] as const;

interface Posts {
  readonly start: number;
  readonly starts: readonly number[];
  readonly ends: readonly number[];
  readonly counts: readonly number[][];
}

// 15-minute buckets over 6 hours, 1-hour ones over longer ranges, the last
// counted only up to now.
function postCounts(hours: number, size = hours <= 6 ? 15 * MIN : HR, quiet = false): Posts {
  const peak = size === HR ? 46 : 14;
  const start = END - hours * HR;
  const starts = Array.from({ length: (hours * HR) / size }, (_, i) => start + i * size);
  const rand = random(hours);
  const counts = KINDS.map(([, share]) =>
    starts.map((t) => {
      const filled = Math.min(1, (NOW - t) / size);
      return quiet ? 0 : Math.round(peak * share * busy(t + size / 2) * filled * (0.5 + rand()));
    }),
  );
  return { start, starts, ends: starts.map((t) => t + size), counts };
}

interface Drawn {
  readonly arrange?: "stack" | "group" | "share";
  readonly select?: "segment";
  readonly kinds?: number;
}

// A thread kind's key on the wire, the label value the server counts by.
const kindKey = (name: string): string => name.toLowerCase();

const kindKeys = (kinds: number) =>
  KINDS.slice(0, kinds).map(([name], i) => ({
    key: kindKey(name),
    name,
    slot: (i + 1) as 1 | 2 | 3 | 4,
  }));

function posts({ start, starts, ends, counts }: Posts, drawn: Drawn = {}): ChartSpec {
  const { kinds = KINDS.length, ...rect } = drawn;
  return {
    data: {
      type: "bins",
      name: "posts",
      unit: "count",
      axis: "time",
      x1: [...starts],
      x2: [...ends],
      domain: [start, END],
      open: true,
      series: KINDS.slice(0, kinds).map(([name], i) => ({
        key: kindKey(name),
        values: [...(counts[i] ?? [])],
      })),
    },
    mark: { mark: "rect", ...rect, keys: kindKeys(kinds) },
    y: { label: "Posts", unit: { one: "post", other: "posts" } },
    empty: "No posts in this range.",
  };
}

// chartdata's duration ladder in seconds, up to its 3-day edge.
const LADDER = [
  0, 1, 2, 5, 10, 30, 60, 120, 300, 600, 1_800, 3_600, 7_200, 21_600, 43_200, 86_400, 259_200,
];

// Reads binned as the server bins them, on the duration ladder: each bin
// [edge, next edge), the last closed. The delays are log-normal round a
// 42-second median, with 18 minutes at the 95th percentile.
function reads(n: number, seed: number): ChartSpec {
  const rand = random(seed);
  const edges = LADDER;
  const last = edges[edges.length - 1] ?? 0;
  const delays: number[] = [];
  while (delays.length < n) {
    const z = Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
    const seconds = Math.round(42 * S * Math.exp(1.974 * z)) / S;
    if (seconds <= last) {
      delays.push(seconds);
    }
  }
  delays.sort((a, b) => a - b);
  const counts = edges.slice(1).map(() => 0);
  for (const d of delays) {
    const above = edges.findIndex((e) => e > d);
    const bin = above === -1 ? counts.length - 1 : above - 1;
    counts[bin] = (counts[bin] ?? 0) + 1;
  }
  const rank = (q: number): number => delays[Math.ceil(q * delays.length) - 1] ?? 0;
  return {
    data: {
      type: "bins",
      name: "read_delay_seconds",
      unit: "seconds",
      axis: "value",
      x1: edges.slice(0, -1),
      x2: edges.slice(1),
      series: [{ key: "reads", values: counts }],
      refs: [
        { key: "median", value: rank(0.5) },
        { key: "p95", value: rank(0.95) },
      ],
    },
    mark: { mark: "rect", keys: [{ key: "reads", name: "Reads" }] },
    x: { type: "log", label: "Time from post to read", domain: [1, last] },
    y: { label: "Reads", unit: { one: "read", other: "reads" } },
    refs: [
      { key: "median", label: "Median" },
      { key: "p95", label: "95th percentile" },
    ],
    summary: (s) => `${s} 38 still unread.`,
    empty: "No reads in this range.",
  };
}

const READS = new Map([
  [6, 1_204],
  [24, 4_113],
  [72, 10_390],
]);

// Each agent's rate of starting a session; the last eight never post.
const AGENTS = [
  ["lead-ui", 1],
  ["codex-review", 0.8],
  ["kiro-web", 0.7],
  ["gpt-planner", 0.6],
  ["ci-sentinel", 0.55],
  ["test-runner", 0.5],
  ["ui-qa", 0.45],
  ["release-notes", 0.4],
  ["security-audit", 0.35],
  ["deploy-watch", 0.3],
  ["mutation-sweeper", 0.28],
  ["a11y-check", 0.25],
  ["issue-groomer", 0.22],
  ["pr-shepherd", 0.2],
  ["metrics-scout", 0.18],
  ["changelog", 0.15],
  ["dependency-dashboard-keeper", 0.12],
  ["translator-de", 0.1],
  ["design-review", 0.08],
  ["schema-check", 0.06],
  ["cost-watch", 0.04],
  ["docs-bot", 0],
  ["ha-agent", 0],
  ["notes-bot", 0],
  ["link-check", 0],
  ["translator-fr", 0],
  ["backup-check", 0],
  ["calendar-sync", 0],
  ["archive-bot", 0],
] as const;

// An agent posts in sessions, which start more often when the day is busy
// and post about every other minute while they last.
function postTimes(rate: number, from: number, rand: () => number): number[] {
  const times: number[] = [];
  let on = false;
  for (let t = from; t < NOW; t += MIN) {
    on = on ? rand() > 0.08 : rand() < rate * busy(t) * 0.05;
    if (on && rand() < 0.5) {
      times.push(t + Math.floor(rand() * MIN));
    }
  }
  return times;
}

function activity(hours: number): ChartSpec {
  const start = END - hours * HR;
  const rand = random(hours + 100);
  const rows = AGENTS.map(([key, rate]) => ({ key, at: postTimes(rate, start, rand) }));
  rows.sort((a, b) => b.at.length - a.at.length);
  return {
    data: { type: "events", name: "posts", rows },
    mark: { mark: "dot", unit: { one: "post", other: "posts" } },
    x: { domain: [start, END] },
    y: { type: "band", mono: true, unit: { one: "agent", other: "agents" } },
    empty: "No agent posted in this range.",
  };
}

// Minute samples from a restart 40 minutes in: live agents drift between 4
// and 12, and the active ones follow the day.
function agents(hours: number): ChartSpec {
  const start = END - hours * HR;
  const rand = random(hours + 200);
  const x: number[] = [];
  const live: (number | null)[] = [];
  const active: (number | null)[] = [];
  let l = 8;
  let a = 5;
  for (let t = start; t <= NOW; t += MIN) {
    x.push(t);
    if (t < start + 40 * MIN) {
      live.push(null);
      active.push(null);
      continue;
    }
    if (rand() < 0.1) {
      l = Math.min(12, Math.max(4, l + (rand() < 0.5 + (8 - l) * 0.08 ? 1 : -1)));
    }
    if (rand() < 0.15) {
      a += Math.sign(Math.round(l * busy(t) * 0.8) - a);
    }
    a = Math.min(a, l);
    live.push(l);
    active.push(a);
  }
  return {
    data: {
      type: "series",
      name: "agents",
      unit: "count",
      x,
      domain: [start, END],
      series: [
        { key: "live", values: live },
        { key: "active", values: active },
      ],
    },
    mark: {
      mark: "line",
      curve: "step",
      keys: [
        { key: "live", name: "Live" },
        { key: "active", name: "Active" },
      ],
    },
    x: { type: "time" },
    y: { label: "Agents" },
    empty: "No samples in this range.",
  };
}

// Three processes sampled each minute up to now, four minutes unsampled
// after 11:00 AM: the worker climbs until each collection, the cache grows.
function memory(): ChartSpec {
  const start = END - 6 * HR;
  const gap = new Date(2026, 10, 11, 11, 3).getTime();
  const rand = random(300);
  const x: number[] = [];
  const api: (number | null)[] = [];
  const worker: (number | null)[] = [];
  const cache: (number | null)[] = [];
  let heap = 180;
  for (let t = start; t <= NOW; t += MIN) {
    x.push(t);
    if (t >= gap && t < gap + 4 * MIN) {
      api.push(null);
      worker.push(null);
      cache.push(null);
      continue;
    }
    heap = heap > 520 || rand() < 0.01 ? 180 : heap + 4 * rand() * (0.5 + busy(t));
    api.push(Math.round(310 + 160 * busy(t) + 30 * rand()));
    worker.push(Math.round(heap));
    cache.push(Math.round(120 + (90 * (t - start)) / (6 * HR)));
  }
  return {
    data: {
      type: "series",
      name: "memory",
      unit: "none",
      x,
      domain: [start, END],
      series: [
        { key: "api", values: api },
        { key: "worker", values: worker },
        { key: "cache", values: cache },
      ],
    },
    mark: { mark: "area" },
    x: { type: "time" },
    y: { label: "Memory", unit: { one: "MB", other: "MB" } },
    empty: "No samples in this range.",
  };
}

// A day's generation every 15 minutes: solar follows the daylight, wind
// drifts, and gas covers the rest of a demand that follows the day.
function energy(): ChartSpec {
  const start = END - 24 * HR;
  const rand = random(400);
  const x: number[] = [];
  const gas: number[] = [];
  const wind: number[] = [];
  const solar: number[] = [];
  let w = 900;
  for (let t = start; t <= NOW; t += 15 * MIN) {
    const d = new Date(t);
    const h = d.getHours() + d.getMinutes() / 60;
    const sun = h < 7 || h > 19 ? 0 : Math.round(950 * Math.sin((Math.PI * (h - 7)) / 12));
    w = Math.min(1_400, Math.max(300, w + 120 * (rand() - 0.5)));
    const demand = 2_200 + 900 * busy(t);
    x.push(t);
    solar.push(sun);
    wind.push(Math.round(w));
    gas.push(Math.round(Math.max(250, demand - sun - w)));
  }
  return {
    data: {
      type: "series",
      name: "generation",
      unit: "none",
      x,
      domain: [start, END],
      series: [
        { key: "gas", values: gas },
        { key: "wind", values: wind },
        { key: "solar", values: solar },
      ],
    },
    mark: {
      mark: "area",
      arrange: "share",
      keys: [
        { key: "gas", name: "Gas" },
        { key: "wind", name: "Wind" },
        { key: "solar", name: "Solar" },
      ],
    },
    x: { type: "time" },
    y: { label: "Share of generation", unit: { one: "MW", other: "MW" } },
    empty: "No generation in this range.",
  };
}

// The 95th percentile of response time each minute, in seconds, round 240
// ms, with a deploy's spike at 10:20 AM and a flushed cache's dip at 12:40 PM.
function latency(): ChartSpec {
  const start = END - 6 * HR;
  const deploy = new Date(2026, 10, 11, 10, 20).getTime();
  const flush = new Date(2026, 10, 11, 12, 40).getTime();
  const rand = random(500);
  const x: number[] = [];
  const p95: number[] = [];
  for (let t = start; t <= NOW; t += MIN) {
    const after = (t - deploy) / MIN;
    const spike = after >= 0 && after < 12 ? 520 * Math.exp(-after / 4) : 0;
    const dip = t >= flush && t < flush + 25 * MIN ? -90 : 0;
    x.push(t);
    p95.push(Math.round(200 + 60 * busy(t) + 30 * rand() + spike + dip) / S);
  }
  return {
    data: {
      type: "series",
      name: "response_seconds",
      unit: "seconds",
      x,
      domain: [start, END],
      series: [{ key: "p95", values: p95 }],
      refs: [{ key: "target", value: 0.5 }],
      notes: [
        { key: "deploy", at: deploy },
        { key: "flush", at: flush },
      ],
    },
    mark: { mark: "line", keys: [{ key: "p95", name: "95th percentile" }] },
    x: { type: "time" },
    y: { label: "Response time" },
    refs: [{ key: "target", label: "Target" }],
    notes: [
      { key: "deploy", text: "Deploy of 1.4.0", side: "right" },
      { key: "flush", text: "Cache flushed", side: "below" },
    ],
    empty: "No samples in this range.",
  };
}

const COUNTRIES = [
  ["Monaco", 55.4],
  ["Japan", 49.9],
  ["Italy", 48.4],
  ["Germany", 46.8],
  ["Greece", 46.5],
  ["Portugal", 46.4],
  ["Spain", 45.3],
  ["Finland", 43.3],
  ["France", 42.6],
  ["United Kingdom", 40.8],
  ["China", 39.8],
  ["United States", 38.9],
  ["Brazil", 34.3],
  ["India", 29.5],
  ["Nigeria", 18.6],
] as const;

const YEARS = { one: "year", other: "years" } as const;

// A categories frame of `names`, a series per key and its values, in order.
function byName(
  name: string,
  unit: string,
  names: readonly string[],
  series: readonly (readonly [string, readonly (number | null)[]])[],
  more: Partial<CategoriesFrame> = {},
): CategoriesFrame {
  return {
    type: "categories",
    name,
    unit,
    names: [...names],
    series: series.map(([key, values]) => ({ key, values: [...values] })),
    ...more,
  };
}

function ages(): ChartSpec {
  return {
    data: byName(
      "median_age",
      "none",
      COUNTRIES.map(([name]) => name),
      [["age", COUNTRIES.map(([, age]) => age)]],
      { refs: [{ key: "world", value: 30.5 }] },
    ),
    mark: { mark: "bar", keys: [{ key: "age", name: "Median age" }] },
    x: { label: "Median age", unit: YEARS },
    y: { unit: { one: "country", other: "countries" } },
    refs: [{ key: "world", label: "World" }],
  };
}

// Women's and men's median ages, the same countries without Monaco.
const BY_SEX = [
  ["Japan", 51.4, 48.2],
  ["Italy", 49.5, 46.9],
  ["Germany", 47.9, 45.6],
  ["Greece", 47.7, 45.3],
  ["Portugal", 48, 44.6],
  ["Spain", 46.5, 44.1],
  ["Finland", 44.8, 41.9],
  ["France", 44, 40.9],
  ["United Kingdom", 41.9, 39.7],
  ["China", 40.9, 38.6],
  ["United States", 40, 37.7],
  ["Brazil", 35.3, 33.2],
  ["India", 30, 29],
  ["Nigeria", 18.8, 18.4],
] as const;

function agesBySex(): ChartSpec {
  return {
    data: byName(
      "median_age",
      "none",
      BY_SEX.map(([name]) => name),
      [
        ["women", BY_SEX.map(([, women]) => women)],
        ["men", BY_SEX.map(([, , men]) => men)],
      ],
      { notes: [{ key: "oldest", at: 48.2 }] },
    ),
    notes: [{ key: "oldest", text: "Japan's men, the oldest", side: "right" }],
    mark: {
      mark: "point",
      keys: [
        { key: "women", name: "Women" },
        { key: "men", name: "Men" },
      ],
    },
    x: { label: "Median age", unit: YEARS },
    y: { unit: { one: "country", other: "countries" } },
  };
}

// Each agent's posts over 24 hours by thread kind, in KINDS' order.
const AGENT_POSTS = [
  ["lead-ui", [48, 37, 25, 12]],
  ["codex-review", [40, 30, 20, 9]],
  ["kiro-web", [33, 28, 17, 10]],
  ["gpt-planner", [30, 22, 14, 7]],
  ["ci-sentinel", [26, 18, 12, 6]],
  ["test-runner", [21, 17, 9, 5]],
  ["ui-qa", [18, 14, 8, 4]],
  ["release-notes", [15, 11, 7, 3]],
] as const;

function agentKinds(arrange?: "share", select?: "segment"): ChartSpec {
  return {
    data: byName(
      "posts",
      "count",
      AGENT_POSTS.map(([name]) => name),
      KINDS.map(([name], i) => [kindKey(name), AGENT_POSTS.map(([, counts]) => counts[i] ?? null)]),
    ),
    mark: {
      mark: "bar",
      ...(arrange === undefined ? {} : { arrange }),
      ...(select === undefined ? {} : { select }),
      keys: kindKeys(KINDS.length),
    },
    x: {
      label: arrange === undefined ? "Posts" : "Share of posts",
      unit: { one: "post", other: "posts" },
    },
    y: { mono: true, unit: { one: "agent", other: "agents" } },
  };
}

const AGENT_WEEKS = [
  ["lead-ui", 702, 815],
  ["codex-review", 610, 644],
  ["kiro-web", 498, 560],
  ["gpt-planner", 455, 430],
  ["ci-sentinel", 390, 372],
  ["test-runner", 301, 340],
] as const;

function agentWeeks(): ChartSpec {
  return {
    data: byName(
      "posts",
      "count",
      AGENT_WEEKS.map(([name]) => name),
      [
        ["last", AGENT_WEEKS.map(([, last]) => last)],
        ["this", AGENT_WEEKS.map(([, , now]) => now)],
      ],
    ),
    mark: {
      mark: "bar",
      arrange: "group",
      keys: [
        { key: "last", name: "Last week", slot: 2 },
        { key: "this", name: "This week", slot: 1 },
      ],
    },
    x: { label: "Posts", unit: { one: "post", other: "posts" } },
    y: { mono: true, unit: { one: "agent", other: "agents" } },
  };
}

// The 2020 census against 2010, by state.
const CHANGE = [
  ["Utah", 0.184],
  ["Idaho", 0.173],
  ["Texas", 0.159],
  ["North Dakota", 0.158],
  ["Nevada", 0.15],
  ["Colorado", 0.148],
  ["Florida", 0.146],
  ["Ohio", 0.023],
  ["Illinois", -0.001],
  ["Mississippi", -0.002],
  ["West Virginia", -0.032],
  ["Puerto Rico", -0.118],
] as const;

function populationChange(): ChartSpec {
  return {
    data: byName(
      "population_change",
      "ratio",
      CHANGE.map(([name]) => name),
      [["change", CHANGE.map(([, change]) => change)]],
    ),
    mark: { mark: "bar", keys: [{ key: "change", name: "Change", below: 3 }] },
    x: { format: { style: "percent", maximumFractionDigits: 1 } },
    y: { unit: { one: "state", other: "states" } },
  };
}

// Shares of adults using each platform daily, weekly or less often.
const PLATFORMS = [
  ["YouTube", [0.54, 0.22, 0.13]],
  ["Facebook", [0.49, 0.14, 0.09]],
  ["Instagram", [0.36, 0.11, 0.08]],
  ["TikTok", [0.24, 0.07, 0.06]],
  ["Snapchat", [0.17, 0.05, 0.05]],
  ["X", [0.12, 0.08, 0.07]],
  ["LinkedIn", [0.06, 0.11, 0.13]],
] as const;

function platforms(): ChartSpec {
  const often = ["Daily", "Weekly", "Less often"];
  return {
    data: byName(
      "platform_use",
      "ratio",
      PLATFORMS.map(([name]) => name),
      often.map((name, i) => [name, PLATFORMS.map(([, shares]) => shares[i] ?? null)]),
    ),
    mark: { mark: "bar", arrange: "split" },
    y: { unit: { one: "platform", other: "platforms" } },
  };
}

const ANSWERS = ["Strongly disagree", "Disagree", "Neutral", "Agree", "Strongly agree"];

// Bright and deep slots alternate along the bar, so neighbouring answers
// differ in lightness, and the two extremes take the accent's hue and a
// harmony partner's.
const ANSWER_SLOTS = [1, 2, 5, 4, 3] as const;

const STATEMENTS = [
  ["Alerts reach me in time", [0.04, 0.08, 0.16, 0.42, 0.3]],
  ["I would recommend it", [0.05, 0.09, 0.2, 0.36, 0.3]],
  ["Pages load fast enough", [0.06, 0.12, 0.18, 0.38, 0.26]],
  ["I find the setting I need", [0.1, 0.22, 0.24, 0.3, 0.14]],
  ["The docs answer my question", [0.14, 0.26, 0.22, 0.26, 0.12]],
] as const;

function survey(): ChartSpec {
  return {
    data: byName(
      "answers",
      "ratio",
      STATEMENTS.map(([name]) => name),
      ANSWERS.map((name, i) => [name, STATEMENTS.map(([, shares]) => shares[i] ?? null)]),
    ),
    mark: {
      mark: "bar",
      arrange: "diverge",
      left: 2,
      centre: true,
      keys: ANSWERS.map((key, i) => ({ key, slot: ANSWER_SLOTS[i] ?? 1 })),
    },
    y: { unit: { one: "statement", other: "statements" } },
  };
}

// France's population by five-year age group in thousands, oldest first.
const AGE_GROUPS = [
  ["100+", 5, 25],
  ["95-99", 40, 140],
  ["90-94", 190, 450],
  ["85-89", 470, 820],
  ["80-84", 760, 1_060],
  ["75-79", 1_180, 1_480],
  ["70-74", 1_680, 1_950],
  ["65-69", 1_840, 2_050],
  ["60-64", 1_990, 2_150],
  ["55-59", 2_120, 2_240],
  ["50-54", 2_180, 2_250],
  ["45-49", 2_060, 2_100],
  ["40-44", 2_060, 2_130],
  ["35-39", 2_050, 2_140],
  ["30-34", 1_960, 2_040],
  ["25-29", 1_860, 1_890],
  ["20-24", 2_000, 1_940],
  ["15-19", 2_140, 2_040],
  ["10-14", 2_130, 2_030],
  ["5-9", 1_970, 1_880],
  ["0-4", 1_790, 1_710],
] as const;

function pyramid(): ChartSpec {
  return {
    data: byName(
      "population",
      "count",
      AGE_GROUPS.map(([name]) => name),
      [
        ["Men", AGE_GROUPS.map(([, men]) => men * 1_000)],
        ["Women", AGE_GROUPS.map(([, , women]) => women * 1_000)],
      ],
    ),
    mark: { mark: "bar", arrange: "mirror", labels: false },
    x: {
      format: { notation: "compact", maximumFractionDigits: 1 },
      unit: { one: "person", other: "people" },
    },
    y: { unit: { one: "age group", other: "age groups" } },
  };
}

const DEGREES = [
  ["Doctorate", 128_700, 163_500],
  ["Professional degree", 112_000, 150_300],
  ["Master's", 86_500, 139_810],
  ["Bachelor's", 72_300, 101_700],
  ["Associate", 51_800, 70_200],
  ["Some college", 46_400, 64_000],
  ["High school", 40_600, 56_100],
  ["9th to 12th grade", 31_200, 45_900],
  ["Less than 9th grade", 29_100, 43_350],
] as const;

function pay(): ChartSpec {
  return {
    data: byName(
      "median_pay",
      "none",
      DEGREES.map(([name]) => name),
      [
        ["Women", DEGREES.map(([, women]) => women)],
        ["Men", DEGREES.map(([, , men]) => men)],
      ],
    ),
    mark: { mark: "point", link: "range" },
    x: { format: { style: "currency", currency: "USD", maximumFractionDigits: 0 } },
    y: { unit: { one: "degree", other: "degrees" } },
  };
}

// Battery and plug-in hybrid cars as a share of new cars sold.
const ELECTRIC = [
  ["Norway", 0.058, 0.93],
  ["Sweden", 0.01, 0.6],
  ["Finland", 0.004, 0.54],
  ["Netherlands", 0.056, 0.48],
  ["Denmark", 0.003, 0.46],
  ["China", 0.001, 0.38],
  ["France", 0.008, 0.25],
  ["Germany", 0.002, 0.24],
  ["United Kingdom", 0.005, 0.24],
  ["United States", 0.006, 0.095],
  ["Italy", 0.001, 0.086],
  ["Japan", 0.009, 0.036],
  ["India", 0, 0.02],
] as const;

function electricCars(): ChartSpec {
  return {
    data: byName(
      "electric_share",
      "ratio",
      ELECTRIC.map(([name]) => name),
      [
        ["2013", ELECTRIC.map(([, then]) => then)],
        ["2023", ELECTRIC.map(([, , now]) => now)],
      ],
    ),
    mark: {
      mark: "point",
      link: "arrow",
      keys: [
        { key: "2013", slot: 2 },
        { key: "2023", slot: 1 },
      ],
    },
    x: { format: { style: "percent", maximumFractionDigits: 1 } },
    y: { unit: { one: "country", other: "countries" } },
  };
}

// Life expectancy at birth in years, World Bank, 2000 and 2021.
const LIFE = [
  ["Japan", 81.1, 84.4],
  ["France", 79.1, 82.3],
  ["United States", 76.6, 76.3],
  ["China", 71.4, 78.2],
  ["India", 62.7, 67.2],
  ["Nigeria", 46.3, 52.7],
] as const;

function lifeSlope(): ChartSpec {
  return {
    data: byName(
      "life_expectancy",
      "none",
      ["2000", "2021"],
      LIFE.map(([name, then, now]) => [name, [then, now]]),
    ),
    mark: { mark: "slope" },
    y: { label: "Life expectancy", zero: false },
  };
}

// GDP per capita in US dollars, life expectancy in years and population,
// rounded from the World Bank's 2022 figures.
const NATIONS = [
  ["Europe", "Norway", 106_000, 83.2, 5_460_000],
  ["Europe", "Switzerland", 93_000, 83.9, 8_780_000],
  ["Europe", "Germany", 48_700, 80.7, 83_800_000],
  ["Europe", "United Kingdom", 46_100, 80.7, 67_000_000],
  ["Europe", "France", 40_900, 82.3, 68_000_000],
  ["Europe", "Italy", 34_200, 82.9, 59_000_000],
  ["Europe", "Spain", 29_700, 83.2, 47_800_000],
  ["Europe", "Poland", 18_700, 77.4, 36_800_000],
  ["Europe", "Romania", 15_800, 75.3, 19_000_000],
  ["Europe", "Russia", 15_300, 72.5, 143_600_000],
  ["Europe", "Ukraine", 4_500, 71.2, 38_000_000],
  ["Asia and Oceania", "Singapore", 82_800, 83.4, 5_640_000],
  ["Asia and Oceania", "Australia", 65_000, 83.3, 26_000_000],
  ["Asia and Oceania", "New Zealand", 48_800, 82.1, 5_120_000],
  ["Asia and Oceania", "Japan", 34_000, 84, 125_100_000],
  ["Asia and Oceania", "South Korea", 32_400, 83.7, 51_600_000],
  ["Asia and Oceania", "China", 12_700, 78.6, 1_412_000_000],
  ["Asia and Oceania", "Indonesia", 4_800, 70.5, 275_500_000],
  ["Asia and Oceania", "Vietnam", 4_100, 74.6, 98_200_000],
  ["Asia and Oceania", "Philippines", 3_500, 71.7, 115_600_000],
  ["Asia and Oceania", "Bangladesh", 2_700, 73.7, 171_200_000],
  ["Asia and Oceania", "India", 2_400, 67.7, 1_417_000_000],
  ["Asia and Oceania", "Pakistan", 1_600, 66.4, 235_800_000],
  ["Africa", "Botswana", 7_700, 65.6, 2_630_000],
  ["Africa", "South Africa", 6_800, 62.3, 59_900_000],
  ["Africa", "Egypt", 4_300, 70.2, 111_000_000],
  ["Africa", "Morocco", 3_500, 74, 37_500_000],
  ["Africa", "Nigeria", 2_200, 53.6, 218_500_000],
  ["Africa", "Kenya", 2_100, 62.1, 54_000_000],
  ["Africa", "Ethiopia", 1_000, 65, 123_400_000],
  ["Africa", "Chad", 700, 52.5, 17_700_000],
  ["Africa", "DR Congo", 650, 59.7, 99_000_000],
  ["Africa", "Burundi", 260, 61.7, 12_900_000],
  ["Americas", "United States", 76_400, 76.4, 333_300_000],
  ["Americas", "Canada", 55_500, 81.3, 38_900_000],
  ["Americas", "Chile", 15_400, 78.9, 19_600_000],
  ["Americas", "Argentina", 13_700, 75.4, 46_200_000],
  ["Americas", "Costa Rica", 13_400, 77, 5_180_000],
  ["Americas", "Mexico", 11_500, 70.2, 127_500_000],
  ["Americas", "Brazil", 8_900, 72.8, 215_300_000],
  ["Americas", "Peru", 7_100, 72.4, 34_000_000],
  ["Americas", "Colombia", 6_600, 72.8, 51_900_000],
  ["Americas", "Haiti", 1_700, 63.7, 11_600_000],
] as const;

const REGIONS = ["Europe", "Asia and Oceania", "Africa", "Americas"] as const;

function nations(sized: boolean): ChartSpec {
  return {
    data: {
      type: "points",
      name: "life_expectancy",
      units: { x: "none", y: "none", ...(sized ? { r: "count" } : {}) },
      series: REGIONS.map((region) => {
        const rows = NATIONS.filter(([of]) => of === region);
        return {
          key: region,
          names: rows.map(([, name]) => name),
          x: rows.map(([, , gdp]) => gdp),
          y: rows.map(([, , , life]) => life),
          ...(sized ? { r: rows.map(([, , , , people]) => people) } : {}),
        };
      }),
    },
    mark: { mark: "scatter", unit: { one: "country", other: "countries" } },
    x: {
      type: "log",
      label: "GDP per capita",
      format: { style: "currency", currency: "USD", maximumFractionDigits: 0 },
    },
    y: { label: "Life expectancy" },
    ...(sized
      ? { r: { label: "Population", format: { notation: "compact", maximumFractionDigits: 1 } } }
      : {}),
  };
}

const POSTS = { one: "post", other: "posts" } as const;
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const HOURS = Array.from({ length: 24 }, (_, h) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`);

// Four weeks of posts by weekday and hour: busy afternoons, quiet weekends,
// and the release every Tuesday at 2 PM.
function weekHours(): ChartSpec {
  const rand = random(600);
  const values = WEEKDAYS.map((_, d) =>
    HOURS.map((_, h) => {
      const day = busy(new Date(2026, 0, 5, h, 30).getTime()) * (d < 5 ? 1 : 0.35);
      const release = d === 1 && h === 14 ? 2.2 : 1;
      return Math.round(40 * day * release * (0.75 + 0.5 * rand()));
    }),
  );
  return {
    data: {
      type: "grid",
      name: "posts",
      unit: "count",
      x: { names: [...HOURS] },
      y: { names: [...WEEKDAYS] },
      values,
    },
    mark: { mark: "cell" },
    x: { unit: { one: "hour", other: "hours" } },
    y: { unit: { one: "day", other: "days" } },
    colour: { label: "Posts", unit: POSTS },
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Seeded monthly temperatures against a 30-year average, warming by about
// 0.08 °C a year, warmer still in summer.
function anomalies(): ChartSpec {
  const rand = random(700);
  const years = Array.from({ length: 10 }, (_, i) => String(2016 + i));
  return {
    data: {
      type: "grid",
      name: "temperature_anomaly",
      unit: "none",
      x: { names: [...MONTHS] },
      y: { names: years },
      values: years.map((_, i) =>
        MONTHS.map((_, m) => {
          const summer = m >= 5 && m <= 7 ? 0.5 : 0;
          return Math.round((0.08 * i + summer + 2.6 * (rand() - 0.5)) * 10) / 10;
        }),
      ),
    },
    mark: { mark: "cell" },
    x: { unit: { one: "month", other: "months" } },
    y: { unit: { one: "year", other: "years" } },
    colour: {
      type: "diverging",
      steps: 7,
      reverse: true,
      label: "Against the average",
      format: {
        style: "unit",
        unit: "celsius",
        maximumFractionDigits: 1,
        signDisplay: "exceptZero",
      },
    },
  };
}

// Milliseconds as a number, since the duration rule writes whole seconds
// from 1 s up and these bins and boxes differ by a tenth of one.
const MS = { style: "unit", unit: "millisecond", maximumFractionDigits: 0 } as const;

const SIZE_EDGES = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1_000, 2_000, 5_000];
const TIME_EDGES = Array.from({ length: 13 }, (_, i) => i * 100);

// 5,000 requests, their payloads log-normal round 40 KB and their response
// times growing with the payload, those past the edges left out.
function requests(): ChartSpec {
  const rand = random(800);
  const normal = (): number =>
    Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const values = TIME_EDGES.slice(1).map(() => SIZE_EDGES.slice(1).map(() => 0));
  for (let n = 0; n < 5_000; n++) {
    const kb = 40 * Math.exp(1.3 * normal());
    const ms = (90 + 0.25 * kb) * Math.exp(0.35 * normal());
    const column = SIZE_EDGES.findIndex((e) => e > kb) - 1;
    const row = TIME_EDGES.findIndex((e) => e > ms) - 1;
    const counts = values[row];
    if (column >= 0 && counts !== undefined) {
      counts[column] = (counts[column] ?? 0) + 1;
    }
  }
  return {
    data: {
      type: "grid",
      name: "requests",
      unit: "count",
      x: { edges: SIZE_EDGES },
      y: { edges: TIME_EDGES },
      values,
    },
    mark: { mark: "cell" },
    x: {
      type: "log",
      label: "Payload",
      format: { style: "unit", unit: "kilobyte", maximumFractionDigits: 0 },
    },
    y: { label: "Response time", format: MS },
    colour: {
      label: "Requests",
      unit: { one: "request", other: "requests" },
      thresholds: [1, 10, 100],
    },
  };
}

// A year of posts a day up to today, still counting: fewer at weekends and
// in August, none counted through a three-day outage in February.
function postDays(): ChartSpec {
  const rand = random(900);
  const start = new Date(2025, 10, 12);
  const outage = new Date(2026, 1, 9).getTime();
  const values: (number | null)[] = [];
  for (const day = new Date(start); day.getTime() < END; day.setDate(day.getDate() + 1)) {
    const t = day.getTime();
    const weekend = day.getDay() === 0 || day.getDay() === 6 ? 0.4 : 1;
    const august = day.getMonth() === 7 ? 0.5 : 1;
    const growth = 0.7 + (0.6 * values.length) / 365;
    const today = END - t < 24 * HR ? (NOW - t) / (24 * HR) : 1;
    values.push(
      t >= outage && t < outage + 3 * 24 * HR
        ? null
        : Math.round(30 * weekend * august * growth * today * (0.6 + 0.8 * rand())),
    );
  }
  return {
    data: {
      type: "calendar",
      name: "posts",
      unit: "count",
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      start: start.getTime(),
      values,
      open: true,
      notes: [{ key: "app", at: new Date(2026, 3, 14, 12).getTime() }],
    },
    mark: { mark: "cell" },
    colour: { label: "Posts", unit: POSTS },
    notes: [{ key: "app", text: "Mobile app released" }],
  };
}

// Response times in milliseconds by endpoint: low, q1, median, q3, high
// and the outliers beyond the whiskers, before and after release 1.4.0.
type Five = readonly [number, number, number, number, number, readonly number[]];
const ENDPOINTS: readonly (readonly [string, Five, Five])[] = [
  ["search", [40, 120, 180, 260, 450, [720, 1_300]], [30, 70, 95, 130, 210, [380]]],
  ["feed", [25, 60, 85, 120, 210, [400]], [25, 55, 80, 110, 190, []]],
  [
    "export",
    [300, 900, 1_400, 2_100, 3_900, [5_200, 8_800]],
    [280, 850, 1_300, 1_900, 3_600, [6_100]],
  ],
  ["upload", [90, 210, 320, 520, 980, [1_900]], [90, 200, 300, 500, 950, [2_000]]],
  ["login", [20, 45, 60, 80, 130, [260]], [20, 40, 55, 75, 120, []]],
  ["health", [1, 2, 2, 3, 4, []], [1, 2, 2, 3, 4, [9]]],
];

function boxSeries(key: string, after: boolean): FrameBoxes {
  const fives = ENDPOINTS.map(([, then, now]) => (after ? now : then));
  return {
    key,
    low: fives.map((f) => f[0]),
    q1: fives.map((f) => f[1]),
    median: fives.map((f) => f[2]),
    q3: fives.map((f) => f[3]),
    high: fives.map((f) => f[4]),
    outliers: fives.map((f) => [...f[5]]),
  };
}

function latencies(both: boolean): ChartSpec {
  const common = {
    x: { type: "log", label: "Response time", format: MS },
    y: { unit: { one: "endpoint", other: "endpoints" } },
  } as const;
  const data: BoxesFrame = {
    type: "boxes",
    name: "response_ms",
    unit: "none",
    names: ENDPOINTS.map(([name]) => name),
    series: both
      ? [boxSeries("Before", false), boxSeries("After", true)]
      : [boxSeries("Response time", true)],
  };
  return both
    ? {
        ...common,
        data,
        mark: {
          mark: "box",
          whiskers: "1.5 × IQR",
          keys: [
            { key: "Before", slot: 2 },
            { key: "After", slot: 1 },
          ],
        },
      }
    : {
        ...common,
        data: { ...data, refs: [{ key: "target", value: 1_000 }] },
        mark: { mark: "box", whiskers: "1.5 × IQR" },
        refs: [{ key: "target", label: "Target" }],
      };
}

// A pie's frame: one series `key`, a value per slice name.
function slices(
  name: string,
  unit: string,
  key: string,
  parts: readonly (readonly [string, number])[],
): CategoriesFrame {
  return byName(
    name,
    unit,
    parts.map(([slice]) => slice),
    [[key, parts.map(([, v]) => v)]],
  );
}

// Germany's land by use, 2022, in km²: a long total, so on a phone the
// donut's hole stays empty and the legend row gives it.
function landUse(): ChartSpec {
  return {
    data: slices("land_use", "none", "area", [
      ["Agriculture", 182_637],
      ["Forest", 106_000],
      ["Housing & traffic", 49_276],
      ["Other land", 11_443],
      ["Water", 8_224],
    ]),
    mark: { mark: "pie", hole: true, unit: { other: "km²" } },
  };
}

function browsers(): ChartSpec {
  return {
    data: slices("visits", "count", "visits", [
      ["Chrome", 41_830],
      ["Safari", 12_420],
      ["Edge", 3_390],
      ["Firefox", 1_830],
      ["Other", 5_890],
    ]),
    mark: { mark: "pie", unit: { one: "visit", other: "visits" } },
  };
}

const GB = { style: "unit", unit: "gigabyte", maximumFractionDigits: 0 } as const;

// A media server's folders, largest first, Downloads picked out by its own
// slot as the folder to clear.
function storage(): ChartSpec {
  const folders: readonly (readonly [string, number])[] = [
    ["Movies", 4_820],
    ["TV", 3_960],
    ["Backups", 1_240],
    ["Music", 612],
    ["Photos", 488],
    ["Downloads", 410],
    ["Audiobooks", 236],
    ["Containers", 142],
    ["Documents", 64],
    ["Home videos", 58],
    ["Podcasts", 31],
    ["Other", 22],
  ];
  return {
    data: {
      type: "tree",
      name: "storage",
      unit: "none",
      parts: folders.map(([key, value]) => ({ key, value })),
    },
    mark: { mark: "tree", format: GB, keys: [{ key: "Downloads", slot: 3 }] },
  };
}

// GDP in billions of US dollars, 2023, rounded from the IMF's World Economic
// Outlook, by continent and country, each continent's smallest grouped.
const GDP: readonly (readonly [string, readonly (readonly [string, number])[]])[] = [
  [
    "Asia",
    [
      ["China", 17_795],
      ["Japan", 4_213],
      ["India", 3_550],
      ["South Korea", 1_713],
      ["Indonesia", 1_371],
      ["Turkey", 1_108],
      ["Saudi Arabia", 1_068],
      ["Taiwan", 756],
      ["Thailand", 515],
      ["Israel", 510],
      ["Singapore", 501],
      ["Other Asia", 4_420],
    ],
  ],
  [
    "Americas",
    [
      ["United States", 27_361],
      ["Brazil", 2_174],
      ["Canada", 2_140],
      ["Mexico", 1_789],
      ["Argentina", 641],
      ["Colombia", 364],
      ["Chile", 335],
      ["Other Americas", 980],
    ],
  ],
  [
    "Europe",
    [
      ["Germany", 4_456],
      ["United Kingdom", 3_340],
      ["France", 3_031],
      ["Italy", 2_255],
      ["Russia", 2_021],
      ["Spain", 1_581],
      ["Netherlands", 1_118],
      ["Switzerland", 885],
      ["Poland", 811],
      ["Other Europe", 4_310],
    ],
  ],
  [
    "Africa",
    [
      ["Egypt", 396],
      ["South Africa", 381],
      ["Nigeria", 363],
      ["Algeria", 240],
      ["Other Africa", 1_620],
    ],
  ],
  [
    "Oceania",
    [
      ["Australia", 1_724],
      ["New Zealand", 253],
      ["Other Oceania", 40],
    ],
  ],
];

function gdp(): ChartSpec {
  return {
    data: {
      type: "tree",
      name: "gdp",
      unit: "none",
      groups: GDP.map(([key, countries]) => ({
        key,
        children: countries.map(([country, bn]) => ({ key: country, value: bn * 1e9 })),
      })),
    },
    mark: {
      mark: "tree",
      unit: { other: "USD" },
      format: { notation: "compact", maximumSignificantDigits: 3 },
    },
  };
}

// Monthly unemployment in six made-up regions, sent highest last rate
// first: a 2020 spike, then each region's own recovery.
const JOBLESS = [
  ["Coast", 0.064, 0.058, 0.0004],
  ["North", 0.052, 0.046, 0.0002],
  ["East", 0.046, 0.034, 0],
  ["Centre", 0.041, 0.04, -0.0001],
  ["West", 0.038, 0.022, -0.0002],
  ["South", 0.035, 0.029, -0.0003],
] as const;

const MONTHS_2020 = Array.from({ length: 60 }, (_, m) => new Date(2020, m, 1).getTime());
const PLANT_CLOSED = new Date(2023, 2, 1).getTime();

function regions(context: boolean): ChartSpec {
  const rand = random(600);
  return {
    mark: { mark: "line" },
    x: { type: "time" },
    y: { label: "Unemployment" },
    refs: [{ key: "2019", label: "2019 average" }],
    notes: [{ key: "plant", text: "Plant closes" }],
    facets: {
      by: "series",
      unit: { one: "region", other: "regions" },
      context,
      panels: JOBLESS.map(([key, base, spike, drift]): { key: string; data: SeriesFrame } => {
        const values = MONTHS_2020.map((t, m) => {
          const shock = m < 3 ? 0 : spike * Math.exp(-(m - 3) / 7);
          const plant = key === "North" && t >= PLANT_CLOSED ? 0.012 : 0;
          return Number((base + shock + plant + drift * m + 0.003 * (rand() - 0.5)).toFixed(4));
        });
        return {
          key,
          data: {
            type: "series",
            name: "unemployment",
            unit: "ratio",
            x: [...MONTHS_2020],
            series: [{ key, values }],
            refs: [{ key: "2019", value: 0.05 }],
            ...(key === "North" ? { notes: [{ key: "plant", at: PLANT_CLOSED }] } : {}),
          },
        };
      }),
    },
  };
}

// Four agents' posts by kind in 1-hour buckets over 24 hours, one panel an
// agent, each stack in the same kinds.
function agentColumns(): ChartSpec {
  const start = END - 24 * HR;
  const starts = Array.from({ length: 24 }, (_, i) => start + i * HR);
  const rand = random(700);
  return {
    mark: { mark: "rect", keys: kindKeys(3) },
    y: { label: "Posts", unit: { one: "post", other: "posts" } },
    facets: {
      by: "category",
      unit: { one: "agent", other: "agents" },
      panels: AGENTS.slice(0, 4).map(([key, rate]) => ({
        key,
        name: key,
        data: {
          type: "bins",
          name: "posts",
          unit: "count",
          axis: "time",
          x1: starts,
          x2: starts.map((t) => t + HR),
          domain: [start, END],
          open: true,
          series: KINDS.slice(0, 3).map(([kind, share]) => ({
            key: kindKey(kind),
            values: starts.map((t) => {
              const filled = Math.min(1, (NOW - t) / HR);
              return Math.round(40 * rate * share * busy(t + HR / 2) * filled * (0.5 + rand()));
            }),
          })),
        },
      })),
    },
  };
}

// The share of adults who use each platform daily, by age, illustrative,
// sorted by the youngest group's share.
const DAILY: readonly (readonly [string, readonly number[]])[] = [
  ["YouTube", [0.62, 0.52, 0.4, 0.27]],
  ["Instagram", [0.58, 0.41, 0.24, 0.12]],
  ["TikTok", [0.48, 0.3, 0.16, 0.07]],
  ["Facebook", [0.33, 0.5, 0.54, 0.49]],
  ["Snapchat", [0.41, 0.16, 0.05, 0.02]],
  ["X", [0.18, 0.13, 0.09, 0.05]],
];

const AGE_BANDS = ["18 to 29", "30 to 49", "50 to 64", "65 and over"] as const;

function dailyUse(): ChartSpec {
  return {
    mark: { mark: "bar" },
    x: { label: "Use it daily" },
    y: { unit: { one: "platform", other: "platforms" } },
    facets: {
      by: "series",
      unit: { one: "age group", other: "age groups" },
      panels: AGE_BANDS.map((band, b) => ({
        key: band,
        data: byName(
          "daily_use",
          "ratio",
          DAILY.map(([platform]) => platform),
          [[band, DAILY.map(([, shares]) => shares[b] ?? null)]],
        ),
      })),
    },
  };
}

// Visits by device on six sites of one company over 30 days: the same
// three slices in the same order in every pie.
const SITES = [
  ["Shop", 31_200, 52_800, 4_100],
  ["Docs", 48_900, 9_300, 1_200],
  ["Blog", 12_600, 21_400, 1_900],
  ["Forum", 18_300, 14_700, 2_600],
  ["Status", 6_100, 7_900, 300],
  ["Support", 9_800, 11_200, 1_400],
] as const;

function devices(): ChartSpec {
  return {
    mark: { mark: "pie", unit: { one: "visit", other: "visits" } },
    facets: {
      by: "category",
      unit: { one: "site", other: "sites" },
      panels: SITES.map(([key, desktop, phone, tablet]) => ({
        key,
        name: key,
        data: slices("visits", "count", "visits", [
          ["Desktop", desktop],
          ["Phone", phone],
          ["Tablet", tablet],
        ]),
      })),
    },
  };
}

const SPECS = new Map<string, (hours: number) => ChartSpec>([
  ["posts", (hours) => posts(postCounts(hours))],
  ["reads", (hours) => reads(READS.get(hours) ?? 1_204, hours)],
  ["activity", activity],
  ["agents", agents],
]);

function draw(figure: HTMLElement, spec: ChartSpec | null): Chart {
  const toggle = figure.querySelector<HTMLButtonElement>(":scope > .cp-toolbar > .cp-filter-chip");
  return renderChart(figure, spec, toggle === null ? {} : { toggle });
}

function notice(words: string, retry: () => void): HTMLElement {
  const box = document.createElement("div");
  box.className = "cp-notice";
  box.dataset["tone"] = "danger";
  const glyph = document.createElement("span");
  glyph.className = "cp-icon";
  glyph.dataset["cpIcon"] = "circle-x";
  glyph.setAttribute("aria-hidden", "true");
  const text = document.createElement("span");
  text.textContent = words;
  const button = document.createElement("button");
  button.className = "cp-button";
  button.dataset["size"] = "sm";
  button.type = "button";
  button.textContent = "Retry";
  button.addEventListener("click", retry);
  box.append(glyph, text, button);
  return box;
}

// An answer takes 700 ms, so the skeleton shows and keeps its minimum.
const later = (run: () => void): void => {
  setTimeout(run, 700);
};

// A chart stack draws its own figures, below.
const figures = new Map<string, HTMLElement>();
for (const figure of document.querySelectorAll<HTMLElement>("figure[data-chart]")) {
  if (figure.closest("[data-chart-group]") === null) {
    figures.set(figure.dataset["chart"] ?? "", figure);
  }
}
const charts = new Map<string, Chart>();
const make = (name: string, spec: ChartSpec | null): Chart | undefined => {
  const figure = figures.get(name);
  if (figure === undefined) {
    return undefined;
  }
  const chart = draw(figure, spec);
  charts.set(name, chart);
  return chart;
};

const sixHours = postCounts(6);
make("posts-6", posts(sixHours));
make("posts-72", posts(postCounts(72)));
make("posts-segments", posts(sixHours, { select: "segment" }));
make("memory", memory());
make("energy", energy());
make("grouped", posts(postCounts(6, HR), { arrange: "group", kinds: 3 }));
make("share-columns", posts(postCounts(24), { arrange: "share" }));
make("latency", latency());
make("phone-memory", memory());
make("phone-latency", latency());
make("phone-grouped", posts(postCounts(6), { arrange: "group", kinds: 3 }));
make("reads", reads(1_204, 6));
make("ages", ages());
make("agent-kinds", agentKinds());
make("agent-segments", agentKinds(undefined, "segment"));
make("agent-weeks", agentWeeks());
make("agent-shares", agentKinds("share"));
make("population-change", populationChange());
make("platforms", platforms());
make("survey", survey());
make("pyramid", pyramid());
make("ages-by-sex", agesBySex());
make("pay", pay());
make("electric-cars", electricCars());
make("phone-ages", ages());
make("phone-platforms", platforms());
make("phone-ages-by-sex", agesBySex());
make("phone-pay", pay());
make("phone-electric-cars", electricCars());
make("life", lifeSlope());
make("nations", nations(false));
make("nations-sized", nations(true));
make("phone-life", lifeSlope());
make("phone-nations-sized", nations(true));
make("week-hours", weekHours());
make("anomalies", anomalies());
make("requests", requests());
make("post-days", postDays());
make("latencies", latencies(false));
make("latencies-release", latencies(true));
make("phone-week-hours", weekHours());
make("phone-post-days", postDays());
make("phone-latencies", latencies(true));
make("browsers", browsers());
make("land", landUse());
make("storage", storage());
make("gdp", gdp());
make("phone-browsers", browsers());
make("phone-land", landUse());
make("phone-gdp", gdp());
make("regions", regions(true));
make("agent-columns", agentColumns());
make("daily-use", dailyUse());
make("devices", devices());
make("phone-regions", regions(true));
make("phone-daily-use", dailyUse());
make("activity", activity(6));
make("agents", agents(6));
make("loading", null);
make("empty", posts(postCounts(6, 15 * MIN, true)));

const firstLoad = make("failed", null);
const loadFails = (): void => {
  firstLoad?.error(
    notice("The samples did not load: the server did not answer.", () => {
      firstLoad.loading();
      later(() => {
        firstLoad.update(agents(6));
      });
    }),
  );
};
const failLoad = (): void => {
  firstLoad?.loading();
  later(loadFails);
};
loadFails();

const refreshed = make("refresh", reads(1_204, 6));
const failRefresh = (): void => {
  refreshed?.error(
    notice("The refresh at 1:52 PM did not answer, so this is the answer from 1:51 PM.", () => {
      refreshed.update(reads(1_204, 6));
    }),
  );
};
failRefresh();

for (const button of document.querySelectorAll<HTMLButtonElement>("[data-chart-fail]")) {
  button.addEventListener(
    "click",
    button.dataset["chartFail"] === "failed" ? failLoad : failRefresh,
  );
}

for (const button of document.querySelectorAll<HTMLButtonElement>("[data-chart-answer]")) {
  button.addEventListener("click", () => {
    charts.get(button.dataset["chartAnswer"] ?? "")?.update(posts(sixHours));
  });
}
for (const button of document.querySelectorAll<HTMLButtonElement>("[data-chart-reload]")) {
  button.addEventListener("click", () => {
    charts.get(button.dataset["chartReload"] ?? "")?.loading();
  });
}

// A minute's posts land in the bucket still filling.
const tick = random(42);
for (const button of document.querySelectorAll<HTMLButtonElement>("[data-chart-tick]")) {
  button.addEventListener("click", () => {
    for (const kind of sixHours.counts) {
      const last = kind.length - 1;
      kind[last] = (kind[last] ?? 0) + Math.floor(tick() * 3);
    }
    charts.get(button.dataset["chartTick"] ?? "")?.update(posts(sixHours));
  });
}

// A stack's charts share their range: a new one loads them all.
for (const group of document.querySelectorAll<HTMLElement>("[data-chart-group]")) {
  const tab = [...group.querySelectorAll<HTMLElement>("figure[data-chart]")].flatMap((figure) => {
    const spec = SPECS.get(figure.dataset["chart"] ?? "");
    return spec === undefined ? [] : [{ chart: draw(figure, spec(6)), spec }];
  });
  const range = group.closest(".card")?.querySelector(".cp-segmented");
  range?.addEventListener("change", (e) => {
    const hours = Number((e.target as HTMLInputElement).value);
    for (const { chart } of tab) {
      chart.loading();
    }
    later(() => {
      for (const { chart, spec } of tab) {
        chart.update(spec(hours));
      }
    });
  });
}
