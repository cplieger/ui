// The page of a sample app, drawn from the plan the checker makes of it.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page as view, userEvent } from "vitest/browser";

import { useSystemSheet } from "../../../src/system/test-helpers/css.js";
import client from "../check/testdata/films/client.gen.ts?raw";
import api from "../check/testdata/films/openapi.json";
import appFile from "../check/testdata/films/app.json";
import entry from "../check/testdata/films/pages/entry.json";
import library from "../check/testdata/films/pages/library.json";
import words from "../check/testdata/films/words/en.json";
import type { Answer } from "./calls.ts";
import { list } from "./pieces/list.ts";
import { filters } from "./pieces/parts.ts";
import { done, opened, planOf, refused, type Args } from "./test-helpers/sample.ts";

useSystemSheet();

const plan = planOf({ app: appFile, pages: { entry, library }, words, api, client });

interface Film {
  readonly id: string;
  readonly film_id: number;
  readonly title: string;
  readonly dismissal?: object;
}
const film = (id: number, title: string): Film => ({
  id: String(id),
  film_id: id,
  title,
});
/** What a row of the library has beside its film. */
const rest = {
  source: "movies",
  shape: "judged",
  verdict: "no_file",
  action: "better_release",
  holds: { bytes: 0 },
  state_since: "2026-12-29T10:00:00Z",
  last_change: "added",
  release_key: "key",
  new: false,
  year: 1995,
};
let host: HTMLElement;
let life: AbortController;
beforeEach(() => {
  host = document.createElement("div");
  host.style.width = "1100px";
  document.body.append(host);
  life = new AbortController();
});
afterEach(() => {
  life.abort();
  host.remove();
});

/** The page over a server with `films`, two a page. */
function open(films: Film[]) {
  let failure: Answer | undefined;
  const dismiss = ({ film_id: id }: Args): "dismissed" | "not_found" => {
    const at = films.findIndex((one) => one.film_id === id);
    if (at < 0) {
      return "not_found";
    }
    films[at] = { ...films[at]!, dismissal: {} };
    return "dismissed";
  };
  const answer = (call: string, args: Args): Answer => {
    switch (call) {
      case "library.get": {
        const q = String(args["q"] ?? "").toLowerCase();
        const all = films.filter((one) => one.title.toLowerCase().includes(q));
        const from = Number(args["cursor"] ?? 0);
        return done({
          items: all.slice(from, from + 2).map((one) => ({ ...rest, ...one })),
          total: all.length,
          ...(from + 2 < all.length && { next_cursor: String(from + 2) }),
        });
      }
      case "library.counts":
        return done({ facets: { source: { movies: films.length } } });
      case "dismissals.set":
        dismiss(args);
        return done({});
      case "dismissals.bulk_set": {
        const { items } = args["body"] as { items: Args[] };
        return done({ items: items.map((one) => ({ outcome: dismiss(one) })), skipped: 0 });
      }
      default: {
        const at = films.findIndex((one) => one.film_id === args["film_id"]);
        const { dismissal: _dismissal, ...shown } = films[at]!;
        films[at] = shown;
        return done(undefined);
      }
    }
  };
  const page = opened(host, {
    plan,
    page: "library",
    makers: { list, filters },
    answer: (call, args) => failure ?? answer(call, args),
    signal: life.signal,
  });
  return { ...page, fails: (with_: Answer | undefined) => (failure = with_) };
}

const titles = (): string[] => [...host.querySelectorAll("tbody a")].map((one) => one.textContent);
const button = (words_: string): HTMLButtonElement =>
  [...host.querySelectorAll("button")].find(
    (one) => (one.getAttribute("aria-label") ?? one.textContent) === words_,
  )!;
const until = (check_: () => void): Promise<void> => vi.waitFor(check_, { timeout: 3000 });

describe("a page", () => {
  test("shows what its calls answer, in the app's words and with ways to the other pages", async () => {
    const { calls, go } = open([film(1, "Heat"), film(2, "Alien"), film(3, "Ran")]);
    go("/library");
    await until(() => expect(titles()).toEqual(["Heat", "Alien"]));
    expect(calls.map(({ call }) => call).toSorted()).toEqual(["library.counts", "library.get"]);
    expect(host.querySelector("tbody a")?.getAttribute("href")).toBe("/entry/1");
    const row = host.querySelector("tbody tr");
    expect(row?.textContent).toContain("No file");
    expect(row?.textContent).toContain("Better release");
    expect(row?.querySelector("[data-tone=danger]")).not.toBeNull();
    expect(row?.querySelector("time")).not.toBeNull();
    expect(host.querySelector(".cp-badge")?.textContent).toBe("3");
    expect(host.querySelector("h1")?.textContent).toBe("Library");
    expect(document.title).toBe("Library");
  });

  test("shows the next page of its table in place of the first, as a step for Back", async () => {
    const { go, steps } = open([film(1, "Heat"), film(2, "Alien"), film(3, "Ran")]);
    go("/library");
    await until(() => expect(titles()).toEqual(["Heat", "Alien"]));
    button("Next").click();
    await until(() => expect(titles()).toEqual(["Ran"]));
    expect(steps.at(-1)).toMatch(/^to \/library\?cursor=/u);
    // Another search has pages of its own.
    host.querySelector<HTMLInputElement>("input[type=search]")?.focus();
    await userEvent.keyboard("a");
    await until(() => expect(steps.at(-1)).toBe("as /library?q=a"));
  });

  test("asks once more for a page that did not come", async () => {
    const { go, fails, calls } = open([film(1, "Heat"), film(2, "Alien"), film(3, "Ran")]);
    go("/library");
    await until(() => expect(titles()).toEqual(["Heat", "Alien"]));
    const pages = (): number => calls.filter(({ args }) => args["cursor"] !== undefined).length;
    fails(refused("internal_error"));
    for (const nth of [1, 2]) {
      button("Next").click();
      await until(() => expect(pages()).toBe(nth));
      await until(() => expect(button("Next").getAttribute("aria-busy")).toBeNull());
      expect(titles()).toEqual(["Heat", "Alien"]);
    }
    fails(undefined);
    button("Next").click();
    await until(() => expect(titles()).toEqual(["Ran"]));
  });

  test("searches while one types, with the address behind it and no step for Back", async () => {
    const { calls, steps, go } = open([film(1, "Heat"), film(2, "Alien")]);
    go("/library");
    await until(() => expect(titles()).toHaveLength(2));
    calls.length = 0;
    host.querySelector<HTMLInputElement>("input[type=search]")?.focus();
    await userEvent.keyboard("ali");
    await until(() => expect(titles()).toEqual(["Alien"]));
    // On a slow machine the pause between two letters is long enough for one step more.
    await until(() => expect(steps.at(-1)).toBe("as /library?q=ali"));
    expect(steps.slice(1).filter((step) => step.startsWith("to"))).toEqual([]);
    expect(new Set(calls.map(({ call }) => call))).toEqual(
      new Set(["library.counts", "library.get"]),
    );
    expect(host.querySelector<HTMLInputElement>("input[type=search]")?.value).toBe("ali");
  });

  test("makes a step for Back of a choice, and of the order from a column's head", async () => {
    const { steps, go } = open([film(1, "Heat")]);
    go("/library");
    await until(() => expect(titles()).toHaveLength(1));
    const box = [...host.querySelectorAll("label")].find((one) =>
      one.textContent.startsWith("Movies"),
    )?.control as HTMLInputElement;
    box.click();
    expect(steps.at(-1)).toBe("to /library?source=movies");
    button("Title").click();
    expect(steps.at(-1)).toMatch(/^to \/library\?.*sort=-?title/u);
    expect(steps.at(-1)).toContain("source=movies");
  });

  test("names a term that no filter shows, and lets it be taken away", async () => {
    const { steps, go } = open([film(1, "Heat")]);
    go("/library?changes=5");
    await until(() => expect(titles()).toHaveLength(1));
    expect(host.textContent).toContain("Changes: 5");
    button("Remove Changes: 5").click();
    expect(steps.at(-1)).toBe("to /library");
  });

  test("has its filters behind a button on a phone, which says how many are set", async () => {
    await view.viewport(390, 800);
    try {
      const { steps, go } = open([film(1, "Heat")]);
      go("/library?source=movies&q=heat");
      await until(() => expect(host.textContent).toContain("Heat"));
      const search = host.querySelector("input[type=search]");
      expect(search?.checkVisibility()).toBe(false);
      button("Filters, 2").click();
      await until(() => expect(search?.checkVisibility()).toBe(true));
      button("Clear all").click();
      expect(steps.at(-1)).toBe("to /library");
      expect(button("Filters")).toBeDefined();
      button("Done").click();
      await until(() => expect(search?.checkVisibility()).toBe(false));
      await view.viewport(1280, 720);
      await until(() => expect(search?.checkVisibility()).toBe(true));
    } finally {
      await view.viewport(1280, 720);
    }
  });

  test("does an act on a row, shows it, and takes it back by a press", async () => {
    const { calls, messages, go } = open([film(1, "Heat"), film(2, "Alien")]);
    go("/library");
    await until(() => expect(titles()).toHaveLength(2));
    calls.length = 0;
    button("Dismiss Heat").click();
    await until(() => expect(messages.map(({ title }) => title)).toEqual(["Dismissed: Heat"]));
    expect(calls[0]?.call).toBe("dismissals.set");
    expect(button("Show again Heat")).toBeDefined();
    expect(button("Dismiss Heat")).toBeUndefined();
    await messages[0]?.undo?.();
    expect(calls.map(({ call }) => call)).toContain("dismissals.clear");
    expect(button("Dismiss Heat")).toBeDefined();
  });

  test("does an act on all chosen rows in one call, but for those it cannot be done with", async () => {
    const hidden = { ...film(2, "Alien"), dismissal: {} };
    const { calls, go } = open([film(1, "Heat"), hidden, film(3, "Ran")]);
    go("/library");
    await until(() => expect(titles()).toHaveLength(2));
    for (const title of ["Heat", "Alien"]) {
      host.querySelector<HTMLInputElement>(`[aria-label="Select ${title}"]`)!.click();
    }
    expect(host.querySelector(".cp-batchbar small")?.textContent).toBe("1 cannot");
    // One that is out of view stays chosen.
    go("/library?q=ran");
    await until(() => expect(titles()).toEqual(["Ran"]));
    host.querySelector<HTMLInputElement>('[aria-label="Select Ran"]')!.click();
    calls.length = 0;
    [...host.querySelectorAll<HTMLElement>(".cp-batchbar button")]
      .find((one) => one.textContent.endsWith(" 2"))!
      .click();
    await until(() =>
      expect(host.querySelector(".cp-batch-count")?.textContent).toMatch(/^1 selected/u),
    );
    const item = { source: "movies", release_key: "key" };
    expect(calls[0]).toEqual({
      call: "dismissals.bulk_set",
      args: {
        body: {
          items: [
            { ...item, film_id: 1 },
            { ...item, film_id: 3 },
          ],
        },
      },
    });
    expect(button("Show again Ran")).toBeDefined();
  });

  test("keeps the rows when it cannot read them again, and says why", async () => {
    const { go, fails } = open([film(1, "Heat")]);
    go("/library");
    await until(() => expect(titles()).toHaveLength(1));
    fails({ ok: false, failure: "network", status: 0, sent: true, mayHaveRun: false });
    go("/library?source=movies");
    await until(() => expect(host.textContent).toContain("The server cannot be reached."));
    expect(host.textContent).toContain("What you see is as of");
    expect(titles()).toEqual(["Heat"]);
    fails(undefined);
    button("Try again").click();
    await until(() => expect(host.textContent).not.toContain("The server cannot be reached."));
  });
});
