/** Each field the page reads of the server's answers changes what it shows. */

import { describe, expect, it } from "vitest";

import { arrive, bench, job } from "./test-helpers/server.js";
import { tools } from "./state.js";
import type {
  Inventory,
  Job,
  Limit,
  ListInfo,
  OwnTool,
  SearchAnswer,
  SearchHit,
  ToolInfo,
} from "./wire.js";

/**
 * For each field that the page reads: another value of it, which has to change what is shown, or
 * where it is shown instead. A field read for nothing stops here.
 */
type Census<T> = { readonly [K in keyof Required<T>]: { readonly to: T[K] } | string };

const TOOL: Census<ToolInfo> = {
  name: { to: "other" },
  source: { to: "apt:x" },
  version: "shown when nothing is installed, see below",
  description: { to: "other" },
  origin: { to: "other" },
  installed_version: { to: "other" },
  latest: { to: "other" },
  waiting_version: { to: "other" },
  waiting_until: { to: 9e12 },
  last_error: { to: "other" },
  server_error: { to: "other" },
  checksum: { to: "unverified" },
  provenance: { to: "" },
  requires: { to: ["other"] },
  commands: { to: ["other"] },
  dependents: { to: ["other"] },
  installed_at: { to: 9e12 },
  skipped_scripts: { to: ["other"] },
  pin: { to: false },
  allow_scripts: { to: false },
  prereleases: { to: false },
  disabled: { to: true },
  essential: { to: false },
  lsp: { to: false },
  installed: { to: false },
  installing: { to: true },
};
const FULL: Required<ToolInfo> = {
  name: "jq",
  source: "npm:jq",
  version: "1",
  description: "about",
  origin: "from",
  installed_version: "1",
  latest: "2",
  waiting_version: "3",
  waiting_until: 1e12,
  last_error: "why",
  server_error: "silent",
  checksum: "verified",
  provenance: "attested",
  requires: ["a"],
  commands: ["b"],
  dependents: ["c"],
  installed_at: 1e12,
  skipped_scripts: ["d"],
  pin: true,
  allow_scripts: true,
  prereleases: true,
  disabled: false,
  essential: true,
  lsp: true,
  installed: true,
  installing: false,
};
const OWN: Census<OwnTool> = {
  name: { to: "other" },
  description: { to: "other" },
  version: { to: "other" },
  installed_version: { to: "other" },
  last_error: { to: "other" },
};
const JOB: Census<Job> = {
  rate_limit: { to: { family: "gitlab", authenticated: true } },
  id: "names the job in the calls",
  kind: { to: "update" },
  state: { to: "done" },
  error: "shown when it failed, see below",
  names: { to: ["other"] },
  output_tail: { to: ["other"] },
};
const LIST: Census<ListInfo> = {
  refs: { to: { aqua: "v2" } },
  generated: { to: "2020-01-01T00:00:00Z" },
  source: "shown while it was never refreshed, see below",
  url: { to: "" },
  last_error: { to: "other" },
  entries: { to: 5 },
  fetched_at: { to: 9e12 },
  scheduled: { to: false },
};
const LIMIT: Census<Limit> = {
  family: { to: "gitlab" },
  reset_at: { to: 9e12 },
  authenticated: { to: false },
  secondary: { to: true },
};
const APT: Census<Inventory["apt_packages"][number]> = {
  name: { to: "other" },
  version: { to: "other" },
};
const IMAGE: Census<Inventory["system"][number]> = {
  name: { to: "other" },
  installed: { to: false },
};
const HIT: Census<SearchHit> = {
  name: { to: "other" },
  description: { to: "other" },
  source: { to: "npm:x" },
  version: { to: "other" },
  lsp: { to: true },
  unavailable: { to: true },
  reason: "shown with what cannot be installed: state.node.test.ts, the search",
};
const FOUND: Census<SearchAnswer> = {
  apt_state: { to: "unavailable" },
  apt_reason: { to: "other" },
  results: "see the hits",
  matched: { to: 99 },
  apt_available: { to: true },
  truncated: { to: false },
};

function changes<T extends object>(census: Census<T>): [string, Partial<T>][] {
  return Object.entries<{ readonly to: unknown } | string>(census).flatMap(([name, entry]) =>
    typeof entry === "string" ? [] : [[name, { [name]: entry.to } as Partial<T>]],
  );
}

const NONE: Inventory = { tools: [], system: [], own: [], apt_packages: [] };

async function rows(inventory: Inventory): Promise<string> {
  const b = bench();
  b.state.inventory = inventory;
  const kept = tools(b.options);
  await kept.refresh();
  return JSON.stringify(kept.rows());
}

async function work(said: Job): Promise<string> {
  const b = bench([], false);
  b.state.jobs = { active: { ...said, state: "running" }, waiting: [], recent: [] };
  const kept = tools(b.options);
  await kept.refresh();
  b.state.jobs = { waiting: [], recent: [said] };
  await kept.refresh();
  return JSON.stringify(kept.bar().work);
}

async function found(answer: SearchAnswer): Promise<string> {
  const b = bench();
  b.state.found = answer;
  const box = tools(b.options).search(() => undefined, b.end.signal);
  box.ask("x", true);
  await arrive();
  return JSON.stringify(box.found());
}

describe("what the server says of a tool", () => {
  const of = (more: Partial<ToolInfo>): Promise<string> =>
    rows({ ...NONE, tools: [{ ...FULL, ...more }] });

  it.each(changes(TOOL))("reaches the page: %s", async (_, more) => {
    // A failed update hides why the language server is silent, so that one is tried without it.
    const base = "server_error" in more ? { last_error: "" } : {};
    expect(await of({ ...base, ...more })).not.toBe(await of(base));
  });

  it("has the version that is asked for while none is installed", async () => {
    expect(await of({ installed: false, version: "7.7" })).toContain("7.7");
  });
});

describe("what it says of the app's own tool", () => {
  const own: Required<OwnTool> = {
    name: "kiro-cli",
    description: "about",
    version: "2",
    installed_version: "1",
    last_error: "why",
  };
  it.each(changes(OWN))("reaches the page: %s", async (_, more) => {
    const of = (one: OwnTool): Promise<string> => rows({ ...NONE, own: [one] });
    expect(await of({ ...own, ...more })).not.toBe(await of(own));
  });
});

describe("what it says of a job", () => {
  const failed = job("1", "failed", {
    output_tail: ["line"],
    rate_limit: { family: "github", authenticated: true },
  });
  it.each(changes(JOB))("reaches the page: %s", async (_, more) => {
    expect(await work({ ...failed, ...more })).not.toBe(await work(failed));
  });

  it("has the reason it failed", async () => {
    expect(await work(job("1", "failed", { error: "no room" }))).toContain("no room");
  });
});

describe("what it found", () => {
  const hit: Required<Pick<SearchHit, "name" | "description" | "source" | "version">> = {
    name: "jq",
    description: "about",
    source: "aqua:jq",
    version: "1",
  };
  const answer: SearchAnswer = {
    results: [hit],
    matched: 40,
    truncated: true,
    apt_available: false,
    apt_state: "indexing",
  };
  it.each(changes(HIT))("reaches the page: %s", async (_, more) => {
    expect(await found({ ...answer, results: [{ ...hit, ...more }] })).not.toBe(
      await found(answer),
    );
  });

  it.each(changes(FOUND))("reaches the page: %s of the answer", async (_, more) => {
    const base = "apt_reason" in more ? { ...answer, apt_state: "unavailable" } : answer;
    expect(await found({ ...base, ...more })).not.toBe(await found(base));
  });
});

describe("what it says of the public list", () => {
  const list: Required<ListInfo> = {
    refs: { aqua: "v1" },
    generated: "2026-01-01T00:00:00Z",
    source: "refreshed",
    url: "https://example.com",
    last_error: "",
    entries: 700,
    fetched_at: 1e12,
    scheduled: true,
  };
  const of = async (more: Partial<ListInfo>): Promise<string> => {
    const b = bench();
    b.state.catalog = { ...list, ...more };
    const kept = tools(b.options);
    await kept.refresh();
    return JSON.stringify(kept.bar().list);
  };
  it.each(changes(LIST))("reaches the page: %s", async (_, more) => {
    expect(await of(more)).not.toBe(await of({}));
  });

  it("has where it came from while it was never refreshed", async () => {
    expect(await of({ fetched_at: 0, source: "baked" })).toContain("from the image");
    expect(await of({ fetched_at: 0, source: "cached" })).toContain("from an earlier run");
  });
});

describe("what it says of the other programs", () => {
  it.each([
    ...changes(APT).map(([name, more]) => [name, { apt: more }] as const),
    ...changes(IMAGE).map(([name, more]) => [name, { image: more }] as const),
  ])("reaches the page: %s", async (_, more: { apt?: object; image?: object }) => {
    const of = (apt: object = {}, image: object = {}): Promise<string> =>
      rows({
        ...NONE,
        system: [{ name: "git", installed: true, ...image }],
        apt_packages: [{ name: "curl", version: "8", ...apt }],
      });
    expect(await of(more.apt, more.image)).not.toBe(await of());
  });
});

describe("what it says of a forge's limit", () => {
  const limit: Required<Limit> = {
    family: "github",
    reset_at: 1e12,
    authenticated: true,
    secondary: false,
  };
  it.each(changes(LIMIT))("reaches the person: %s", async (_, more) => {
    const of = async (one: Limit): Promise<string> => {
      const b = bench();
      const kept = tools(b.options);
      b.next("POST /update", () => ({
        status: 503,
        body: { code: "forge_rate_limited", message: "limit", rate_limit: one },
      }));
      await kept.bar().update.run();
      return JSON.stringify(b.notes);
    };
    expect(await of({ ...limit, ...more })).not.toBe(await of(limit));
  });
});
