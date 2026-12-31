// The whole program over an API that answers from memory: only the network is
// made up.
import { resetActionFramework } from "@cplieger/reactive/actions/testing";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from "vitest";
import { userEvent } from "vitest/browser";

import { runDirect, wordsOf } from "../../../src/screens/account/account.js";
import { showSecret } from "../../../src/screens/account/shown.js";
import { Fake, meWith } from "../../../src/screens/account/test-helpers/fake.js";
import { useSystemSheet } from "../../../src/system/test-helpers/css.js";
import type { ListPlan, PagePlan, Plan } from "../plan.ts";
import type { Door } from "./door.ts";
import type { Own } from "./own.ts";
import { facts, figures, filters, head } from "./pieces/parts.ts";
import { still, type Live } from "./live.ts";
import { list } from "./pieces/list.ts";
import { start, type Program } from "./program.ts";

useSystemSheet();

const WIRE = "1.0";
const words = {
  "pages.films.title": "Films",
  "pages.people.title": "People",
  "pages.films.empty": "No films.",
  "acts.films.hide": "Hide",
  "pages.films.hidden": "Hidden: {title}",
  "acts.films.show": "Show",
  "fields.Film.title": "Title",
  "pages.films.band": "Band",
  "pages.films.broken": "Broken",
  "pages.films.fine": "Fine",
  "pages.films.why": "Hide {title}?",
};
const field = (name: string, of?: string) =>
  ({
    value: { from: "field", at: `/${name}`, ...(of !== undefined && { of }) },
    show: "plain",
  }) as const;
const id = { to: ["id"], value: { from: "field", at: "/id" } } as const;
const table: ListPlan = {
  piece: "list",
  data: "films",
  as: ["rows"],
  rows: "/items",
  key: ["/id"],
  row: { title: field("title") },
  go: { page: "film", with: { id: { from: "field", at: "/id" } } },
  acts: [
    {
      name: "films.hide",
      label: "acts.films.hide",
      undo: "films.show",
      then: { words: "pages.films.hidden", fill: { title: field("title") } },
      does: { call: "films.hide", args: [id] },
    },
    { name: "films.show", label: "acts.films.show", does: { call: "films.show", args: [id] } },
  ],
  empty: { words: "pages.films.empty" },
};
const pages: readonly PagePlan[] = [
  {
    page: "films",
    at: "/films",
    title: { words: "pages.films.title" },
    data: { films: { call: "films.list", args: [], terms: [] } },
    pieces: { table },
    zones: "table",
  },
  {
    page: "film",
    at: "/films/:id",
    title: { ...field("title", "film"), else: { words: "pages.films.title" } },
    data: {
      film: {
        call: "films.get",
        args: [{ to: ["id"], value: { from: "path", name: "id" } }],
        terms: [],
      },
    },
    pieces: {
      head: { piece: "head", data: "film" },
      facts: {
        piece: "facts",
        data: "film",
        items: [{ ...field("title"), label: "fields.Film.title" }],
      },
    },
    zones: { zone: "stack", of: ["head", "facts"] },
  },
  {
    page: "bands",
    at: "/bands",
    title: { words: "pages.films.title" },
    data: {
      films: {
        call: "films.list",
        args: [],
        terms: [
          {
            name: "band",
            label: "pages.films.band",
            kind: "choices",
            choices: [
              { value: "broken", words: "pages.films.broken" },
              { value: "fine", words: "pages.films.fine" },
            ],
          },
        ],
      },
    },
    pieces: {
      counts: {
        piece: "figures",
        data: "films",
        items: [{ label: "pages.films.broken", value: field("total"), sets: { band: ["broken"] } }],
      },
      filters: { piece: "filters", data: "films", terms: ["band"] },
      table,
    },
    zones: { zone: "stack", of: ["counts", "filters", "table"] },
  },
];
const plan: Plan = {
  name: "Reel",
  wire: "1.0",
  conditions: {},
  own: ["account", "settings"],
  menu: [
    {
      page: "films",
      icon: "film",
      label: "pages.films.title",
      count: { call: "films.list", args: [], at: "/total" },
    },
  ],
  pages,
  calls: {
    "films.list": { run: "filmsList", reads: true },
    "films.get": { run: "filmsGet", reads: true },
    "films.hide": { run: "filmsHide", reads: false, body: true },
    "films.show": { run: "filmsShow", reads: false },
  },
  looks: {},
  again: [],
  words,
};

const endpoint = (name: string, method: string, path: string): Program["endpoints"][string] => ({
  request: (args) => ({
    method,
    wire: WIRE,
    operation: name,
    route: `${method} ${path}`,
    path:
      path.replace("{id}", String(args["id"])) +
      ["cursor", "band"]
        .flatMap((term) => (args[term] === undefined ? [] : [`${term}=${String(args[term])}`]))
        .map((one, i) => (i === 0 ? "?" : "&") + one)
        .join(""),
    answers: { 200: { body: "json" } },
    codes: [],
    noEffect: [],
    preLookup: [],
    ...(args["body"] !== undefined && { body: { kind: "json", value: args["body"] } }),
  }),
  decode: (value) => value,
});
/** The same app with a table, and a filter over it. */
const paged: Plan = {
  ...plan,
  pages: pages.map((page) => {
    const { row: _row, acts: _acts, ...rest } = table;
    const films = page.data["films"];
    return page.page !== "bands" || films === undefined
      ? page
      : {
          ...page,
          data: { films: { ...films, turns: "cursor" } },
          pieces: {
            ...page.pieces,
            table: { ...rest, columns: [{ label: "fields.Film.title", title: field("title") }] },
          },
        };
  }),
};
/** The same app, where the page of a film can hide it and leads on. */
const leading: Plan = {
  ...plan,
  pages: pages.map((page) =>
    page.page !== "film"
      ? page
      : {
          ...page,
          pieces: {
            ...page.pieces,
            head: {
              piece: "head",
              data: "film",
              acts: [
                {
                  name: "films.hide",
                  label: "acts.films.hide",
                  then: {
                    words: "pages.films.hidden",
                    fill: { title: field("title") },
                    go: { page: "films", with: {} },
                  },
                  does: { call: "films.hide", args: [id] },
                },
              ],
            },
          },
        },
  ),
};
const own: Own = {
  settings: () => import("./own/settings.ts"),
  account: () => import("./own/account.ts"),
};
const program: Program = {
  plan,
  endpoints: {
    "films.list": endpoint("films.list", "GET", "/api/films"),
    "films.get": endpoint("films.get", "GET", "/api/films/{id}"),
    "films.hide": endpoint("films.hide", "POST", "/api/films/{id}/hide"),
    "films.show": endpoint("films.show", "POST", "/api/films/{id}/show"),
  },
  makers: { list, head, facts, figures, filters },
  own,
};
/** An open door, with `ask` for the question who is there. */
const doorWith = (ask: () => void, more: Partial<Door> = {}): Door => ({
  lost: ["auth_required"],
  admit: () => Promise.resolve(),
  ask,
  account: () => undefined,
  other: ask,
  confirm: (send) => send(life.signal),
  confirmed: (send) => send,
  client: new Fake().client,
  run: runDirect,
  person: () => meWith(),
  renew: () => Promise.resolve(),
  signOut: () => Promise.resolve(undefined),
  gone: () => undefined,
  ...more,
});

const BEFORE = location.href;
let host: HTMLElement;
let life: AbortController;
let requests: Request[];
let fetchFn: typeof fetch;
/** Another network from now on. */
let slow: typeof fetch | undefined;
/** How many films there are in place of the two, 40 a page. */
let many: number | undefined;
/** Whom the server takes the browser for. */
let who: string;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  life = new AbortController();
  requests = [];
  many = undefined;
  who = "ada";
  slow = undefined;
  let films = [
    { id: 1, title: "Heat" },
    { id: 2, title: "Alien" },
  ];
  fetchFn = async (input, init) => {
    const request = new Request(input, init);
    const all = Array.from({ length: many ?? 0 }, (_, i) => ({
      id: i + 1,
      title: `Film ${String(i + 1)}`,
    }));
    const from = Number(new URL(request.url).searchParams.get("cursor") ?? 0);
    requests.push(request.clone());
    const [, , , nth, act] = new URL(request.url).pathname.split("/");
    if (act === "hide") {
      films = films.filter((one) => String(one.id) !== nth);
    }
    if (act === "show") {
      films = [{ id: 1, title: "Heat" }, ...films];
    }
    const data =
      nth === undefined || act !== undefined
        ? many === undefined
          ? { items: films, total: films.length }
          : {
              items: all.slice(from, from + 40),
              total: many,
              offset: from,
              ...(from > 0 && { prev_cursor: String(Math.max(from - 40, 0)) }),
              ...(from + 40 < many && { next_cursor: String(from + 40) }),
            }
        : (many === undefined ? films : all).find((one) => String(one.id) === nth);
    return Promise.resolve(
      new Response(JSON.stringify(data), {
        headers: {
          "Content-Type": "application/json",
          "Wire-Version": WIRE,
          "Account-Hint": `"${who}"`,
        },
      }),
    );
  };
});
// WebKit takes 100 changes of the address in ten seconds.
afterAll(() => {
  history.replaceState(null, "", BEFORE);
});
afterEach(() => {
  life.abort();
  host.remove();
  resetActionFramework();
  for (const one of document.querySelectorAll(".cp-toasts, .cp-toast")) {
    one.remove();
  }
});
const open = (address: string, more: Partial<Program> = {}): void => {
  history.replaceState(null, "", address);
  const own: typeof fetch = (...args) => (slow ?? fetchFn)(...args);
  start(host, { ...program, fetchFn: own, ...more }, life.signal);
};
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 3000 });
const main = (): HTMLElement => host.querySelector("main")!;
const press = (words_: string): void => {
  [...document.querySelectorAll<HTMLElement>("a, button")]
    .find((one) => (one.getAttribute("aria-label") ?? one.textContent) === words_)!
    .click();
};

describe("an app", () => {
  test("opens the first page of its menu, marked there, with its number", async () => {
    open("/");
    await until(() => expect(main().textContent).toContain("Heat"));
    expect(location.pathname).toBe("/films");
    expect(document.title).toBe("Films · Reel");
    const entry = host.querySelector(".cp-nav-item");
    expect(entry?.getAttribute("aria-current")).toBe("page");
    expect(entry?.querySelector(".cp-badge")?.textContent).toBe("2");
    expect(host.querySelector(".cp-wordmark")?.getAttribute("href")).toBe("/films");
  });

  test("keeps the entry of its menu marked, whatever is set in the address", async () => {
    const bands = { page: "bands", icon: "film", label: "pages.films.band" };
    open("/bands?band=broken", { plan: { ...plan, menu: [...plan.menu, bands] } });
    await until(() => expect(main().textContent).toContain("Heat"));
    const marks = (): readonly (string | null)[] =>
      [...host.querySelectorAll(".cp-nav-item")].map((one) => one.getAttribute("aria-current"));
    await until(() => expect(marks()).toEqual([null, "page"]));
    [...main().querySelectorAll("label")]
      .find((one) => one.textContent.startsWith("Fine"))!
      .control!.click();
    await until(() => expect(location.search).toBe("?band=broken&band=fine"));
    await until(() => expect(marks()).toEqual([null, "page"]));
  });

  test("goes from page to page and back, each with its title and the focus on its heading", async () => {
    open("/films");
    await until(() => expect(main().textContent).toContain("Alien"));
    press("Alien");
    await until(() => expect(main().querySelector("h1")?.textContent).toBe("Alien"));
    expect(location.pathname).toBe("/films/2");
    await until(() => expect(document.title).toBe("Alien · Reel"));
    history.back();
    await until(() => expect(main().querySelector("h1")?.textContent).toBe("Films"));
    expect(document.title).toBe("Films · Reel");
  });

  test("opens a page by its own address", async () => {
    open("/films/1");
    await until(() => expect(main().querySelector("h1")?.textContent).toBe("Heat"));
    expect(main().querySelector("dl")?.textContent).toBe("TitleHeat");
  });

  test("leads from its name to the other program that stands at /, by a load of the page", async () => {
    open("/films", { plan: { ...plan, home: true } });
    const name = (): HTMLElement | null => host.querySelector(".cp-wordmark");
    await expect.poll(name).not.toBeNull();
    expect(name()?.getAttribute("href")).toBe("/");
    let isTaken: boolean | undefined;
    addEventListener(
      "click",
      (event) => {
        isTaken = event.defaultPrevented;
        event.preventDefault();
      },
      { once: true },
    );
    await userEvent.click(name() ?? host);
    expect(isTaken).toBe(false);
  });

  test("says that there is no such page", async () => {
    open("/nothing/here");
    await until(() => expect(main().textContent).toBe("There is no such page"));
    expect(document.title).toBe("There is no such page · Reel");
    host.querySelector<HTMLElement>(".cp-nav-item")!.click();
    await until(() => expect(main().textContent).toContain("Heat"));
  });

  test("does an act for the account that saw the row, and takes it back from the message", async () => {
    open("/films");
    await until(() => expect(main().textContent).toContain("Heat"));
    main().querySelector<HTMLElement>("li button[aria-label^='More']")?.click();
    [...document.querySelectorAll<HTMLElement>("[role=menuitem]")]
      .find((one) => one.textContent === "Hide")!
      .click();
    await until(() => expect(document.body.textContent).toContain("Hidden: Heat"));
    // The row fades out.
    await until(() => expect(main().textContent).not.toContain("Heat"));
    const sent = requests.find((one) => one.method === "POST");
    expect(sent?.headers.get("Account-Expect")).toBe('"ada"');
    expect(await sent?.json()).toEqual({});
    press("Undo");
    await until(() => expect(main().textContent).toContain("Heat"));
  });

  test("gives whoever comes back the same rows, and the place where they were", async () => {
    many = 90;
    open("/films");
    await until(() => expect(main().textContent).toContain("40 of 90"));
    press("Show more");
    await until(() => expect(main().textContent).toContain("80 of 90"));
    scrollTo(0, 1500);
    await new Promise((over) => setTimeout(over, 400));
    const row = [...main().querySelectorAll("li a")].find(
      (one) => one.getBoundingClientRect().top > 100,
    ) as HTMLAnchorElement;
    const name = row.textContent;
    row.click();
    await until(() => expect(main().querySelector("h1")?.textContent).toBe(name));
    expect(scrollY).toBe(0);
    history.back();
    await until(() => expect(main().textContent).toContain("80 of 90"));
    await until(() => expect(scrollY).toBe(1500));
  });

  test("turns the pages of a table, with Back, a reload and another search", async () => {
    many = 90;
    const at = (rows: string): Promise<void> =>
      until(() => expect(main().querySelector(".cp-pager span")?.textContent).toBe(rows));
    open("/bands", { plan: paged });
    await at("1 to 40 of 90");
    press("Next");
    await at("41 to 80 of 90");
    expect(location.search).toBe("?cursor=40");
    expect(main().textContent).toContain("Film 41");
    expect(main().textContent).not.toContain("Film 40");
    press("Next");
    await at("81 to 90 of 90");
    history.back();
    await at("41 to 80 of 90");
    // Pressed twice in a row, Back and Next leave nothing busy.
    press("Next");
    history.back();
    await until(() => expect(main().querySelector(".cp-pager [aria-busy]")).toBeNull());
    life.abort();
    resetActionFramework();
    life = new AbortController();
    open("/bands?cursor=40", { plan: paged });
    await at("41 to 80 of 90");
    press("Previous");
    await at("1 to 40 of 90");
    press("Next");
    await at("41 to 80 of 90");
    [...main().querySelectorAll("label")]
      .find((one) => one.textContent.startsWith("Broken"))
      ?.click();
    await until(() => expect(location.search).toBe("?band=broken"));
    await at("1 to 40 of 90");
  });

  test("leaves the focus where a person has put it while the page they came back to was loading", async () => {
    open("/films");
    await until(() => expect(main().textContent).toContain("Heat"));
    press("Heat");
    await until(() => expect(main().querySelector("h1")?.textContent).toBe("Heat"));
    let give: () => void = () => undefined;
    const wait = new Promise<void>((over) => (give = over));
    slow = async (...args) => {
      await wait;
      return fetchFn(...args);
    };
    history.back();
    await until(() => expect(location.pathname).toBe("/films"));
    const own = document.createElement("input");
    main().append(own);
    own.focus();
    give();
    await until(() => expect(main().textContent).toContain("Alien"));
    await new Promise((over) => setTimeout(over, 100));
    expect(document.activeElement).toBe(own);
  });

  test("sets a filter by a press on a number, which others can follow", async () => {
    open("/bands");
    await until(() => expect(main().textContent).toContain("Heat"));
    const box = (name: string): HTMLInputElement =>
      [...main().querySelectorAll("label")].find((one) => one.textContent.startsWith(name))!
        .control as HTMLInputElement;
    [...main().querySelectorAll<HTMLElement>("button")]
      .find((one) => one.textContent.includes("Broken"))!
      .click();
    await until(() => expect(location.search).toBe("?band=broken"));
    expect(box("Broken").checked).toBe(true);
    await until(() => expect(requests.at(-1)?.url).toContain("band=broken"));
    box("Fine").click();
    await until(() => expect(location.search).toBe("?band=broken&band=fine"));
  });

  test("counts its menu again after an act", async () => {
    open("/films");
    await until(() => expect(host.querySelector(".cp-badge")?.textContent).toBe("2"));
    await until(() => expect(main().textContent).toContain("Heat"));
    main().querySelector<HTMLElement>("li button[aria-label^='More']")?.click();
    [...document.querySelectorAll<HTMLElement>("[role=menuitem]")]
      .find((one) => one.textContent === "Hide")!
      .click();
    await until(() => expect(host.querySelector(".cp-badge")?.textContent).toBe("1"));
  });

  test("asks who is there as soon as an answer is for somebody else, and does not show it", async () => {
    const asked = vi.fn();
    let hide: ((isHidden: boolean) => void) | undefined;
    open("/films", {
      door: (behind) => {
        hide = behind.hide;
        return doorWith(asked, { account: () => "ada" });
      },
    });
    await until(() => expect(main().textContent).toContain("Heat"));
    who = "bob";
    press("Heat");
    await until(() => expect(asked).toHaveBeenCalled());
    // Nor the next one, until it is known who is there.
    host.querySelector<HTMLElement>(".cp-nav-item")?.click();
    await until(() => expect(asked.mock.calls.length).toBeGreaterThan(1));
    expect(main().textContent).not.toContain("Heat");
    who = "ada";
    hide?.(true);
    hide?.(false);
    await until(() => expect(main().textContent).toContain("Heat"));
  });

  test("shows not even the first answer when it is for somebody else", async () => {
    const asked = vi.fn();
    who = "bob";
    open("/films", { door: () => doorWith(asked, { account: () => "ada" }) });
    await until(() => expect(asked).toHaveBeenCalled());
    await new Promise((over) => setTimeout(over, 100));
    expect(main().textContent).not.toContain("Heat");
  });

  test("leads nobody away who has gone on to another thing on the same page", async () => {
    open("/films/1", { plan: leading });
    await until(() => expect(main().querySelector("h1")?.textContent).toBe("Heat"));
    let give: () => void = () => undefined;
    const wait = new Promise<void>((over) => (give = over));
    slow = async (input, init) => {
      if (new Request(input, init).method === "POST") {
        await wait;
      }
      return fetchFn(input, init);
    };
    press("Hide");
    const link = document.createElement("a");
    link.href = "/films/2";
    link.textContent = "The other";
    main().append(link);
    link.click();
    await until(() => expect(main().querySelector("h1")?.textContent).toBe("Alien"));
    give();
    await until(() => expect(document.body.textContent).toContain("Hidden: Heat"));
    await new Promise((over) => setTimeout(over, 100));
    expect(location.pathname).toBe("/films/2");
  });

  test("moves the focus to the heading of another thing on the same page", async () => {
    open("/films/1");
    await until(() => expect(main().querySelector("h1")?.textContent).toBe("Heat"));
    const link = document.createElement("a");
    link.href = "/films/2";
    link.textContent = "The other";
    main().append(link);
    link.click();
    await until(() => expect(main().querySelector("h1")?.textContent).toBe("Alien"));
    await until(() => expect(document.activeElement).toBe(main().querySelector("h1")));
  });

  test("hides the page and takes its messages away as soon as a sign-in has ended", async () => {
    const asked = vi.fn();
    let hide: ((isHidden: boolean) => void) | undefined;
    open("/films", {
      door: (behind) => {
        hide = behind.hide;
        return doorWith(asked);
      },
    });
    await until(() => expect(main().textContent).toContain("Heat"));
    const failed = document.createElement("dialog");
    failed.id = "app-failed";
    document.body.append(failed);
    failed.showModal();
    onTestFinished(() => {
      failed.remove();
    });
    main().querySelector<HTMLElement>("li button[aria-label^='More']")?.click();
    [...document.querySelectorAll<HTMLElement>("[role=menuitem]")]
      .find((one) => one.textContent === "Hide")!
      .click();
    const messages = (): string =>
      [...document.querySelectorAll(".cp-toast")].map((one) => one.textContent).join();
    await until(() => expect(messages()).toContain("Hidden: Heat"));
    hide?.(true);
    expect(main().checkVisibility()).toBe(false);
    expect(document.title).toBe("Reel");
    await until(() => expect(messages()).toBe(""));
    requests.length = 0;
    hide?.(false);
    expect(main().checkVisibility()).toBe(true);
    expect(document.title).toBe("Films · Reel");
    await until(() => expect(requests.length).toBeGreaterThan(0));
    // The word that the stylesheet is missing is none of the page's.
    expect(failed.open).toBe(true);
  });

  test("asks before an act what it needs to know, and keeps what is typed over a sign-in", async () => {
    let hide: ((isHidden: boolean) => void) | undefined;
    const [hiding, showing] = table.acts!;
    const why: ListPlan = {
      ...table,
      acts: [
        {
          ...hiding!,
          ask: {
            title: "pages.films.why",
            press: "acts.films.hide",
            fill: { title: field("title") },
            facts: [],
            fields: [
              {
                name: "why",
                to: ["body", "why"],
                label: "fields.Film.title",
                kind: "text",
                needed: true,
              },
            ],
          },
        },
        showing!,
      ],
    };
    const [films, ...others] = pages;
    open("/films", {
      plan: { ...plan, pages: [{ ...films!, pieces: { table: why } }, ...others] },
      door: (behind) => {
        hide = behind.hide;
        return doorWith(() => undefined);
      },
    });
    const ask = async (): Promise<HTMLDialogElement> => {
      await until(() => expect(main().textContent).toContain("Heat"));
      main().querySelector<HTMLElement>("li button[aria-label^='More']")?.click();
      [...document.querySelectorAll<HTMLElement>("[role=menuitem]")]
        .find((one) => one.textContent === "Hide")!
        .click();
      await until(() => expect(document.querySelector("dialog[open]")).not.toBeNull());
      return document.querySelector<HTMLDialogElement>("dialog[open]")!;
    };
    const first = await ask();
    expect(first.querySelector("h2")?.textContent).toBe("Hide Heat?");
    const typed = first.querySelector("input")!;
    await userEvent.fill(typed, "Seen it");
    hide?.(true);
    expect(first.isConnected).toBe(false);
    requests.length = 0;
    hide?.(false);
    expect(first.matches(":modal")).toBe(true);
    expect(typed.value).toBe("Seen it");
    await userEvent.type(typed, "{Enter}");
    await until(() => expect(document.body.textContent).toContain("Hidden: Heat"));
    expect(await requests.find((one) => one.method === "POST")?.json()).toEqual({
      why: "Seen it",
    });
  });

  test("shows a new key again to whoever has signed in anew before they could copy it", async () => {
    let hide: ((isHidden: boolean) => void) | undefined;
    const [hiding, showing] = table.acts!;
    const key = { value: { from: "answer", at: "/total" }, show: "secret" } as const;
    const making: ListPlan = {
      ...table,
      acts: [{ ...hiding!, then: { facts: [key] } }, showing!],
    };
    const [films, ...others] = pages;
    many = 1234;
    open("/films", {
      plan: { ...plan, pages: [{ ...films!, pieces: { table: making } }, ...others] },
      door: (behind) => {
        hide = behind.hide;
        return doorWith(() => undefined);
      },
    });
    await until(() => expect(main().textContent).toContain("Film 1"));
    main().querySelector<HTMLElement>("li button[aria-label^='More']")?.click();
    [...document.querySelectorAll<HTMLElement>("[role=menuitem]")]
      .find((one) => one.textContent === "Hide")!
      .click();
    const shown = (): string | undefined =>
      document.querySelector("dialog[open] code")?.textContent;
    await until(() => expect(shown()).toBe("1234"));
    hide?.(true);
    await until(() => expect(shown()).toBeUndefined());
    await new Promise((over) => setTimeout(over, 400));
    expect(shown()).toBeUndefined();
    hide?.(false);
    await until(() => expect(shown()).toBe("1234"));
    press("Done");
    await until(() => expect(shown()).toBeUndefined());
    await new Promise((over) => setTimeout(over, 400));
    expect(shown()).toBeUndefined();
  });

  test("takes a dialog with a secret away with the sign-in, and brings it back whole", async () => {
    let hide: ((isHidden: boolean) => void) | undefined;
    open("/films", {
      door: (behind) => {
        hide = behind.hide;
        return doorWith(() => undefined);
      },
    });
    await until(() => expect(main().textContent).toContain("Heat"));
    const shown = showSecret(
      { title: "New API key", label: "API key", secret: "made-up" },
      wordsOf(undefined),
    );
    const dialog = document.querySelector<HTMLDialogElement>("dialog[open]")!;
    hide?.(true);
    expect(dialog.isConnected).toBe(false);
    hide?.(false);
    expect(dialog.matches(":modal")).toBe(true);
    expect(dialog.textContent).toContain("made-up");
    // Nobody comes back to it when the page ends.
    hide?.(true);
    life.abort();
    await shown;
    expect(dialog.textContent).not.toContain("made-up");
  });

  test("reads nothing for an act that waits while nobody is signed in", async () => {
    let hide: ((isHidden: boolean) => void) | undefined;
    open("/films", {
      door: (behind) => {
        hide = behind.hide;
        return doorWith(() => undefined);
      },
    });
    await until(() => expect(main().textContent).toContain("Heat"));
    let give: () => void = () => undefined;
    const wait = new Promise<void>((over) => (give = over));
    slow = async (input, init) => {
      const answer = await fetchFn(input, init);
      if (new Request(input, init).method === "POST") {
        await wait;
      }
      return answer;
    };
    main().querySelector<HTMLElement>("li button[aria-label^='More']")?.click();
    [...document.querySelectorAll<HTMLElement>("[role=menuitem]")]
      .find((one) => one.textContent === "Hide")!
      .click();
    await until(() => expect(requests.at(-1)?.method).toBe("POST"));
    hide?.(true);
    requests.length = 0;
    give();
    await new Promise((over) => setTimeout(over, 200));
    expect(requests).toEqual([]);
    hide?.(false);
    await until(() => expect(requests.length).toBeGreaterThan(0));
  });

  test("follows the lists that the server speaks of, and no other call", async () => {
    const calls: Plan["calls"] = {
      ...plan.calls,
      "films.list": { run: "filmsList", reads: true, live: true },
    };
    const shown = vi.fn();
    const live = (): Live => ({
      show: (options) => {
        shown(options.call);
        return still.show(options);
      },
    });
    open("/films", { plan: { ...plan, calls }, live });
    await until(() => expect(main().textContent).toContain("Heat"));
    press("Heat");
    await until(() => expect(main().querySelector("h1")?.textContent).toBe("Heat"));
    // The number in the menu, and the page of all films.
    expect(shown.mock.calls).toEqual([["films.list"], ["films.list"]]);
  });

  test("stops with its signal: nothing is read and no address is followed any more", async () => {
    open("/films");
    await until(() => expect(main().textContent).toContain("Heat"));
    life.abort();
    requests.length = 0;
    history.pushState(null, "", "/films/1");
    history.back();
    await new Promise((over) => setTimeout(over, 100));
    expect(requests).toEqual([]);
  });
});
