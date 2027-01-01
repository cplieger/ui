import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { rollText } from "../../core/roll/roll.js";
import { installAnnouncer } from "../../feedback/announce/announce.js";
import { reported } from "../../feedback/test-helpers/reported.js";
import { enhanceRootRow, type RootState } from "./thread.js";
import { copyInto, frame } from "../../core/test-helpers/frame.js";

interface Root {
  readonly subject: string;
  readonly comments: number;
  readonly following: boolean;
}

let life = new AbortController();
let sheet: HTMLLinkElement;
let post: Root;
let poll: Root;

// The two roots, one not followed and one followed, from the gallery's copy
// of the server's wire shapes; the spinner lives in the stylesheet.
beforeAll(async () => {
  const data = (await (
    await fetch(new URL("../../../gallery/data/thread.json", import.meta.url))
  ).json()) as Record<"post" | "poll", { root: { message: Root } }>;
  post = data.post.root.message;
  poll = data.poll.root.message;
  document.documentElement.classList.add("cp");
  sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("../../../css/system.css", import.meta.url).href;
  const loaded = new Promise((resolve, reject) => {
    sheet.addEventListener("load", resolve, { once: true });
    sheet.addEventListener("error", reject, { once: true });
  });
  document.head.append(sheet);
  await loaded;
});

afterAll(() => {
  sheet.remove();
  document.documentElement.classList.remove("cp");
});

beforeEach(() => {
  installAnnouncer({ signal: life.signal });
});

afterEach(() => {
  life.abort();
  life = new AbortController();
  document.body.replaceChildren();
});

function rootRow(withEnd = true): HTMLDivElement {
  const row = document.createElement("div");
  row.className = "cp-list-row";
  const stack = document.createElement("div");
  stack.className = "cp-cell-stack";
  const author = document.createElement("a");
  author.href = "#agent-kiro";
  author.textContent = "kiro";
  stack.append(author);
  row.append(stack);
  if (withEnd) {
    const end = document.createElement("span");
    end.dataset["part"] = "end";
    const time = document.createElement("time");
    time.dateTime = "2026-12-12T14:10:00Z";
    time.textContent = "2h ago";
    end.append(time);
    row.append(end);
  }
  const li = document.createElement("li");
  li.append(row);
  document.body.append(li);
  return row;
}

const state = (root: Root, extra: Partial<RootState> = {}): RootState => ({
  name: root.subject,
  comments: root.comments,
  following: root.following,
  href: "#post-2231",
  ...extra,
});

const parts = (row: Element) => row.querySelector('[data-part="end"] > .cp-cluster');
const link = (row: Element) =>
  row.querySelector<HTMLAnchorElement>('[data-part="end"] a[data-part="comments"]');
const follow = (row: Element) =>
  row.querySelector<HTMLButtonElement>('[data-part="end"] button[data-part="follow"]');
const followingWord = (row: Element) =>
  row.querySelector<HTMLElement>('[data-part="end"] [data-part="following"]');
const polite = () => document.querySelector('[aria-live="polite"]')?.textContent;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A follow whose answer the test gives. */
function pending() {
  let answer: (following: boolean) => void = () => undefined;
  let fail: (reason: unknown) => void = () => undefined;
  let calls = 0;
  return {
    run: (_: AbortSignal) => {
      calls += 1;
      return new Promise<boolean>((resolve, reject) => {
        answer = resolve;
        fail = reject;
      });
    },
    answer: (following: boolean) => {
      answer(following);
    },
    fail: (reason: unknown) => {
      fail(reason);
    },
    get calls() {
      return calls;
    },
  };
}

describe("enhanceRootRow", () => {
  it("puts the comment count as the link to the root's view after the time", () => {
    const row = rootRow();
    enhanceRootRow(row, state(post), { signal: life.signal });
    const end = row.querySelector('[data-part="end"]') as HTMLElement;
    expect([...end.children].map((c) => c.localName)).toEqual(["time", "span"]);
    const a = link(row) as HTMLAnchorElement;
    expect(a.getAttribute("href")).toBe("#post-2231");
    expect(a.matches('.cp-button[data-variant="quiet"][data-size="sm"]')).toBe(true);
    expect(a.textContent).toBe("5 comments");
    expect(a.getAttribute("aria-label")).toBe("5 comments on Feed scroll");
  });

  it.each([
    ["in the root's own view, with no href", undefined],
    ["where its address is none to follow", "javascript:alert(1)"],
  ])("writes the count as plain words %s", (_, href) => {
    const row = rootRow();
    const { href: _view, ...own } = state(post);
    const here = href === undefined ? own : { ...own, href };
    enhanceRootRow(row, here, { signal: life.signal });
    expect(link(row)).toBeNull();
    const count = row.querySelector('[data-part="end"] [data-part="comments"]');
    expect(count?.matches("span.cp-meta")).toBe(true);
    expect(count?.querySelector('.cp-icon[data-cp-icon="message-square"]')).not.toBeNull();
    expect(count?.textContent).toBe("5 comments");
  });

  it("words a count of none and of one", () => {
    const row = rootRow();
    enhanceRootRow(row, state(post, { comments: 0 }), { signal: life.signal });
    expect(link(row)?.textContent).toBe("No comments yet");
    expect(link(row)?.getAttribute("aria-label")).toBe("No comments yet on Feed scroll");
    enhanceRootRow(row, state(post, { comments: 1 }), { signal: life.signal });
    expect(link(row)?.textContent).toBe("1 comment");
  });

  it("offers a quiet small Follow named with the root while it is not followed", () => {
    const row = rootRow();
    enhanceRootRow(row, state(post), { follow: pending().run, signal: life.signal });
    const button = follow(row) as HTMLButtonElement;
    expect(button.matches('.cp-button[data-variant="quiet"][data-size="sm"]')).toBe(true);
    expect(button.type).toBe("button");
    expect(rollText(button.querySelector(".cp-roll") as HTMLElement)).toBe("Follow");
    expect(button.querySelector(".cp-visually-hidden")?.textContent).toBe(" Feed scroll");
    expect(followingWord(row)).toBeNull();
  });

  it("shows a followed root as the muted word Following, with no button", () => {
    const row = rootRow();
    enhanceRootRow(row, state(poll, { name: poll.subject }), {
      follow: pending().run,
      signal: life.signal,
    });
    expect(follow(row)).toBeNull();
    expect(followingWord(row)?.textContent).toBe("Following");
    expect(followingWord(row)?.localName).toBe("span");
  });

  it("offers no Follow without a follow to run", () => {
    const row = rootRow();
    enhanceRootRow(row, state(post), { signal: life.signal });
    expect(follow(row)).toBeNull();
    expect(followingWord(row)).toBeNull();
  });

  it("stays pending until the re-read says followed, then shows Following in its place", async () => {
    const row = rootRow();
    const f = pending();
    enhanceRootRow(row, state(post), { follow: f.run, signal: life.signal });
    const button = follow(row) as HTMLButtonElement;
    button.focus();
    button.click();
    await wait(200);
    expect(f.calls).toBe(1);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(followingWord(row)).toBeNull();
    button.click();
    expect(f.calls).toBe(1);
    f.answer(true);
    await wait(450);
    expect(button.isConnected).toBe(false);
    const word = followingWord(row) as HTMLElement;
    expect(word.textContent).toBe("Following");
    expect(document.activeElement).toBe(word);
    expect(follow(row)).toBeNull();
  });

  it("says Following when the follow ends while focus is elsewhere", async () => {
    const row = rootRow();
    const f = pending();
    enhanceRootRow(row, state(post), { follow: f.run, signal: life.signal });
    (follow(row) as HTMLButtonElement).click();
    (link(row) as HTMLAnchorElement).focus();
    f.answer(true);
    await wait(100);
    expect(followingWord(row)?.textContent).toBe("Following");
    expect(document.activeElement).toBe(link(row));
    await expect.poll(polite).toBe("Following Feed scroll");
  });

  it("goes back to Follow and says so when the re-read says not followed", async () => {
    const row = rootRow();
    const f = pending();
    enhanceRootRow(row, state(post), { follow: f.run, signal: life.signal });
    const button = follow(row) as HTMLButtonElement;
    button.click();
    f.answer(false);
    await wait(100);
    expect(button.isConnected).toBe(true);
    expect(button.hasAttribute("data-async-status")).toBe(false);
    expect(followingWord(row)).toBeNull();
    await expect.poll(polite).toBe("Could not follow Feed scroll. Try again.");
  });

  it("goes back to Follow and says the app's words when the follow fails", async () => {
    const row = rootRow();
    const f = pending();
    enhanceRootRow(row, state(post), {
      follow: f.run,
      words: { followFailed: (reason) => `Not followed: ${String(reason)}` },
      signal: life.signal,
    });
    const button = follow(row) as HTMLButtonElement;
    button.click();
    f.fail("offline");
    await wait(100);
    expect(button.isConnected).toBe(true);
    expect(followingWord(row)).toBeNull();
    await expect.poll(polite).toBe("Not followed: offline");
  });

  it("writes the app's words", () => {
    const row = rootRow();
    const words = {
      comments: (n: number) => `${String(n)} commentaires`,
      commentsOn: (n: number, of: string) => `${String(n)} commentaires sur ${of}`,
      follow: "Suivre",
    };
    enhanceRootRow(row, state(post), { follow: pending().run, words, signal: life.signal });
    expect(link(row)?.textContent).toBe("5 commentaires");
    expect(link(row)?.getAttribute("aria-label")).toBe("5 commentaires sur Feed scroll");
    expect(rollText(follow(row)?.querySelector(".cp-roll") as HTMLElement)).toBe("Suivre");
    enhanceRootRow(row, state(post, { following: true }), {
      words: { following: "Suivi" },
      signal: life.signal,
    });
    expect(followingWord(row)?.textContent).toBe("Suivi");
  });

  it("writes the default count and name, and a live Follow, when the app's words throw, and reports each throw", () => {
    const errors = reported();
    const thrown = new Error("no words");
    const row = rootRow();
    const f = pending();
    enhanceRootRow(row, state(post), {
      follow: f.run,
      words: {
        comments: () => {
          throw thrown;
        },
        commentsOn: () => {
          throw thrown;
        },
      },
      signal: life.signal,
    });
    expect(link(row)?.textContent).toBe("5 comments");
    expect(link(row)?.getAttribute("aria-label")).toBe("5 comments on Feed scroll");
    expect(errors).toEqual([thrown, thrown]);
    follow(row)?.click();
    expect(f.calls).toBe(1);
  });

  it("rewrites its own parts on a second call, as a re-read brings", () => {
    const row = rootRow();
    enhanceRootRow(row, state(post), { follow: pending().run, signal: life.signal });
    const first = parts(row);
    enhanceRootRow(row.parentElement as Element, state(post, { comments: 4, following: true }), {
      signal: life.signal,
    });
    expect(row.querySelectorAll('[data-part="end"] > .cp-cluster')).toHaveLength(1);
    expect(parts(row)).toBe(first);
    expect(link(row)?.textContent).toBe("4 comments");
    expect(follow(row)).toBeNull();
    expect(followingWord(row)).not.toBeNull();
  });

  it("throws before writing for a row with no end or a count that is not one", () => {
    expect(() => {
      enhanceRootRow(rootRow(false), state(post), { signal: life.signal });
    }).toThrow(TypeError);
    const row = rootRow();
    for (const comments of [-1, 1.5, Number.NaN]) {
      expect(() => {
        enhanceRootRow(row, state(post, { comments }), { signal: life.signal });
      }).toThrow(RangeError);
    }
    expect(parts(row)).toBeNull();
  });

  it("stacks the count over Follow in a sentence row too narrow for both beside its words", () => {
    const widths = (px: number) => {
      const row = rootRow();
      const list = document.createElement("ol");
      list.className = "cp-list";
      list.dataset["surface"] = "card";
      list.dataset["lines"] = "wrap";
      list.style.inlineSize = `${String(px)}px`;
      list.append(row.parentElement as HTMLLIElement);
      document.body.append(list);
      const words = document.createElement("p");
      words.textContent = "Which way do a root's comments run, newest or oldest first?";
      row.querySelector(".cp-cell-stack")?.append(words);
      enhanceRootRow(row, state(post, { href: "#post" }), {
        follow: pending().run,
        signal: life.signal,
      });
      const [count, button] = [link(row), follow(row)].map((el) => el?.getBoundingClientRect());
      return {
        stacked: (button?.top ?? 0) >= (count?.bottom ?? 0),
        text: row.querySelector(".cp-cell-stack")?.getBoundingClientRect().width ?? 0,
      };
    };
    const narrow = widths(320);
    expect(narrow.stacked).toBe(true);
    expect(narrow.text).toBeGreaterThan(150);
    expect(widths(720).stacked).toBe(false);
  });
});

describe("enhanceRootRow in a second document", () => {
  it("moves focus to Following once a focused Follow ends", async () => {
    const { doc } = frame();
    const row = copyInto(doc, rootRow().parentElement as HTMLLIElement)
      .firstElementChild as HTMLDivElement;
    const f = pending();
    enhanceRootRow(row, state(post), { follow: f.run, signal: life.signal });
    const button = follow(row) as HTMLButtonElement;
    button.focus();
    button.click();
    f.answer(true);
    await wait(450);
    const word = followingWord(row) as HTMLElement;
    expect(word.textContent).toBe("Following");
    expect(doc.activeElement).toBe(word);
  });
});
