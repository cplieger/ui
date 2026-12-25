/** What must not compile. Each `@ts-expect-error` fails the type check when
 *  the line under it is accepted. Never bundled, never run. */
import { link } from "./draw.js";
import { screensFor, type Needed } from "./screens.js";

interface Calls {
  "titles.list": {
    in: {
      limit?: number;
      next?: string;
      search?: string;
      state?: ("done" | "gaps")[];
      only?: "done" | "gaps";
      years?: number[];
      nothing?: null;
    };
    out: { items: Calls["titles.get"]["out"][]; next: string | null };
  };
  "titles.get": {
    in: { id: number };
    out: { id: number; name: string; have: number; state: "done" | "gaps" };
  };
  "titles.save": { in: { id: number; body: { name: string } }; out: Calls["titles.get"]["out"] };
  "titles.save_more": {
    in: { id: number; body: { name: string; have?: number } };
    out: Calls["titles.get"]["out"];
  };
  "titles.save_new": {
    in: { id: number; body: { name: string; colour: string } };
    out: Calls["titles.get"]["out"];
  };
  "titles.search": { in: { id: number }; out: Calls["titles.get"]["out"] };
}
interface Words_ {
  State: readonly ["done", "gaps"];
}
const _words = {
  "a.title": "Titles",
  "a.have": "{have, number} there",
  "a.year": "From {year}",
  "a.press": "Search",
} as const;
const { list, form } = screensFor<Calls, Words_, typeof _words>();
const base = {
  path: "/",
  icon: "library",
  heading: "a.title",
  call: "titles.list",
  id: "id",
  title: "name",
} as const;

list({
  ...base,
  facts: ["a.have"],
  search: "search",
  filters: [{ by: "state", values: "State", heading: "a.title" }],
  state: { field: "state", looks: { done: "success", gaps: "warning" } },
  press: { word: "a.press", call: "titles.search", with: { id: "id" }, not: { state: ["done"] } },
});
const one = {
  path: "/:id",
  back: "titles",
  read: "titles.get",
  save: "titles.save",
  title: "name",
} as const;
form({ ...one, fields: [{ name: "name", word: "a.title" }] });
form({
  ...one,
  save: "titles.save_more",
  fields: [{ name: "name", word: "a.title" }],
  keeps: { have: true },
});

// @ts-expect-error a field the entry does not have
list({ ...base, title: "nme" });
// @ts-expect-error a call that gives no list
list({ ...base, call: "titles.get" });
// @ts-expect-error a word nobody wrote
list({ ...base, heading: "a.titel" });
// @ts-expect-error an icon the stylesheets do not draw
list({ ...base, icon: "anchor" });
// @ts-expect-error a sentence that needs a value the entry does not have
list({ ...base, facts: ["a.year"] });
// @ts-expect-error a filter the call does not take
list({ ...base, filters: [{ by: "colour", values: "State", heading: "a.title" }] });
// @ts-expect-error a filter whose input takes one value alone
list({ ...base, filters: [{ by: "only", values: "State", heading: "a.title" }] });
list({ ...base, sort: { by: "only", values: "State" } });
// @ts-expect-error a sorting whose input takes other words
list({ ...base, sort: { by: "years", values: "State" } });
// @ts-expect-error a filter whose input takes numbers
list({ ...base, filters: [{ by: "years", values: "State", heading: "a.title" }] });
// @ts-expect-error a filter whose input takes nothing
list({ ...base, filters: [{ by: "nothing", values: "State", heading: "a.title" }] });
// @ts-expect-error a state without a look
list({ ...base, state: { field: "state", looks: { done: "success" } } });
// @ts-expect-error a press whose input comes from a field of another type
list({ ...base, press: { word: "a.press", call: "titles.search", with: { id: "name" } } });
// @ts-expect-error a press that leaves out what its call needs
list({ ...base, press: { word: "a.press", call: "titles.search", with: {} } });
// @ts-expect-error a field the save does not take
form({ ...one, fields: [{ name: "have", word: "a.title" }] });
// @ts-expect-error a field with an option there is not
form({ ...one, fields: [{ name: "name", word: "a.title", lnog: true }] });
declare const either:
  | { readonly name: "name"; readonly word: "a.title" }
  | { readonly name: "name"; readonly word: "a.title"; readonly lnog: true };
// @ts-expect-error a field that has such an option in one of its forms
form({ ...one, fields: [either] });
// @ts-expect-error a form that hides that it does not show something the save takes
form({ ...one, save: "titles.save_more", fields: [{ name: "name", word: "a.title" }] });
form({
  ...one,
  save: "titles.save_new",
  fields: [{ name: "name", word: "a.title" }],
  // @ts-expect-error something to be saved that was never read
  keeps: { colour: true },
});
// @ts-expect-error an address nobody checked
link("javascript:alert(1)", {});
// @ts-expect-error a known word of a field without a sentence
({ "State.done": "Done" }) satisfies Needed<Words_, object>;
// @ts-expect-error a refusal of the app without a sentence
({ "State.done": "Done", "State.gaps": "Gaps" }) satisfies Needed<Words_, { no_such_title: 1 }>;
// @ts-expect-error a fault of a field without a sentence
({ "State.done": "Done", "State.gaps": "Gaps" }) satisfies Needed<
  Words_,
  object,
  { not_a_colour: 1 }
>;
