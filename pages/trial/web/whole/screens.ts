/** The screens of the app itself; the ready ones come by themselves. */
import { screensFor, type Needed } from "@cplieger/ui/pages/screens";
import type { Calls, CODES, FIELD_CODES, WORDS } from "./api.gen.js";
import { words } from "./words.js";

words satisfies Needed<typeof WORDS, typeof CODES, typeof FIELD_CODES, Calls>;
const {
  list,
  form,
  first: firstOf,
  links: linksOf,
} = screensFor<Calls, typeof WORDS, typeof words>();

/** Where one gets what a setting asks for. */
export const links = linksOf({ "set.search.sites.key.get": "https://example.org/account/keys" });

/** What a new Trial is asked at first. */
export const first = firstOf("shelf", "search");

export const screens = {
  titles: list({
    path: "/",
    icon: "library",
    heading: "titles.heading",
    call: "titles.list",
    sort: { by: "sort", values: "SortBy" },
    filters: [{ by: "language", values: "Language", heading: "filter.language" }],
    id: "id",
    title: "name",
    facts: ["titles.about"],
    opens: { screen: "title", id: "id" },
    press: { word: "titles.find", icon: "search", call: "search.start", with: { title: "id" } },
  }),
  title: form({
    path: "/titles/:id",
    back: "titles",
    read: "titles.get",
    save: "titles.save",
    title: "name",
    facts: ["titles.about"],
    press: { word: "titles.find", icon: "search", call: "search.start", with: { title: "id" } },
    fields: [
      { name: "name", word: "title.name" },
      { name: "season", word: "title.season" },
      { name: "language", word: "title.language" },
      { name: "tags", word: "title.tags" },
      { name: "note", word: "title.note", long: true },
    ],
  }),
};
