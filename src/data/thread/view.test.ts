import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { rollText } from "../../core/roll/roll.js";
import { installAnnouncer } from "../../feedback/announce/announce.js";
import { reported } from "../../feedback/test-helpers/reported.js";
import { useSystemSheet } from "../../system/test-helpers/css.js";
import { enhanceRootRow, eventRow, rootView, type RootViewOptions } from "./thread.js";
import { frame } from "../../core/test-helpers/frame.js";

interface Wire {
  readonly at: string;
  readonly subject?: string;
  readonly body?: string;
  readonly status?: string;
  readonly actor?: { readonly name: string };
  readonly comments?: number;
  readonly following?: boolean;
  readonly ref: { readonly id: number };
  readonly sender: { readonly name: string };
}

interface Page {
  readonly root: { readonly kind: string; readonly message?: Wire; readonly opened?: Wire };
  readonly items: readonly Wire[];
  readonly next_cursor?: string;
}

type Kind = "post" | "poll" | "task";

let pages: Record<Kind, Page>;

// The post, poll and task views from the gallery's copy of the server's
// wire shapes, newest first as the server pages them.
beforeAll(async () => {
  pages = (await (
    await fetch(new URL("../../../gallery/data/thread.json", import.meta.url))
  ).json()) as Record<Kind, Page>;
});

useSystemSheet({ still: true });

let life = new AbortController();

beforeEach(() => {
  installAnnouncer({ signal: life.signal });
});

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

/** A message row as an app writes one, its ref as the item's key. */
function message(m: Wire): HTMLLIElement {
  const row = document.createElement("div");
  row.className = "cp-list-row";
  row.tabIndex = -1;
  const stack = document.createElement("div");
  stack.className = "cp-cell-stack";
  const author = document.createElement("p");
  author.textContent = m.sender.name;
  stack.append(author);
  if (m.subject) {
    const h = document.createElement("h4");
    h.textContent = m.subject;
    stack.append(h);
  }
  const prose = document.createElement("div");
  prose.className = "cp-prose";
  prose.textContent = m.body ?? "";
  stack.append(prose);
  const end = document.createElement("span");
  end.dataset["part"] = "end";
  const time = document.createElement("time");
  time.dateTime = m.at;
  end.append(time);
  row.append(stack, end);
  const li = document.createElement("li");
  li.dataset["ref"] = String(m.ref.id);
  li.append(row);
  return li;
}

/** A page item: a status post as an event row, else a message. */
function item(m: Wire): HTMLLIElement {
  if (m.status === undefined) {
    return message(m);
  }
  const li = eventRow(
    { code: m.status, at: Date.parse(m.at), ...(m.actor ? { actor: m.actor.name } : {}) },
    { events: { [m.status]: { tone: "neutral", words: m.status } } },
  );
  li.dataset["ref"] = String(m.ref.id);
  return li;
}

/** The root message of a page: a task's is the post that opened it. */
const rootOf = (page: Page): Wire => (page.root.message ?? page.root.opened) as Wire;

function view(kind: Kind, extra: Partial<RootViewOptions> = {}) {
  const page = pages[kind];
  const wire = rootOf(page);
  const root = message(wire);
  enhanceRootRow(root, {
    name: wire.subject ?? "",
    comments: wire.comments ?? 0,
    following: wire.following ?? false,
  });
  const composer = document.createElement("form");
  composer.className = "cp-form";
  const el = document.createElement("section");
  document.body.append(el);
  const options: RootViewOptions = {
    name: wire.subject || kind,
    root,
    composer,
    comments: page.items.map(item),
    ...(page.next_cursor === undefined
      ? {}
      : {
          older: () =>
            Promise.resolve({ items: [message({ ...wire, ref: { id: 1 } })], more: false }),
        }),
    signal: life.signal,
    ...extra,
  };
  return { el, root, composer, page, view: rootView(el, options) };
}

const refs = (list: Element) =>
  [...list.querySelectorAll(":scope > li[data-ref]")].map((li) =>
    Number(li.getAttribute("data-ref")),
  );
const foot = (list: Element) =>
  list.querySelector<HTMLButtonElement>(":scope > li.cp-list-foot > button");
const polite = () => document.querySelector('[aria-live="polite"]')?.textContent;

describe("rootView", () => {
  it.each(["post", "poll", "task"] as const)(
    "puts a %s's row on top, the composer under it, then its comments newest first",
    (kind) => {
      const { el, root, composer, page, view: v } = view(kind);
      const [own, form, list] = [...el.children];
      expect(el.children).toHaveLength(3);
      expect(own?.matches('ol.cp-list[data-surface="card"][data-lines="wrap"]')).toBe(true);
      expect([...(own?.children ?? [])]).toEqual([root]);
      expect(form).toBe(composer);
      expect(list).toBe(v.list);
      expect(
        v.list.matches('ol.cp-list[data-surface="card"][data-lines="wrap"][role="list"]'),
      ).toBe(true);
      expect(refs(v.list)).toEqual(page.items.map((i) => i.ref.id));
      const name = rootOf(page).subject || kind;
      expect(own?.getAttribute("aria-label")).toBe(name);
      expect(v.list.getAttribute("aria-label")).toBe(`Comments on ${name}`);
      expect(v.list.lastElementChild?.matches(".cp-list-foot")).toBe(
        page.next_cursor !== undefined,
      );
    },
  );

  it("writes the root's count as plain words in its own view, never a link to it", () => {
    const { root } = view("post");
    const count = root.querySelector('[data-part="comments"]');
    expect(count?.matches("span.cp-meta")).toBe(true);
    expect(count?.textContent).toBe("5 comments");
    expect(root.querySelector("a[href]")).toBeNull();
  });

  it("ends the comments in a Show older foot that adds the next page before it", async () => {
    const { view: v } = view("post");
    const button = foot(v.list) as HTMLButtonElement;
    expect(button.matches('.cp-button[data-size="sm"][type="button"]')).toBe(true);
    expect(rollText(button.querySelector(".cp-roll") as HTMLElement)).toBe("Show older");
    button.focus();
    button.click();
    await expect.poll(() => v.list.querySelector(':scope > li[data-ref="1"]')).not.toBeNull();
    await expect.poll(polite).toBe("1 older comment");
    expect(foot(v.list)).toBeNull();
    expect(v.list.lastElementChild?.getAttribute("data-ref")).toBe("1");
    expect(document.activeElement).toBe(v.list.lastElementChild?.firstElementChild);
  });

  it("says the app's words when an older page fails, and Retry", async () => {
    const { view: v } = view("post", {
      older: () => Promise.reject(new Error("503")),
      words: { olderFailed: (reason) => `Not loaded: ${(reason as Error).message}` },
    });
    foot(v.list)?.click();
    await expect.poll(polite).toBe("Not loaded: 503");
    expect(rollText(foot(v.list)?.querySelector(".cp-roll") as HTMLElement)).toBe("Retry");
  });

  it("falls back to its own words when the app's throw, and reports each throw", async () => {
    const errors = reported();
    const thrown = new Error("no words");
    const broken = () => {
      throw thrown;
    };
    const { view: v } = view("post", {
      words: { commentsList: broken, olderCount: broken, olderFailed: broken },
    });
    expect(v.list.getAttribute("aria-label")).toBe("Comments on Feed scroll");
    foot(v.list)?.click();
    await expect.poll(polite).toBe("1 older comment");
    expect(errors.length, "the list name's and the count's throws").toBeGreaterThanOrEqual(2);
    expect(errors.every((e) => e === thrown)).toBe(true);
  });

  it("writes the app's words", () => {
    const { el, view: v } = view("post", {
      words: { commentsList: (n) => `Réponses à ${n}`, older: "Plus anciens" },
    });
    expect(v.list.getAttribute("aria-label")).toBe("Réponses à Feed scroll");
    expect(rollText(foot(v.list)?.querySelector(".cp-roll") as HTMLElement)).toBe("Plus anciens");
    expect(el.children).toHaveLength(3);
  });

  it("puts a comment that arrives at the top while the reader is there", () => {
    const { page, view: v } = view("post");
    const fresh = message({ ...rootOf(page), ref: { id: 2 } });
    v.held.change(() => {
      v.list.prepend(fresh);
      return [fresh];
    });
    expect(v.list.firstElementChild).toBe(fresh);
    expect(v.held.held).toBe(0);
  });

  it("counts a comment that arrives while the reader is in older ones, in its words", async () => {
    const box = document.createElement("div");
    box.style.blockSize = "12rem";
    box.style.overflowY = "auto";
    document.body.append(box);
    const wire = rootOf(pages.post);
    const { el, view: v } = view("post", {
      comments: Array.from({ length: 20 }, (_, i) => message({ ...wire, ref: { id: 100 + i } })),
      words: { newComments: (n) => `${String(n)} nouveaux` },
    });
    box.append(el);
    const scrolled = new Promise((r) => {
      box.addEventListener("scroll", r, { once: true });
    });
    box.scrollTop = box.scrollHeight;
    await scrolled;
    const fresh = message({ ...wire, ref: { id: 2 } });
    v.held.change(() => {
      v.list.prepend(fresh);
      return [fresh];
    });
    expect(v.held.held).toBe(1);
    expect(document.querySelector(".cp-list-pending span")?.textContent).toBe("1 nouveaux");
  });

  it("rewrites the view on a second call", () => {
    const { el, page } = view("post");
    const second = message(rootOf(page));
    const composer = document.createElement("form");
    rootView(el, {
      name: "Feed scroll",
      root: second,
      composer,
      comments: [],
      signal: life.signal,
    });
    expect(el.children).toHaveLength(3);
    expect(el.firstElementChild?.firstElementChild).toBe(second);
    expect(el.children[1]).toBe(composer);
    expect(el.lastElementChild?.children).toHaveLength(0);
  });

  it("throws before writing for a root or a comment that is no li holding a row", () => {
    const el = document.createElement("section");
    el.textContent = "kept";
    document.body.append(el);
    const composer = document.createElement("form");
    const li = message(rootOf(pages.post));
    const bare = document.createElement("li");
    const div = document.createElement("div") as unknown as HTMLLIElement;
    for (const options of [
      { name: "x", root: div, composer, comments: [] },
      { name: "x", root: bare, composer, comments: [] },
      { name: "x", root: li, composer, comments: [div] },
    ]) {
      expect(() => rootView(el, options)).toThrow(TypeError);
    }
    expect(el.textContent).toBe("kept");
  });
});

describe("rootView in a second document", () => {
  it("puts the root's row on top, the composer under it, then the comments", () => {
    const { doc } = frame();
    const page = pages.post;
    const root = doc.importNode(message(rootOf(page)), true);
    const composer = doc.createElement("form");
    composer.className = "cp-form";
    const el = doc.createElement("section");
    doc.body.append(el);
    const v = rootView(el, {
      name: "post",
      root,
      composer,
      comments: page.items.map((m) => doc.importNode(item(m), true)),
      signal: life.signal,
    });
    expect([...el.children]).toEqual([root.parentElement, composer, v.list]);
    expect(refs(v.list)).toEqual(page.items.map((i) => i.ref.id));
  });
});
