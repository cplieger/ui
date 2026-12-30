import { describe, expect, it } from "vitest";

import type { FiguresPlan, ListPlan, PagePlan, Plan } from "../plan.ts";
import { checked, SAMPLES, type Sample, type SampleName } from "./test-helpers/samples.ts";

function planOf(name: SampleName, change?: (app: Sample) => void): Plan {
  const { faults, plan } = checked(name, change);
  if (plan === undefined) {
    throw new Error(faults.map((one) => `${one.file} ${one.at}: ${one.why}`).join("\n"));
  }
  return plan;
}
const pageOf = (name: SampleName, page: string, change?: (app: Sample) => void): PagePlan =>
  planOf(name, change).pages.find((one) => one.page === page)!;
const listOf = (page: PagePlan, piece: string): ListPlan => page.pieces[piece] as ListPlan;

/** Each word key in a plan: a text under one of these names. */
function keysIn(value: unknown): string[] {
  const keys: string[] = [];
  JSON.stringify(value, (name, one: unknown) => {
    if (["label", "title", "press", "slow"].includes(name) && typeof one === "string") {
      keys.push(one);
    }
    return one;
  });
  return keys;
}

describe("the samples", () => {
  it.each(SAMPLES)("%s has no fault, and a plan", (name) => {
    const { faults, plan } = checked(name);
    expect(faults.filter((one) => one.note !== true)).toEqual([]);
    expect(plan?.pages.length).toBeGreaterThan(0);
  });

  it.each(SAMPLES)("%s has a word in its plan for every key it names", (name) => {
    const { words, ...plan } = planOf(name);
    expect(keysIn(plan).filter((key) => !Object.hasOwn(words, key))).toEqual([]);
  });
});

describe("the accounts of an app", () => {
  it("are where access's calls lie, and none where it has none", () => {
    expect(planOf("reviews").accounts).toBeUndefined();
    const plan = planOf("reviews", (app) => {
      app.api.paths["/api/auth/state"] = { get: { operationId: "auth.state" } };
    });
    expect(plan.accounts).toBe("/api/auth");
  });
});

describe("the live lists of an app", () => {
  it("are where its document says, for the reads that name one", () => {
    expect(planOf("films").lists).toBeUndefined();
    const { lists, calls } = planOf("films", ({ api }) => {
      api.paths["/api/lists/live"] = { get: { operationId: "lists.live" } };
      api.paths["/api/lists/now"] = { get: { operationId: "lists.now" } };
      const reads = Object.values<any>(api.paths).map((path) => path.get);
      reads.find((one) => one?.operationId === "library.get")["x-changes"] = ["library"];
    });
    expect(lists).toEqual({ live: "/api/lists/live", now: "/api/lists/now" });
    expect(calls["library.get"]?.live).toBe(true);
    expect(calls["library.counts"]?.live).toBeUndefined();
  });
});

describe("a number that sets a filter", () => {
  it("sets it as the address holds it", () => {
    const { items } = pageOf("reviews", "needs").pieces["counts"] as FiguresPlan;
    expect(items[0]?.sets).toEqual({ band: ["broken"] });
    const muted = pageOf("reviews", "needs", (app) => {
      app.pages["needs"].data.needs.address.push("muted");
      app.words.fields["needs.list"].muted = "Muted";
      app.pages["needs"].pieces.counts.items[0].sets = { muted: "false" };
    }).pieces["counts"] as FiguresPlan;
    expect(muted.items[0]?.sets).toEqual({ muted: false });
  });
});

describe("a note", () => {
  it("tells of the calls a row offers and no act takes, and stops nothing", () => {
    const { faults, plan } = checked("tasks", (app) => app.pages["task"].pieces.head.acts.pop());
    expect(faults).toContainEqual({
      file: "pages/task.json",
      at: "/pieces/head",
      why: "a row can offer tasks.drop, and no act takes it",
      note: true,
    });
    // The words of the act that is gone are left over, and that is a fault.
    expect(plan).toBeUndefined();
  });

  it("tells of what is read and shown nowhere", () => {
    const { faults, plan } = checked("reviews", (app) => {
      app.pages["pull"].data.again = { call: "pulls.get", with: { id: { path: "id" } } };
    });
    expect(faults).toContainEqual(expect.objectContaining({ at: "/data/again", note: true }));
    expect(plan).toBeDefined();
  });

  it("tells of a condition that always holds, and stops nothing", () => {
    const { faults, plan } = checked("tasks", (app) => {
      app.pages["task"].pieces.head.line = {
        field: "/title",
        when: { field: "/title", has: true },
      };
    });
    expect(faults).toContainEqual(
      expect.objectContaining({ at: "/pieces/head/line/0/when", note: true }),
    );
    expect(plan).toBeDefined();
  });
});

describe("a call", () => {
  it("says that it takes a body also when nothing stands in it", () => {
    const { calls } = planOf("tasks");
    expect(calls["tasks.drop"]?.body).toBe(true);
    expect(calls["tasks.get"]).not.toHaveProperty("body");
  });
});

describe("a fixed value", () => {
  it("is a list of one where the call takes a list", () => {
    const { args } = pageOf("films", "library", (app) => {
      const { library } = app.pages["library"].data;
      library.address = library.address.filter((name: string) => name !== "source");
      library.with.source = { is: "movies" };
      app.pages["library"].pieces.filters.terms.splice(5, 1);
      delete app.words.fields["library.get"].source;
    }).data["library"]!;
    expect(args).toContainEqual({ to: ["source"], value: { from: "is", value: ["movies"] } });
  });
});

describe("a search term", () => {
  it("knows its kind and its choices from the call", () => {
    const { terms } = pageOf("films", "library").data["library"]!;
    expect(Object.fromEntries(terms.map((term) => [term.name, term.kind]))).toMatchObject({
      q: "search",
      need: "choices",
      special: "choice",
      sort: "order",
      changes: "number",
    });
    expect(terms.find((term) => term.name === "source")?.choices).toEqual([
      { value: "series", words: "values.Source.series" },
      { value: "movies", words: "values.Source.movies" },
    ]);
  });

  it("has words of its own for its values where the app gives them", () => {
    const plan = planOf("films");
    const terms = plan.pages.find((one) => one.page === "library")?.data["library"]?.terms;
    const [first] = terms?.find((term) => term.name === "special")?.choices ?? [];
    expect(first).toEqual({ value: "1", words: "fields.library.get.special.1" });
    expect(plan.words["fields.library.get.special.1"]).toBe("With specials");
  });

  it("keeps the list's word for a value that has none of its own", () => {
    const plan = planOf("reviews", (app) => {
      app.words.fields["needs.list"].band = { "": "Why", broken: "Broken things" };
    });
    const terms = plan.pages.find((one) => one.page === "needs")?.data["needs"]?.terms;
    const keys = terms?.find((term) => term.name === "band")?.choices?.map((one) => one.words);
    expect(keys?.map((key) => plan.words[key])).toEqual([
      "Broken things",
      "Your decision",
      "Going stale",
    ]);
  });
});

describe("the filters", () => {
  it("take their numbers from the read that counts, or from their own", () => {
    expect(pageOf("films", "library").pieces["filters"]).toMatchObject({
      counts: { of: "counts", at: "/facets" },
    });
    expect(pageOf("reviews", "needs").pieces["filters"]).toMatchObject({
      counts: { of: "needs", at: "/facets" },
    });
  });
});

describe("an act", () => {
  it("reads again, asks with what it read, and sends it", () => {
    const { kinds } = listOf(pageOf("reviews", "needs"), "list");
    expect(kinds?.of["pull_request"]?.acts?.[1]).toEqual({
      name: "pulls.merge",
      label: "acts.pulls.merge",
      offer: "pulls.merge",
      first: true,
      when: [{ value: { from: "offer", at: "/queue" }, is: false }],
      read: {
        call: "pulls.get",
        args: [{ to: ["id"], value: { from: "field", at: "/item/id" } }],
      },
      ask: {
        title: "pages.needs.merge.title",
        press: "pages.needs.merge.press",
        fill: { title: { value: { from: "field", at: "/item/title" }, show: "plain" } },
        facts: [
          {
            value: { from: "read", at: "/base_ref" },
            show: "plain",
            label: "fields.PullDetail.base_ref",
          },
          {
            value: { from: "read", at: "/head_sha" },
            show: "short",
            label: "fields.PullDetail.head_sha",
          },
        ],
        fields: [
          {
            name: "method",
            to: ["body", "method"],
            label: "fields.pulls.merge.method",
            kind: "choice",
            needed: true,
            choices: [
              { value: "merge", words: "values.MergeMethod.merge" },
              { value: "squash", words: "values.MergeMethod.squash" },
              { value: "rebase", words: "values.MergeMethod.rebase" },
            ],
            offer: "/methods",
          },
        ],
      },
      does: {
        call: "pulls.merge",
        args: [
          { to: ["id"], value: { from: "field", at: "/item/id" } },
          { to: ["body", "head_sha"], value: { from: "read", at: "/head_sha" } },
          { to: ["body", "base_ref"], value: { from: "read", at: "/base_ref" } },
        ],
      },
    });
  });

  it("for several sends the fields of each", () => {
    const [act] = listOf(pageOf("films", "library"), "table").many ?? [];
    expect(act).toMatchObject({
      one: "dismissals.set",
      does: {
        args: [
          {
            to: ["body", "items"],
            value: {
              from: "chosen",
              piece: "table",
              each: { film_id: { from: "field", at: "/film_id" } },
            },
          },
        ],
      },
    });
  });

  it("gives the version it was read in as ifMatch", () => {
    const { edit } = listOf(pageOf("machines", "repositories"), "list");
    expect(edit?.save.does).toMatchObject({
      args: [
        { to: ["body", "changes"], value: { from: "changed" } },
        {
          to: ["ifMatch"],
          value: { from: "field", at: "/version", of: "repositories" },
        },
      ],
    });
    expect(edit?.fields).toMatchObject([
      { name: "served", kind: "yes" },
      { name: "default_profile", kind: "choice", read: { value: "/name", text: "/name" } },
    ]);
  });
});

describe("a column", () => {
  it("knows its label, how it is shown, and what the list is sorted by", () => {
    const { columns } = listOf(pageOf("films", "library"), "table");
    expect(columns?.[1]).toEqual({
      label: "fields.LibraryCopy.verdict",
      sort: "verdict",
      value: {
        when: [{ value: { from: "field", at: "/shape" }, in: ["judged", "kept"] }],
        else: {
          value: { from: "field", at: "/hidden_reason" },
          show: "word",
          words: "values.HiddenReason",
        },
        value: { from: "field", at: "/verdict" },
        show: "word",
        words: "values.Verdict",
        looks: "Verdict",
      },
    });
    expect(columns?.[3]).toEqual({
      label: "fields.Holds.bytes",
      value: { value: { from: "field", at: "/holds/bytes" }, show: "bytes" },
    });
  });

  it("shows a time as ago and milliseconds as a duration", () => {
    const { columns } = listOf(pageOf("machines", "runs"), "table");
    expect(columns?.map((one) => one.value && "show" in one.value && one.value.show)).toEqual([
      undefined,
      "word",
      "ago",
      "duration",
      "plain",
    ]);
  });
});

describe("a kind of row", () => {
  it("has the parts of every row beside its own", () => {
    const { kinds } = listOf(
      pageOf("reviews", "needs", (app) => {
        app.pages["needs"].pieces.list.kinds.issue.row = { end: "/reason/since" };
      }),
      "list",
    );
    expect(kinds?.of["issue"]?.row).toMatchObject({
      title: { value: { at: "/item/title" } },
      end: [{ show: "ago" }],
    });
  });
});

describe("a sentence", () => {
  it("is chosen by a field and filled with something shown", () => {
    expect(listOf(pageOf("reviews", "needs"), "list").row?.line).toEqual([
      {
        words: "pages.needs.why",
        by: { from: "field", at: "/reason/code" },
        fill: { fact: { value: { from: "field", at: "/reason/fact" }, show: "plain" } },
      },
    ]);
  });

  it("stands beside a list inside the row", () => {
    expect(listOf(pageOf("films", "entry"), "copies").row?.facts).toEqual([
      {
        words: "pages.entry.theirs",
        fill: {
          groups: {
            each: "/index",
            else: { words: "pages.entry.nothing" },
            most: 3,
            of: { value: { from: "field", at: "/group" }, show: "plain", link: "/url" },
          },
        },
      },
    ]);
  });
});

describe("a choice", () => {
  it("says where the call takes a number", () => {
    const fieldsOf = (type: string): unknown => {
      // The row has it as a text all the same.
      const page = pageOf("machines", "repositories", ({ api }) => {
        api.components.schemas.RepositoryChange.properties.default_profile = { type };
      });
      return listOf(page, "list").edit?.fields;
    };
    expect(fieldsOf("integer")).toEqual([
      expect.not.objectContaining({ number: true }),
      expect.objectContaining({ name: "default_profile", kind: "choice", number: true }),
    ]);
    expect(fieldsOf("string")).toEqual([
      expect.not.objectContaining({ number: true }),
      expect.not.objectContaining({ number: true }),
    ]);
  });

  it("is a number where a fixed list has numbers and says no type", () => {
    const page = pageOf("machines", "repositories", ({ api, words }) => {
      const values = { enum: [1, 2] };
      api.components.schemas.RepositoryChange.properties.default_profile = values;
      api.components.schemas.Repository.properties.default_profile = values;
      words.fields.Repository.default_profile = {
        "": words.fields.Repository.default_profile,
        1: "Small",
        2: "Large",
      };
    });
    expect(listOf(page, "list").edit?.fields[1]).toMatchObject({ number: true });
  });
});

describe("a bar", () => {
  const bar =
    (meter: object) =>
    (app: Sample): void => {
      app.pages["pull"].pieces.facts.items.push({ ...meter, label: "pull.checks_label" });
    };
  it("fits with numbers and a whole, and is only not drawn yet", () => {
    const { faults } = checked(
      "reviews",
      bar({ meter: { good: "/check_counts/passing" }, of: "/check_counts/failing" }),
    );
    expect(faults.filter((one) => one.note !== true).map((one) => one.why)).toEqual([
      "this cannot be drawn yet",
    ]);
  });

  it("has numbers for its parts, and a whole", () => {
    const { faults } = checked("reviews", bar({ meter: { good: "/title" } }));
    expect(faults.filter((one) => one.note !== true).map((one) => one.why)).toEqual([
      'a bar needs "of", the field with the whole',
      "/title is no number",
      "this cannot be drawn yet",
    ]);
  });
});

describe("a call", () => {
  it("has the name of its function and who may make it", () => {
    expect(planOf("films").calls).toMatchObject({
      "library.get": {
        run: "libraryGet",
        reads: true,
        access: { class: "scoped", right: "read" },
      },
      "dismissals.bulk_set": { run: "dismissalsBulkSet", reads: false },
    });
  });
});

describe("the whole plan", () => {
  it("has the codes for somebody who was faster, the shared and the app's own", () => {
    expect(planOf("films").again).toEqual(["stale_version", "finding_changed"]);
    expect(planOf("machines").again).toEqual(["stale_version"]);
  });

  it("has the sentences of the codes its calls answer, the app's own before ui's", () => {
    const { words } = planOf("machines", (app) => {
      app.words.errors = { stale_version: "Changed elsewhere." };
    });
    expect(words["errors.stale_version"]).toBe("Changed elsewhere.");
    expect(words["errors.auth_required"]).toBe("Sign in first.");
    expect(words["errors.timeout"]).toBeUndefined();
  });

  it("has the menu, with a number where there is one", () => {
    expect(planOf("reviews").menu).toEqual([
      {
        page: "needs",
        icon: "inbox",
        label: "pages.needs.title",
        count: { call: "needs.list", args: [], at: "/new_count" },
      },
    ]);
  });
});
