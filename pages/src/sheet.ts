/**
 * sheet.ts: what the ready pages (one's own account, and the settings) are
 * made of: a heading and what went wrong, sections, rows, a button that runs
 * once, a question before something is lost, a secret shown once.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { enhanceRelativeTime } from "../../src/data/relative-time/relative-time.js";
import { showError } from "../../src/forms/form/form.js";
import { notice } from "../../src/feedback/notice/notice.js";
import { place } from "./address.js";
import { button, failure, glyph, h, ticks, uid, type ButtonLook, type Child } from "./draw.js";
import type { Page } from "./run.js";
import type { Answer, FieldFault } from "./screens.js";
import { holdPage, secrets } from "./secrets.js";
import { faultWords, type Speech } from "./speech.js";
import { inWindow } from "./window.js";

export interface Sheet {
  readonly root: HTMLElement;
  readonly heading: HTMLElement;
  /** The line under the heading. */
  readonly meta: HTMLElement;
  /** Beside the heading. */
  readonly tools: HTMLElement;
  /** Under the heading: what went wrong, or must be known. */
  readonly trouble: HTMLElement;
  readonly room: HTMLElement;
  readonly send: (call: string, input?: object) => Promise<Answer>;
  readonly complain: (words: string) => void;
  /** Runs a call that changes something, says it, and reads the page again. */
  readonly change: (call: string, input: object, done: string) => Promise<boolean>;
  /** A button that runs once at a time. */
  readonly press: (
    words: string,
    look: ButtonLook,
    act: () => Promise<unknown>,
  ) => HTMLButtonElement;
  /** Asks before something is taken away, then does it. */
  readonly ask: (q: Question) => () => Promise<boolean>;
  /** Something the app shows only once. */
  readonly once: (title: string, lead: string, name: string, text: string) => Promise<boolean>;
  /** Shows what was read, or that it could not be. While something is pressed
   *  it waits, and then asks whether it is still wanted. */
  readonly show: (
    answers: readonly Answer[],
    draw: () => readonly (HTMLElement | false)[],
    still?: () => boolean,
  ) => void;
}
/** Everything a list call gives, page after page: for lists nobody expects
 *  to be long, and that must not be taken for complete when they are not. */
export async function every(
  page: Page,
  call: string,
): Promise<{ readonly answer: Answer; readonly items: readonly unknown[] }> {
  const items: unknown[] = [];
  let next: string | null = null;
  for (;;) {
    const answer: Answer = await page.send(call, {
      limit: 200,
      ...(next === null ? {} : { next }),
    });
    if (!answer.ok) {
      return { answer, items };
    }
    const got = answer.value as { items: readonly unknown[]; next: string | null };
    items.push(...got.items);
    ({ next } = got);
    if (next === null) {
      return { answer, items };
    }
  }
}
/** What is to be drawn as soon as nobody presses anything there. */
const later = new WeakMap<HTMLElement, () => void>();
/** Draws a part of the page anew. What held the focus in it keeps it, or the
 *  heading above it takes it; what was unfolded stays so. While something in it is pressed, or its menu
 *  is open, it waits: a link taken away under a finger would lose the press. */
export function keepFocus(room: HTMLElement, draw: () => void): void {
  const pressed = (): boolean => room.querySelector(":active") !== null;
  /** A menu is open that belongs to something in it. */
  const chosen = (): boolean =>
    room.querySelector('[popovertarget][aria-expanded="true"]') !== null;
  if (pressed() || chosen()) {
    if (!later.has(room)) {
      const end = performance.now() + 2000; // a press that never ends is none
      const look = setInterval(() => {
        const now = later.get(room);
        const held = chosen() || (pressed() && performance.now() < end);
        if (now === undefined || !held) {
          clearInterval(look);
          later.delete(room);
          if (now !== undefined) {
            redraw(room, now);
          }
        }
      }, 100);
    }
    later.set(room, draw);
    return;
  }
  later.delete(room); // this is newer
  redraw(room, draw);
}
function redraw(room: HTMLElement, draw: () => void): void {
  const { activeElement: held } = document;
  const inside = held !== null && room.contains(held);
  const unfolded = new Set([...room.querySelectorAll("details[open] > summary")].map(nameOf));
  draw();
  for (const x of room.querySelectorAll<HTMLDetailsElement>("details")) {
    const summary = x.querySelector(":scope > summary");
    x.open ||= summary !== null && unfolded.has(nameOf(summary));
  }
  if (inside && !held.isConnected) {
    const again = [...room.querySelectorAll<HTMLElement>("a, button, summary, input, select")].find(
      (x) => nameOf(x) === nameOf(held),
    );
    const heading =
      room.closest("section")?.querySelector<HTMLElement>("h2[tabindex]") ??
      document.querySelector<HTMLElement>("main h1");
    (again ?? heading)?.focus({ preventScroll: true });
  }
}
/** What tells a control of the page from the others. */
const nameOf = (x: Element): string =>
  x.getAttribute("aria-label") ??
  (x.matches("[type=checkbox], [type=radio]")
    ? `${x.getAttribute("name") ?? ""} ${x.getAttribute("value") ?? ""}`
    : (x.getAttribute("name") ?? x.textContent));
interface Question {
  readonly title: string;
  readonly lead: string;
  readonly go: string;
  readonly call: string;
  readonly input: object;
  readonly done: string;
}

export function sheet(page: Page, title: string, read: () => Promise<void>, back?: string): Sheet {
  const { said } = page;
  const { say } = said;
  const up = back === undefined ? undefined : place(back);
  const heading = h("h1", { tabindex: "-1" }, title);
  const meta = h("p", { class: "cp-meta" }, say("list.loading"));
  const tools = h("div", { class: "cp-toolbar" });
  const trouble = h("div", {});
  const room = h("div", { class: "cp-page-sections" });
  const send: Sheet["send"] = (call, input = {}) => page.send(call, input);
  const complain = (words: string): void => {
    trouble.replaceChildren(notice("danger", words));
    announce(words, "assertive");
  };
  return {
    root: h(
      "div",
      { class: "cp-stack cp-page-form" },
      up !== undefined && h("div", {}, page.back(up, glyph("arrow-left"), say("page.back"))),
      h("div", { class: "cp-heading-row" }, h("div", {}, heading, meta), tools),
      trouble,
      room,
    ),
    heading,
    meta,
    tools,
    trouble,
    room,
    send,
    complain,
    change: async (call, input, done) => {
      trouble.replaceChildren();
      const a = await send(call, input);
      if (!a.ok) {
        complain(page.why(a));
        return false;
      }
      announce(done);
      await read();
      return true;
    },
    press: (words, look, act) => {
      const b = button(words, look);
      let runs = false;
      b.addEventListener("click", () => {
        if (runs) {
          return;
        }
        runs = true; // one press, one call
        trouble.replaceChildren();
        b.setAttribute("aria-disabled", "true");
        void act().finally(() => {
          runs = false;
          b.removeAttribute("aria-disabled");
        });
      });
      return b;
    },
    ask: (q) => async () => {
      const did = await inWindow(said, {
        title: q.title,
        body: () => [h("p", {}, q.lead)],
        go: q.go,
        danger: true,
        send: async () => {
          const a = await send(q.call, q.input);
          return a.ok ? undefined : page.why(a);
        },
      });
      if (did) {
        announce(q.done);
        await read();
        heading.focus({ preventScroll: true });
      }
      return did;
    },
    once: (name, lead, label, text) =>
      inWindow(said, {
        title: name,
        stays: true,
        go: say("sign.kept"),
        body: (life) => {
          holdPage(life);
          return [h("p", {}, lead), ...secrets(said, life).shown(label, text, text)];
        },
      }),
    show: (answers, draw, still = () => true) => {
      const wrong = answers.find((a) => !a.ok);
      if (wrong !== undefined) {
        const again = button(say("page.again"), { icon: "refresh-cw" });
        again.addEventListener("click", () => void read());
        meta.textContent = "";
        room.replaceChildren(failure(say("page.failed"), page.why(wrong), again));
        announce(`${say("page.failed")} ${page.why(wrong)}`);
        return;
      }
      keepFocus(room, () => {
        if (still()) {
          room.replaceChildren(...draw().filter((x) => x !== false));
        }
      });
    },
  };
}

/** What the app says is wrong with one field, in the person's words. */
export function fault(said: Speech, a: Answer, name: string): string | undefined {
  const f: FieldFault | undefined = a.ok
    ? undefined
    : a.refusal?.fields?.find((x) => x.path.replace(/^body\./, "") === name);
  return f === undefined ? undefined : faultWords(said, f, "text");
}
/** Shows a field's fault at the field. Gives what the window still has to say:
 *  nothing when the field says it, `otherwise` when it does not. */
export function atField(
  input: HTMLInputElement | null | undefined,
  words: string | undefined,
  otherwise: string,
): string {
  if (input == null || words === undefined) {
    return otherwise;
  }
  showError(input, words);
  input.focus();
  announce(words, "assertive");
  return "";
}

/** One thing on a line of its own: its name, what it is for, and at the end
 *  its state and its buttons. */
export const setting = (
  name: string,
  help: string | undefined,
  ...ends: readonly Child[]
): HTMLElement =>
  h(
    "div",
    { class: "cp-setting" },
    h(
      "div",
      {},
      h("span", { class: "cp-label" }, name),
      help !== undefined && h("span", { class: "cp-help" }, help),
    ),
    h("div", { class: "cp-toolbar" }, ...ends),
  );
export function section(
  title: string,
  lead: string | undefined,
  ...kids: readonly Child[]
): HTMLElement {
  const id = uid("section");
  return h(
    "section",
    { class: "cp-stack", "aria-labelledby": id },
    h("div", {}, h("h2", { id }, title), lead !== undefined && h("p", { class: "cp-meta" }, lead)),
    ...kids,
  );
}
interface RowOf {
  readonly title: Child;
  readonly facts: string;
  readonly end?: Child;
  readonly act?: Child | readonly Child[];
}
export const rows = <T>(items: readonly T[], row: (x: T) => RowOf): HTMLElement =>
  h(
    "ul",
    { class: "cp-list cp-page-list", role: "list" },
    ...items.map((x) => {
      const { title, facts, end, act } = row(x);
      return h(
        "li",
        {},
        h(
          "div",
          { class: "cp-list-row" },
          h("span", { class: "cp-cell-stack" }, title, h("small", {}, facts)),
          h("span", { "data-part": "end" }, end),
          ...[act].flat(),
        ),
      );
    }),
  );
/** A small button of a row, named with what it is about. */
export const small = (name: string, words: string): ButtonLook => ({
  small: true,
  name: `${words}: ${name}`,
});
/** How long ago, kept true while it stands. */
export function ago(iso: string, signal: AbortSignal): HTMLTimeElement {
  const t = h("time", { datetime: iso });
  enhanceRelativeTime(t, { signal });
  return t;
}

export interface Permission {
  readonly name: string;
  readonly about: string;
  readonly grave: boolean;
  readonly give_keys: boolean;
  readonly give_people: boolean;
}
export const permissionWords = (said: Speech, p: Pick<Permission, "name" | "about">): string => {
  const own = said.word("may", p.name);
  return own === p.name ? p.about.replace(/\.$/, "") : own;
};
/** Whether a permission lets one look and change nothing: every call that
 *  needs it only reads. */
export function onlyLooks(page: Page): (name: string) => boolean {
  const { CALLS } = page.app.api;
  return (name) => {
    const calls = Object.values(CALLS).filter((c) => c.needs === name);
    return calls.length > 0 && calls.every((c) => c.method === "GET");
  };
}
/** What a person or a key may do, to be ticked: ordinary things first, what
 *  can do harm apart from them and never ticked beforehand. With `looks`, one
 *  press ticks whatever changes nothing. */
export function permissionTicks(
  said: Speech,
  all: readonly Permission[],
  chosen: ReadonlySet<string>,
  looks?: (name: string) => boolean,
): HTMLElement {
  const { say } = said;
  const part = (grave: boolean): Child => {
    const some = all.filter((p) => p.grave === grave);
    if (some.length === 0) {
      return false;
    }
    const id = uid("may");
    return h(
      "div",
      { role: "group", "aria-labelledby": id, class: "cp-stack", "data-gap": "tight" },
      h("h3", { id }, say(grave ? "may.grave" : "may.ordinary")),
      ticks(
        grave ? "grave" : "holds",
        some.map((p) => ({
          value: p.name,
          words: permissionWords(said, p),
          on: chosen.has(p.name),
        })),
      ),
    );
  };
  const root = h("div", { class: "cp-stack" }, part(false), part(true));
  if (looks !== undefined && all.some((p) => !p.grave && looks(p.name))) {
    const only = button(say("may.only_looks"), { small: true });
    only.addEventListener("click", () => {
      for (const box of root.querySelectorAll("input")) {
        const on = box.name === "holds" && looks(box.value);
        if (box.checked !== on && !box.disabled) {
          box.checked = on;
          box.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }
      announce(say("may.only_looks_done"));
    });
    root.prepend(h("div", {}, only));
  }
  return root;
}
export const ticked = (from: HTMLElement | undefined, name: "holds" | "grave"): string[] =>
  [...(from?.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`) ?? [])]
    .filter((i) => i.checked)
    .map((i) => i.value);
