// Plants one fault at a time in a sample, and holds that the checker names it:
// in the right file, and with these words.
import { describe, expect, it } from "vitest";

import { checked, type Sample, type SampleName } from "./test-helpers/samples.ts";

type Case = readonly [what: string, change: (app: Sample) => void, says: string];

const needs = (app: Sample): any => app.pages["needs"];
const items = (app: Sample): any => needs(app).pieces.list;
const pull = (app: Sample): any => app.pages["pull"];
const pullActs = (app: Sample): any => items(app).kinds.pull_request.acts;
const library = (app: Sample): any => app.pages["library"];
const table = (app: Sample): any => library(app).pieces.table;
const repositories = (app: Sample): any => app.pages["repositories"];
const rows = (app: Sample): any => repositories(app).pieces.list;
const task = (app: Sample): any => app.pages["task"];
const schemas = (app: Sample): any => app.api.components.schemas;
const operation = (app: Sample, call: string): any =>
  Object.values(app.api.paths)
    .flatMap((methods: any) => Object.values(methods))
    .find((one: any) => one.operationId === call);

const named = (name: SampleName, file: string, cases: readonly Case[]): void => {
  it.each(cases)(`${name}: %s`, (_what, change, says) => {
    const { faults, plan } = checked(name, change);
    const inFile = faults.filter((one) => one.file === file && one.note !== true);
    expect(inFile.map((one) => one.why)).toContainEqual(expect.stringContaining(says));
    expect(plan).toBeUndefined();
  });
};

describe("a call", () => {
  named("reviews", "pages/needs.json", [
    [
      "the API does not have",
      (a) => (needs(a).data.needs.call = "needs.lst"),
      'no call "needs.lst"',
    ],
    [
      "that changes something, as data",
      (a) => (needs(a).data.needs.call = "pulls.merge"),
      "changes something",
    ],
    ["that only reads, as an act", (a) => (pullActs(a)[3].call = "pulls.get"), "only reads"],
    ["without a value it needs", (a) => delete pullActs(a)[0].with.head_sha, 'needs "head_sha"'],
    [
      "with a value that is none",
      (a) => (pullActs(a)[0].with.path.is = "direct"),
      'no value of "path"',
    ],
    [
      "with a value it does not take",
      (a) => (needs(a).data.needs.with.page = { is: 1 }),
      'takes no "page"',
    ],
    [
      "with the place of a page of rows",
      (a) => (needs(a).data.needs.with.cursor = { is: "x" }),
      'the page sends "cursor" by itself',
    ],
    [
      "that nobody with a browser may make, as data",
      (a) => (operation(a, "needs.list")["x-access"].class = "key"),
      'nobody with a browser may call "needs.list"',
    ],
    [
      "the client does not have",
      (a) => (a.client = a.client.replace("needsListCodes", "needsAllCodes")),
      'no function "needsList"',
    ],
    [
      "with a code that has no sentence",
      (a) => delete a.words.errors.repo_moved,
      'can answer "repo_moved"',
    ],
  ]);
  named("films", "pages/library.json", [
    [
      "with a text for a number",
      (a) => (library(a).data.library.with.limit.is = "many"),
      "has to be integer",
    ],
    [
      "with one value for a list that has no such value",
      (a) => (library(a).data.library.with.verdict = { is: "best" }),
      '"best" is no value of "verdict"',
    ],
    [
      "without a header it needs",
      (a) =>
        operation(a, "dismissals.set").parameters.push({
          name: "If-Match",
          in: "header",
          required: true,
          schema: { type: "string" },
        }),
      '"If-Match" (a header)',
    ],
    [
      "with the bytes of a file for a text",
      (a) => (table(a).acts[0].with.release_key = "/holds/bytes"),
      "has to be string",
    ],
  ]);
  named("tasks", "pages/task.json", [
    [
      "that only an agent may make",
      (a) => (task(a).pieces.head.acts[0].call = "announcements.replace"),
      "nobody with a browser",
    ],
  ]);
  named("machines", "pages/repositories.json", [
    ["without the version it needs", (a) => delete rows(a).edit.with["If-Match"], "(a header)"],
  ]);
});

describe("an option", () => {
  named("reviews", "pages/needs.json", [
    ["with a number for a text", (a) => (needs(a).at = 5), "has to be a text"],
    [
      "at an address the server answers itself",
      (a) => (needs(a).at = "/api/needs"),
      "the server answers /api itself",
    ],
    ["with a text for an object", (a) => (items(a).mark = "new"), "has to be a mark"],
    ["that needs another", (a) => delete items(a).data, 'the piece "list" needs "data"'],
    [
      "with kinds of rows and nothing to tell them apart by",
      (a) => delete items(a).kinds.by,
      'the kinds of rows need "by"',
    ],
    ["of a piece that ui does not have", (a) => (items(a).piece = "lst"), "ui has no piece"],
    ["a piece does not have", (a) => (items(a).colour = "red"), 'has no "colour"'],
    ["another piece has", (a) => (items(a).lines = 3), 'the piece "list" has no "lines"'],
    ["data does not have", (a) => (needs(a).data.needs.onn = "press"), 'has no "onn"'],
    ["an act does not have", (a) => (pullActs(a)[0].frist = true), 'has no "frist"'],
    [
      "something shown does not have",
      (a) => (items(a).row.title.colour = "red"),
      'has no "colour"',
    ],
    ["of the wrong kind", (a) => (items(a).columns = "/item/title"), "has to be a list"],
    [
      "that shows a value in no known way",
      (a) => (items(a).row.lead.show = "big"),
      'nothing is shown as "big"',
    ],
    [
      "that has the name of an object's own method",
      (a) => (items(a).constructor = "x"),
      'has no "constructor"',
    ],
  ]);
  named("machines", "pages/repositories.json", [
    ['"edit" does not have', (a) => (rows(a).edit.bar = 1), 'has no "bar"'],
  ]);
  named("reviews", "app.json", [
    ["app.json does not have", (a) => (a.app.color = "red"), 'has no "color"'],
  ]);
});

describe("a zone", () => {
  named("reviews", "pages/needs.json", [
    [
      "with a piece that stands in another",
      (a) => needs(a).zones.of.push("counts"),
      "stands twice",
    ],
    ["that leaves pieces out", (a) => (needs(a).zones = "list"), "stands in no zone"],
    ["ui does not have", (a) => (needs(a).zones.zone = "pile"), "ui has no zone"],
    [
      "with a piece the page does not have",
      (a) => needs(a).zones.of.push("chart"),
      'no piece "chart"',
    ],
  ]);
});

describe("a tab", () => {
  named("reviews", "pages/needs.json", [
    [
      "without a name",
      (a) => (needs(a).zones = { zone: "tabs", of: ["counts", "filters", "list"] }),
      "is named by its",
    ],
  ]);
});

describe("a field", () => {
  named("tasks", "pages/task.json", [
    [
      "as a title, of what is not read without a part of the address",
      (a) => (task(a).at = "/tasks/:id?"),
      '"task" may not be read',
    ],
  ]);
  named("reviews", "pages/needs.json", [
    ["of data that is not there", (a) => (items(a).data = "needed"), 'no data "needed"'],
    [
      "shown together with a sentence",
      (a) => (items(a).row.title.words = "needs.new"),
      "two things at once",
    ],
    [
      "of a list inside the row that is none",
      (a) => (items(a).row.end = { each: "/item/repo" }),
      "/item/repo is no list",
    ],
    [
      "of a list inside the row, not named",
      (a) => (items(a).row.end = { each: "/offers" }),
      "has fields of its own",
    ],
    [
      "that has no fixed values, to choose a sentence by",
      (a) => (items(a).row.line.by = "/item/repo"),
      "has no fixed values",
    ],
    [
      "of a fixed list that has no name",
      (a) => (schemas(a).Reason.properties.band = { type: "string", enum: ["broken"] }),
      "has no name in the API",
    ],
    ["that is not there", (a) => (items(a).row.title = "/item/titel"), 'there is no "titel"'],
    ["without its slash", (a) => (items(a).row.title = "title"), "a field begins with /"],
    [
      "shown as what it is not",
      (a) => (items(a).row.facts[2] = { field: "/item/repo", show: "bytes" }),
      "does not fit",
    ],
    ["that is a whole object", (a) => (items(a).row.end = "/item"), "is a whole object"],
    [
      "that can be missing, as a key",
      (a) => (items(a).key = "/item/number"),
      "cannot tell rows apart",
    ],
    [
      "that can be missing, as a title",
      (a) => (items(a).row.title = "/item/number"),
      "something has to stand",
    ],
    [
      "that is a number, as an address outside",
      (a) => (items(a).row.title.link = "/item/number"),
      "an address is a text",
    ],
    ["compared with what it cannot be", (a) => (items(a).mark.new.is = "yes"), '"yes" is no value'],
    ["compared with nothing", (a) => delete items(a).mark.new.is, "compares with nothing"],
    [
      "that is a text, over a number",
      (a) => (items(a).mark.new = { field: "/item/repo", over: 3 }),
      "is no number",
    ],
    ["for a kind of row that is none", (a) => (items(a).kinds.gist = {}), '"gist" is no value'],
    [
      "from two places at once",
      (a) => (needs(a).data.needs.with.limit = { is: 50, path: "id" }),
      "two places at once",
    ],
    [
      "from an answer before the act",
      (a) => (pullActs(a)[3].with.id = { answer: "/id" }),
      'only in "then"',
    ],
    [
      "from an offer nobody makes",
      (a) => (needs(a).pieces.counts.when = { field: { offer: "/queue" }, is: true }),
      "no offers",
    ],
  ]);
  named("films", "pages/library.json", [
    [
      "for several rows with the field of one",
      (a) => (table(a).many[0].with.items = "/title"),
      "/title: there is no single thing here",
    ],
    [
      "for several rows whose question shows the field of one",
      (a) => (table(a).many[0].ask = { words: "library.kept", facts: ["/title"] }),
      "/title: there is no single thing here",
    ],
    [
      "for several rows that chooses a sentence by the field of one",
      (a) =>
        (table(a).many[0].ask = {
          words: "library.kept",
          facts: [{ words: "library.kept", by: "/shape", label: "library.kept" }],
        }),
      "/shape: there is no single thing here",
    ],
    [
      "for several rows that copies the field of one",
      (a) => table(a).many.push({ copy: "/title" }),
      "/title: there is no single thing here",
    ],
    [
      "of a chosen row that is not there",
      (a) => (table(a).many[0].with.items.each.release_key = "/titel"),
      'there is no "titel"',
    ],
    [
      "a chosen row has to send",
      (a) => delete table(a).many[0].with.items.each.release_key,
      "each row has to send",
    ],
    [
      "a chosen row sends and nobody takes",
      (a) => (table(a).many[0].with.items.each.title = "/title"),
      'takes no "title" for a row',
    ],
    ["that a chosen row can lack", (a) => delete table(a).many[0].one, "can be missing"],
    [
      "of an answer that is not on the page",
      (a) => (library(a).data.library.with.limit = { field: "/total", of: "counting" }),
      'no data "counting"',
    ],
  ]);
  named("machines", "pages/runs.json", [
    [
      "whose last way out can be missing",
      (a) => delete a.pages["runs"].pieces.table.columns[0].title.else.else,
      "something has to stand",
    ],
  ]);
  named("reviews", "pages/pull.json", [
    [
      "the address does not have",
      (a) => (pull(a).data.pull.with.id.path = "number"),
      'has no ":number"',
    ],
  ]);
  named("reviews", "pages/pull.json", [
    [
      "of an answer the title does not name",
      (a) => (pull(a).title = "/title"),
      "no single thing here to take a field from",
    ],
    [
      "without a label, as a fact",
      (a) => delete pull(a).pieces.facts.items[5].label,
      "has no label",
    ],
    [
      "that a text does not name",
      (a) => delete pull(a).pieces.text.text,
      'the piece "text" needs "text"',
    ],
  ]);
  named("films", "pages/library.json", [
    [
      "of rows chosen in a piece that is not there",
      (a) => (table(a).many[0].with.items.chosen = "rows"),
      'no piece "rows"',
    ],
    [
      "of rows chosen where none can be",
      (a) => (table(a).many[0].with.items.chosen = "filters"),
      'nothing can be chosen in "filters"',
    ],
  ]);
});

describe("a list", () => {
  named("films", "pages/library.json", [
    ["without a title", (a) => (table(a).columns[0] = "/title"), "one column has to be the title"],
    [
      "with an act that takes back none",
      (a) => (table(a).acts[0].undo = "dismissals.undo"),
      '"undo" names',
    ],
    [
      "for several rows, taken back by one for a single row",
      (a) => (table(a).many[0].undo = "dismissals.clear"),
      "no act beside this one has that name",
    ],
    [
      "taken back in a message, with facts in a dialog",
      (a) => (table(a).acts[0].then.facts = { answer: "/outcome" }),
      '"facts" are shown in a dialog',
    ],
    [
      "for one row that sends what is chosen in the list",
      (a) =>
        table(a).acts.push({
          call: "dismissals.bulk_set",
          with: { items: { chosen: "table", each: { film_id: "/film_id" } } },
        }),
      'known only to an act in its own "many"',
    ],
    [
      "with an act that can be taken back and says nothing",
      (a) => delete table(a).acts[0].then,
      "says what was done",
    ],
    [
      "that asks before what can be taken back",
      (a) => (table(a).acts[0].ask = { words: "entry" }),
      'leave out "ask"',
    ],
    [
      "that sends changed rows without edit",
      (a) => (table(a).many[0].with.items = { changed: { film_id: "/film_id" } }),
      'only "edit" sends',
    ],
    [
      "with acts for several, and none can be chosen",
      (a) => delete table(a).choose,
      '"many" needs',
    ],
    [
      "with an act for several that stands for none",
      (a) => (table(a).many[0].one = "dismissals.clear.all"),
      '"one" names',
    ],
    ["without a key", (a) => delete table(a).key, 'needs "key"'],
    ["that says nothing when it is empty", (a) => delete table(a).empty, 'needs "empty"'],
    ["whose rows are no list", (a) => (table(a).rows = "/total"), "/total is no list"],
    [
      "drawn as a tree without a parent",
      (a) => (table(a).as = ["table", "tree"]),
      'a tree needs "parent"',
    ],
  ]);
  named("machines", "pages/repositories.json", [
    [
      "that edits a field that is not there",
      (a) => (rows(a).edit.fields[0].field = "/serve"),
      'there is no "serve"',
    ],
    ["that edits a free text", (a) => delete rows(a).edit.fields[1].from, "is a free text"],
    ["that edits what no column shows", (a) => rows(a).columns.pop(), "no column shows it"],
    [
      "whose changed rows lack a value",
      (a) => (rows(a).edit.with.changes.changed = {}),
      "each row has to send",
    ],
    [
      "closed on a value that is none",
      (a) => (rows(a).edit.fields[0].closed.when.is = "hidden"),
      "no value of /visibility",
    ],
    [
      "that counts what is no yes or no",
      (a) => (rows(a).by.count.field = "/jobs_30_days"),
      "cannot be counted",
    ],
  ]);
});

describe("a question", () => {
  named("reviews", "pages/needs.json", [
    [
      "with choices from an offer that is no list",
      (a) => (pullActs(a)[1].ask.fields[0].from = { offer: "/queue" }),
      "/queue is no list",
    ],
    [
      "with choices from nowhere",
      (a) => (pullActs(a)[1].ask.fields[0].from = { call: "owners.list" }),
      "choices come from",
    ],
    [
      "with a field for a whole list",
      (a) => {
        schemas(a).Labels = { type: "array", items: { type: "string" } };
        operation(a, "pulls.merge").parameters.push({
          name: "labels",
          in: "query",
          schema: schemas(a).Labels,
        });
        pullActs(a)[1].ask.fields.push("labels");
      },
      "a question has no field for that",
    ],
    [
      "before an act that does two things",
      (a) => (pullActs(a)[1].copy = "/item/id"),
      "an act does one thing",
    ],
    [
      "that leaves out what is read and sent",
      (a) => pullActs(a)[0].ask.facts.pop(),
      "the question does not show it",
    ],
    [
      "that hides it until somebody presses",
      (a) => (pullActs(a)[0].ask.facts = { read: "/head_sha", show: "secret" }),
      "the question does not show it",
    ],
    [
      "that shows it only sometimes",
      (a) => (pullActs(a)[0].ask.facts[1].when = { field: "/reason/new", is: true }),
      "or only sometimes",
    ],
    [
      "with choices by a field that is not there",
      (a) => (pullActs(a)[1].ask.fields[0].from = { call: "owners.list", value: "/nam" }),
      'there is no "nam"',
    ],
    [
      "with choices from a call that lacks a value",
      (a) => (pullActs(a)[1].ask.fields[0].from = { call: "pulls.get", value: "/id" }),
      'needs "id"',
    ],
    [
      "with choices from an act",
      (a) => (pullActs(a)[1].ask.fields[0].from = { call: "pulls.close", value: "/id" }),
      "changes something",
    ],
    [
      "with a field the call does not take",
      (a) => (pullActs(a)[1].ask.fields[0].name = "way"),
      'takes no "way"',
    ],
    [
      "of an act that happens on opening",
      (a) => (pullActs(a)[3].on = "open"),
      "this act is pressed",
    ],
    [
      "without its button",
      (a) => delete a.words.pages.needs.close.press,
      'no word "pages.needs.close.press"',
    ],
  ]);
  named("machines", "pages/repositories.json", [
    [
      "or a message that would say a secret",
      (a) =>
        (schemas(a).RepositoriesSaved.properties.draining = { type: "string", format: "password" }),
      "a message says no secret",
    ],
    [
      "or a message that names a field to hide",
      (a) => (rows(a).edit.then.with.n = { answer: "/draining", show: "secret" }),
      "a message says no secret",
    ],
  ]);
});

describe("an offer", () => {
  named("reviews", "pages/needs.json", [
    [
      "blocked for a reason in free text",
      (a) => (schemas(a).Offer.properties.blocked = { type: "string" }),
      "free text",
    ],
    [
      "blocked for a reason no call answers with",
      (a) => {
        schemas(a).Blocked.enum.push("too_late");
        a.words.errors.too_late = "Too late.";
      },
      "none of these calls answers with it",
    ],
  ]);
});

describe("a way to a page", () => {
  named("reviews", "pages/needs.json", [
    [
      "with search terms the API does not name",
      (a) => {
        schemas(a).Need.properties.terms = { type: "object" };
        items(a).go = { page: "needs", terms: "/terms" };
      },
      "does not say which search terms",
    ],
    [
      "the app does not have",
      (a) => (items(a).kinds.pull_request.go.page = "pul"),
      'no page "pul"',
    ],
    [
      "without what its address needs",
      (a) => (items(a).kinds.pull_request.go.with = {}),
      'needs "id"',
    ],
    [
      "without what a page that has no address needs",
      (a) => {
        delete pull(a).at;
        items(a).kinds.pull_request.go.with = {};
      },
      'needs "id"',
    ],
    [
      "with what it does not take",
      (a) => (items(a).kinds.pull_request.go.with.number = "/item/number"),
      'takes no "number"',
    ],
    [
      "with search terms the other page does not have",
      (a) => {
        schemas(a).Need.properties.terms = {
          type: "object",
          properties: { colour: { type: "string" } },
        };
        items(a).go = { page: "needs", terms: "/terms" };
      },
      'no search term "colour"',
    ],
  ]);
});

describe("the title of a page", () => {
  named("tasks", "pages/tasks.json", [
    ["has a word", (a) => delete a.words.pages.tasks.title, 'no word "pages.tasks.title"'],
  ]);
});

describe("a way to a page of ui", () => {
  named("tasks", "pages/task.json", [
    [
      "to a section that is not there",
      (a) => (task(a).pieces.head.back = { page: "settings", with: { section: { is: "poeple" } } }),
      'the settings have no section "poeple"',
    ],
    [
      "with something it does not take",
      (a) => (task(a).pieces.head.back = { page: "settings", with: { tab: { is: "about" } } }),
      '"settings" takes no "tab"',
    ],
    [
      "with search terms",
      (a) => (task(a).pieces.head.back = { page: "settings", terms: "/filter" }),
      '"settings" takes no search terms',
    ],
  ]);
});

describe("where a page stands", () => {
  named("reviews", "pages/pull.json", [
    [
      "nowhere",
      (a) => {
        delete pull(a).stands;
        delete pull(a).at;
      },
      "neither an address",
    ],
    ["in a page the app does not have", (a) => (pull(a).stands.in = ["neds"]), 'no page "neds"'],
    [
      "in one that needs more, opened by its address",
      (a) => (needs(a).at = "/needs/:owner"),
      "opened by its address",
    ],
    [
      "as what no page can stand",
      (a) => (pull(a).stands.as = "drawer"),
      'no page stands as "drawer"',
    ],
    ["as a part of a page of the app", (a) => (pull(a).stands.as = "part"), "in the settings"],
    [
      "beside a page of ui",
      (a) => (pull(a).stands = { in: "settings", as: "beside" }),
      "in the settings",
    ],
    ["at the address of another", (a) => (pull(a).at = "/"), "answers some of the same addresses"],
    ["at an address without its slash", (a) => (pull(a).at = "pull/:id"), "begins with /"],
    [
      "in the file of another",
      (a) => (pull(a).page = "request"),
      'the page "request" stands in the file of "pull"',
    ],
  ]);
  named("reviews", "pages/needs.json", [
    [
      "with an act that nobody presses and nothing starts",
      (a) => (needs(a).acts = [{ call: "pulls.close", with: { id: { is: "1" } } }]),
      "on opening or on leaving",
    ],
  ]);
});

describe("search terms", () => {
  named("reviews", "pages/needs.json", [
    [
      "none, and filters for them",
      (a) => {
        delete needs(a).data.needs.address;
        delete needs(a).pieces.filters.terms;
      },
      "nothing to filter",
    ],
    [
      "set to what is none",
      (a) => (needs(a).pieces.counts.items[0].sets.band = "brokn"),
      '"brokn" is no value',
    ],
    [
      "set and not in the address",
      (a) => (needs(a).pieces.counts.items[0].sets = { muted: "true" }),
      '"muted" does not stand in the address',
    ],
    [
      "the call does not take",
      (a) => needs(a).data.needs.address.push("colour"),
      'takes no "colour"',
    ],
    [
      "in the filters and not in the address",
      (a) => needs(a).pieces.filters.terms.push("muted"),
      '"muted" does not stand in the address',
    ],
  ]);
  named("films", "pages/library.json", [
    [
      "with the numbers of another search",
      (a) => delete library(a).data.counts.same_as,
      "does not take the search terms",
    ],
    [
      "of data that is not there",
      (a) => (library(a).data.counts.same_as = "books"),
      'no data "books"',
    ],
    [
      "with numbers that are not there",
      (a) => delete schemas(a).LibraryCounts.properties.facets,
      'there is no "facets"',
    ],
  ]);
  named("films", "pages/library.json", [
    [
      "with the numbers of data that is not there",
      (a) => (library(a).pieces.filters.counts = "sums"),
      'no data "sums"',
    ],
    [
      "the other call does not take",
      (a) => (library(a).data.library.address = ["sort"]),
      "takes none of the search terms",
    ],
  ]);
});

describe("a value of the page", () => {
  const draft = (a: Sample): void => {
    pull(a).values = { draft: { start: { field: "/title", of: "pull" }, unsaved: true } };
    pull(a).pieces.text.into = "draft";
    pull(a).pieces.facts.items.push({ value: "draft", label: "pull.labels" });
  };
  it("fits when a piece changes it and another takes it, and is only not drawn yet", () => {
    const { faults } = checked("reviews", draft);
    expect(faults.filter(({ note }) => note !== true)).toEqual(
      ["/pieces/text/into", "/values"].map((at) => ({
        file: "pages/pull.json",
        at,
        why: "this cannot be drawn yet",
      })),
    );
  });
  named("reviews", "pages/pull.json", [
    [
      "that nobody takes",
      (a) => {
        draft(a);
        pull(a).pieces.facts.items.pop();
      },
      'nobody takes the value "draft"',
    ],
    [
      "that no piece changes",
      (a) => {
        draft(a);
        delete pull(a).pieces.text.into;
      },
      'no piece changes the value "draft"',
    ],
    [
      "the page does not have",
      (a) => pull(a).pieces.facts.items.push({ value: "draft", label: "pull.labels" }),
      'the page has no value "draft"',
    ],
    [
      "the page does not have, to change",
      (a) => (pull(a).pieces.text.into = "draft"),
      'no value "draft" to change',
    ],
    [
      "that starts from the call that takes it",
      (a) => {
        draft(a);
        pull(a).data.pull.with.id = { value: "draft" };
      },
      'comes from "pull" itself',
    ],
    [
      "that starts from a field that is not there",
      (a) => {
        draft(a);
        pull(a).values.draft.start.field = "/titel";
      },
      'there is no "titel"',
    ],
  ]);
});

describe("app.json", () => {
  named("reviews", "app.json", [
    [
      "whose home is of somebody else",
      (a) => (a.app.home = "left/page"),
      '"left/page" is no module of a package @cplieger/*',
    ],
    [
      "whose home is a file",
      (a) => (a.app.home = { module: "@cplieger/../x" }),
      "is no module of a package @cplieger/*",
    ],
    [
      "whose home asks for a picture ahead",
      (a) => (a.app.home = { module: "@cplieger/moon/page", ahead: ["fonts/moon.woff2"] }),
      '"fonts/moon.woff2" is no font',
    ],
    [
      "whose home gets another name than the app",
      (a) => (a.app.home = { module: "@cplieger/moon/page", with: { name: "Moon" } }),
      "the name of the app is given to the home by itself",
    ],
    [
      "whose home makes calls that there are none of",
      (a) => (a.app.home = { module: "@cplieger/moon/page", calls: ["films", "tides"] }),
      'the API has no call of the area "tides"',
    ],
    [
      "whose home makes a call that the client has no function for",
      (a) => {
        a.api.paths["/api/tides"] = { get: { operationId: "tides.list" } };
        a.app.home = { module: "@cplieger/moon/page", calls: ["tides"] };
      },
      'the generated client has no function for "tides.list"',
    ],
    ["whose home names no module", (a) => (a.app.home = {}), 'a home needs "module"'],
    ["has a tone ui does not have", (a) => (a.app.looks.Band.broken.tone = "purple"), "no tone"],
    ["has an icon ui does not have", (a) => (a.app.looks.ItemKind.issue.icon = "bug-3"), "no icon"],
    ["gives a look to a list that is none", (a) => (a.app.looks.Bnd = {}), 'no list "Bnd"'],
    [
      "gives a look to a value that is none",
      (a) => (a.app.looks.Band.brokn = {}),
      '"brokn" is no value of Band',
    ],
    [
      "gives a look to a word that is none",
      (a) => (a.app.looks.words["pages.needs.nw"] = {}),
      'no word "pages.needs.nw"',
    ],
    ["has a menu with a page that is none", (a) => (a.app.menu[0].page = "neds"), 'no page "neds"'],
    [
      "has a menu with an icon that is none",
      (a) => (a.app.menu[0].icon = "inbx"),
      'no icon "inbx"',
    ],
    [
      "has a menu with a page that needs more",
      (a) => a.app.menu.push({ page: "pull", icon: "inbox", words: "needs.title" }),
      'needs "id", so the menu cannot open it',
    ],
    [
      "counts what is no number",
      (a) => (a.app.menu[0].count.field = "/items"),
      "/items is no number",
    ],
    ["is behind the format", (a) => (a.app.format = 0), "written in format 0"],
    [
      "helps with a code nobody answers",
      (a) => (a.app.errors = { too_late: { go: "needs" } }),
      'answers with "too_late"',
    ],
    [
      "helps with a page that is none",
      (a) => (a.app.errors = { repo_moved: { go: "help" } }),
      'no page "help"',
    ],
  ]);
  named("reviews", "pages/needs.json", [
    [
      "has no icon where a page shows one",
      (a) => delete a.app.looks.ItemKind.alert,
      "no icon for ItemKind.alert",
    ],
  ]);
});

describe("the words", () => {
  named("reviews", "pages/needs.json", [
    [
      "lack one for a value of a list",
      (a) => delete a.words.values.Band.stale,
      'no word "values.Band.stale"',
    ],
    [
      "lack one for an act",
      (a) => delete a.words.acts["issues.close"],
      'no word "acts.issues.close"',
    ],
    [
      "have a name that a missing field leaves empty",
      (a) => delete items(a).row.facts[1].when,
      "/item/number can be missing",
    ],
    [
      "have a name filled only sometimes",
      (a) =>
        (items(a).row.line.with.fact = {
          field: "/reason/fact",
          when: { field: "/reason/new", is: true },
        }),
      "stands here only sometimes",
    ],
    [
      "have a name nothing fills",
      (a) => (a.words.pages.needs.number = "#{number}"),
      "nothing fills it",
    ],
  ]);
  named("machines", "pages/repositories.json", [
    [
      "have a name a count does not fill",
      (a) => (a.words.pages.repositories.count = "{n} of {total}"),
      "nothing fills it",
    ],
    [
      "lack one for a field",
      (a) => delete a.words.fields.Repository.state,
      'no word "fields.Repository.state"',
    ],
  ]);
  named("reviews", "words/en.json", [
    ["leave a bracket open", (a) => (a.words.pages.needs.number = "#{n"), "left open"],
    [
      "have one nobody uses",
      (a) => (a.words.pages.needs.old = "Old"),
      'nobody uses the word "pages.needs.old"',
    ],
    [
      "have one for a value the API no longer has",
      (a) => (a.words.values.Band.gone = "Gone"),
      'nobody uses the word "values.Band.gone"',
    ],
    [
      "have one twice",
      (a) => (a.words.pages["needs.title"] = "Needs"),
      'two words "pages.needs.title"',
    ],
    ["have one that is no text", (a) => (a.words.pages.needs.title = 5), "has to be a text"],
  ]);
});

describe("the files of the API", () => {
  named("reviews", "client.gen.ts", [
    [
      "are of two versions",
      (a) => (a.api.info.version = "3.5"),
      "the client is of version 3.4, the API document of 3.5",
    ],
  ]);
  named("reviews", "openapi.json", [
    ["are no API document", (a) => (a.api = { items: [] }), "is no API document"],
  ]);
});

describe("what is shown", () => {
  named("reviews", "pages/pull.json", [
    [
      "is a secret of the API, and the page says how",
      (a) => {
        schemas(a).PullDetail.properties.author = { type: "string", format: "password" };
        pull(a).pieces.facts.items[0] = { field: "/author", show: "plain" };
      },
      "/author is a secret",
    ],
    [
      "is a secret that leads somewhere",
      (a) => {
        schemas(a).PullDetail.properties.web_url = { type: "string", writeOnly: true };
        pull(a).pieces.facts.items[0] = { field: "/author", link: "/web_url" };
      },
      "/web_url is a secret",
    ],
    [
      "is a part of a list with no room for one",
      (a) => (pull(a).pieces.facts.items[5].most = 0),
      "at least one has to be shown",
    ],
    ["is none of its facts", (a) => delete pull(a).pieces.facts.items, 'needs "items"'],
  ]);

  const counts = (n: unknown) => (a: Sample) => {
    a.words.pages.pull.checks = "{n, plural, one {# check} other {# checks}}";
    pull(a).pieces.facts.items[4].with = { n };
  };
  it("is a number where a sentence has forms for one", () => {
    const { faults } = checked("reviews", counts("/check_counts/passing"));
    expect(faults.filter(({ note }) => note !== true)).toEqual([]);
  });
  named("reviews", "pages/pull.json", [
    ["is counted and no number", counts("/title"), "a form for each number"],
    [
      "is counted, with a sentence in its place",
      counts({ field: "/check_counts/passing", else: { words: "pull.no_text" } }),
      "a form for each number",
    ],
    [
      "is counted, with a part of the address in its place",
      counts({
        field: "/check_counts/passing",
        else: { field: "/check_counts/failing", else: { path: "id" } },
      }),
      "a form for each number",
    ],
  ]);
});

describe("a secret of the API", () => {
  named("films", "pages/library.json", [
    [
      "that a button copies",
      (a) => {
        schemas(a).LibraryCopy.properties.release_key.format = "password";
        table(a).acts.push({ copy: "/release_key" });
      },
      "/release_key is a secret",
    ],
  ]);
  named("machines", "pages/repositories.json", [
    [
      "that stands among the choices",
      (a) => (schemas(a).Profile.properties.name.format = "password"),
      "/name is a secret",
    ],
  ]);
});

describe("a filter by free texts", () => {
  named("reviews", "pages/needs.json", [
    [
      "that no answer counts",
      (a) => delete schemas(a).NeedsList.properties.facets,
      '"owner" takes any text',
    ],
    [
      "that is not among what is counted",
      (a) => (schemas(a).Facets = { type: "object", properties: { band: { type: "object" } } }),
      '"owner" takes any text',
    ],
  ]);
});

describe("the name of the app", () => {
  named("films", "app.json", [
    ["that an install dialog cuts", (a) => (a.app.name = "F".repeat(46)), "has 1 to 45"],
    ["with a space at its end", (a) => (a.app.name = "Films "), "has 1 to 45"],
  ]);
});

describe("several faults", () => {
  it("are all named at once, sorted by their file", () => {
    const { faults } = checked("reviews", (a) => {
      pull(a).pieces = [];
      items(a).colour = "red";
      items(a).row.end = "/nothing";
      a.app.color = "red";
    });
    expect(faults.map((one) => `${one.file} ${one.at}`)).toEqual([
      "app.json /color",
      "app.json /looks/words",
      "pages/needs.json /pieces/list",
      "pages/needs.json /pieces/list/colour",
      "pages/needs.json /pieces/list/row/end/0",
      "pages/pull.json /pieces",
    ]);
  });
});
