/**
 * messages.ts: what the app has to say to a person: the bell in its bar, a
 * note in the corner while they look, and the page with all of it and with
 * what they want to hear. The same in every app that has messages.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { place, type Place } from "./address.js";
import { begin, end, keep, look, numberHere, type Device } from "./device.js";
import { empty, glyph, h, link, mark, select, ticks } from "./draw.js";
import { at, foreign } from "./entry.js";
import type { Page, View } from "./run.js";
import { ago, rows, section, setting, sheet, small } from "./sheet.js";

interface Message {
  readonly id: number;
  readonly kind: string;
  readonly level: "urgent" | "important" | "ordinary";
  readonly values?: Readonly<Record<string, unknown>> | null;
  readonly to: string;
  readonly at: string;
  readonly seen: boolean;
}
interface Messages {
  readonly items: readonly Message[];
  readonly total: number;
  readonly unseen: number;
}
interface Wish {
  readonly choice: "all" | "important" | "urgent" | "own";
  readonly kinds: readonly string[];
  readonly offered: readonly Kind[];
}
interface Kind {
  readonly name: string;
  readonly about: string;
  readonly level: "urgent" | "important" | "ordinary";
  /** Only for whoever switches it on. */
  readonly off: boolean;
  readonly always: boolean;
  readonly on: boolean;
}
type Preset = Exclude<Wish["choice"], "own">;
/** What can be chosen in one step, the quietest first, each with what the one
 *  before has. One that adds nothing is left out: the quietest would otherwise
 *  be a way to hear nothing at all. */
export function presetsOf(offered: readonly Pick<Kind, "level" | "off" | "always">[]): Preset[] {
  const levels = new Set(offered.filter((k) => !k.always && !k.off).map((k) => k.level));
  return (["urgent", "important", "ordinary"] as const)
    .filter((x) => levels.has(x))
    .map((x) => (x === "ordinary" ? "all" : x));
}
/** The one of them that does what was chosen, or kind by kind when none does,
 *  as in an app that has no such messages any more. */
export function presetFor(choice: Wish["choice"], presets: readonly Preset[]): Wish["choice"] {
  const order: readonly string[] = ["urgent", "important", "all"];
  return presets.findLast((x) => order.indexOf(x) <= order.indexOf(choice)) ?? "own";
}
const LOOKS = { urgent: "danger", important: "warning", ordinary: "info" } as const;

/** Whether the app has messages at all. */
export const hasMessages = (page: Page): boolean =>
  Object.hasOwn(page.app.api.CALLS, "messages.list");

/** The page's sentence for a message, or that there is one, when a newer app
 *  sends a kind this page does not know. */
function sentenceOf(page: Page, m: Message): string {
  const values = Object.fromEntries(
    Object.entries(m.values ?? {}).map(([k, v]) => [
      k,
      typeof v === "number" ? v : foreign(String(v)),
    ]),
  );
  try {
    return page.say(`message.${m.kind}`, values);
  } catch {
    return page.said.say("message.other");
  }
}

/** Reads again when everybody's messages changed, or this person's. */
const theirs =
  (page: Page, read: () => Promise<void>) =>
  (person?: string): void => {
    if (person === undefined || person === page.person()) {
      void read();
    }
  };

/** Marks the icon of the installed app while messages wait: with a dot, or on
 *  an iPhone, which knows none, with their number. */
function markIcon(count: number): void {
  const here = navigator as {
    readonly setAppBadge?: (count?: number) => Promise<void>;
    readonly clearAppBadge?: () => Promise<void>;
  };
  const done =
    count === 0
      ? here.clearAppBadge?.()
      : here.setAppBadge?.(...("standalone" in navigator ? [count] : []));
  // Without the right to show messages some browsers refuse it.
  done?.catch(() => undefined);
}

interface Bell {
  readonly root: HTMLElement;
  /** Somebody signed in. */
  readonly begin: () => void;
  /** The person came to a place of the app. */
  readonly at: (url: URL) => void;
  /** The person signed out here. */
  readonly end: () => void;
}
/** The bell in the app's bar. A message that comes while somebody uses the
 *  page stands in the corner for a moment and counts as seen; while nobody
 *  does, it stays there until they are back. */
export function bell(page: Page, all: Place): Bell {
  const { say } = page.said;
  const list = new URL(all, location.href).pathname;
  let waiting: readonly Message[] = []; // not seen yet
  let known = Infinity; // the newest one there was when the page began to look
  let quiet = false;
  let turn = 0;
  const saw = (some: readonly Message[]): void => {
    if (some.length > 0) {
      void page.look("messages.seen", { body: { ids: some.map((m) => m.id) } });
    }
  };
  const number = h("span", { class: "cp-badge", hidden: "" });
  const root = link(all, { class: "cp-button", "data-variant": "quiet" }, glyph("bell"), number);
  const draw = (count: number): void => {
    const words = count === 0 ? say("message.title") : say("message.unseen", { count });
    root.setAttribute("aria-label", words);
    root.dataset["cpTip"] = words;
    number.hidden = count === 0;
    number.textContent = count > 99 ? "99+" : String(count);
  };
  /** The notes in the corner. Their code comes with the first of them. */
  const note = async (fresh: readonly Message[], there: boolean): Promise<void> => {
    const { toast } = await import("../../src/feedback/toast/toast.js");
    const show = (title: string, subject: string, to: string, m?: Message): void => {
      const run = (): void => {
        page.go(to);
      };
      toast({
        kind: m === undefined ? "info" : LOOKS[m.level],
        title,
        subject,
        sticky: !there || m?.level === "urgent",
        actions: [{ label: say("message.open"), run }],
      });
    };
    if (fresh.length > 3) {
      show(say("message.many", { count: fresh.length }), "messages", list);
      return; // the list shows them, and there they are seen
    }
    for (const m of fresh.toReversed()) {
      show(sentenceOf(page, m), `message ${m.kind} ${m.to}`, m.to, m);
    }
    page.whenActive(() => {
      saw(fresh);
    });
  };
  const read = async (): Promise<void> => {
    const mine = ++turn;
    const a = await page.look("messages.list");
    if (!a.ok || mine !== turn) {
      return;
    }
    const { items, unseen } = a.value as Messages;
    draw(unseen);
    markIcon(unseen);
    waiting = items.filter((m) => !m.seen);
    const fresh = waiting.filter((m) => m.id > known);
    const silent = quiet || known === Infinity || location.pathname === list;
    quiet = false;
    known = Math.max(known === Infinity ? 0 : known, ...items.map((m) => m.id));
    if (silent || document.visibilityState !== "visible" || fresh.length === 0) {
      return;
    }
    await note(fresh, page.active()).catch(() => undefined); // the number says it too
  };
  // What came while nobody looked is told by the number, not by a heap of notes.
  document.addEventListener("visibilitychange", () => {
    quiet ||= document.visibilityState === "visible";
  });
  draw(0);
  page.hear("messages.list", theirs(page, read), new AbortController().signal);
  return {
    root,
    begin: () => {
      known = Infinity;
      void read();
      void keep(page).catch(() => undefined);
    },
    at: (url) => {
      const here = url.pathname + url.search;
      saw(waiting.filter((m) => m.to === here || m.to === url.pathname));
    },
    end: () => {
      turn += 1; // what is being read now is theirs no more
      markIcon(0);
    },
  };
}

export function messagesView(page: Page, signal: AbortSignal): View {
  const { said } = page;
  const { say } = said;
  const s = sheet(page, say("message.title"), () => read());
  const { change, press, send } = s;
  const came = new Set<number>(); // shown as new for as long as one stays here
  let turn = 0;
  let key: string | undefined; // it stays the same for as long as the app runs
  const push = Object.hasOwn(page.app.api.CALLS, "messages.key");

  const listPart = ({ items, total }: Messages): HTMLElement => {
    s.meta.textContent =
      items.length < total
        ? say("message.newest", { shown: items.length, total })
        : total === 0
          ? ""
          : say("message.count", { total });
    return items.length === 0
      ? empty("bell", say("message.none"))
      : rows(items, (m) => {
          const words = sentenceOf(page, m);
          const to = place(m.to);
          return {
            title: to === undefined ? h("bdi", {}, words) : link(to, {}, h("bdi", {}, words)),
            facts: at(m.at, page.lang),
            end: h(
              "span",
              { class: "cp-cluster" },
              m.level === "urgent" && mark("danger", say("MessageLevel.urgent")),
              came.has(m.id) && h("span", { class: "cp-badge" }, say("message.new")),
            ),
          };
        });
  };

  const wishPart = (wish: Wish): HTMLElement => {
    const save = (choice: string, kinds: readonly string[]): void => {
      void change("messages.wish_save", { body: { choice, kinds } }, say("message.saved"));
    };
    const presets = presetsOf(wish.offered);
    const choice = select(
      [...presets, "own" as const].map((value) => ({
        value,
        words: say(`MessageChoice.${value}`),
      })),
      presetFor(wish.choice, presets),
      { "aria-label": say("message.which"), name: "message-choice" },
    );
    const nameOf = (k: Wish["offered"][number]): string => {
      const own = said.word("message", `${k.name}.name`);
      const words = own === `${k.name}.name` ? foreign(k.about) : own;
      return k.always ? `${words} (${say("message.always")})` : words;
    };
    const boxes = ticks(
      "message-kind",
      wish.offered.map((k) => ({ value: k.name, words: nameOf(k), on: k.on })),
    );
    const chosen = (): string[] =>
      [...boxes.querySelectorAll("input")]
        .filter((i) => i.checked && !i.disabled)
        .map((i) => i.value);
    for (const i of boxes.querySelectorAll("input")) {
      i.disabled = wish.offered.some((k) => k.name === i.value && k.always);
    }
    choice.addEventListener("change", () => {
      save(choice.querySelector("select")?.value ?? wish.choice, chosen());
    });
    boxes.addEventListener("change", () => {
      save("own", chosen());
    });
    return section(
      say("message.which"),
      say("message.which_help"),
      h(
        "div",
        { class: "cp-panel" },
        // Without a preset there is nothing to choose but each kind by itself.
        h("div", { class: "cp-stack" }, presets.length > 0 && choice, boxes),
      ),
    );
  };

  const wherePart = async (
    devices: readonly Device[],
    wish: Wish,
    key: string,
  ): Promise<HTMLElement> => {
    const [here, id] = [await look(devices), await numberHere()];
    const mine = devices.find((d) => d.id === id);
    const kinds = wish.offered.map((k) => k.name);
    const start = async (hide: boolean, done: string): Promise<void> => {
      s.trouble.replaceChildren();
      const wrong = await begin(page, key, kinds, hide);
      if (wrong === undefined) {
        announce(done);
      } else {
        s.complain(wrong);
      }
      await read();
    };
    const missing = {
      none: "message.no_browser",
      home: "message.no_home",
      secure: "message.no_secure",
      blocked: "message.blocked",
      off: undefined,
      on: undefined,
    } as const;
    const name = say("message.here");
    const why = missing[here];
    const hide = h("input", {
      class: "cp-checkbox",
      type: "checkbox",
      name: "message-private",
      "aria-label": say("message.private"),
    });
    hide.checked = mine?.private === true;
    hide.addEventListener("change", () => void start(hide.checked, say("message.saved")));
    const others = devices.filter((d) => d !== mine || here !== "on");
    return section(
      say("message.where"),
      say("message.where_help"),
      h(
        "div",
        { class: "cp-panel" },
        setting(
          name,
          why === undefined ? undefined : say(why),
          why === undefined &&
            mark(
              here === "on" ? "success" : "neutral",
              say(here === "on" ? "message.here_on" : "message.here_off"),
            ),
          here === "off" &&
            press(say("message.start"), small(name, say("message.start")), () =>
              start(false, say("message.started")),
            ),
          here === "on" &&
            press(say("message.test"), small(name, say("message.test")), async () => {
              const a = await send("messages.device_try", { id });
              const result = a.ok ? (a.value as { result: "sent" | "gone" | "failed" }).result : "";
              if (result === "sent") {
                announce(say("MessageTry.sent"));
              } else {
                s.complain(result === "" ? page.why(a) : say(`MessageTry.${result}`));
              }
              await read();
            }),
          here === "on" &&
            press(say("message.stop"), small(name, say("message.stop")), async () => {
              const off = await end(page).catch(() => false);
              if (off) {
                announce(say("message.stopped"));
              } else {
                s.complain(say("message.not_stopped"));
              }
              await read();
            }),
        ),
        here === "on" && setting(say("message.private"), say("message.private_help"), hide),
      ),
      others.length > 0 &&
        rows(others, (d) => {
          const words = foreign(d.name);
          return {
            title: h("bdi", {}, words),
            facts: "",
            end: ago(d.added, signal),
            act: press(say("message.remove"), small(words, say("message.remove")), () =>
              change("messages.device_remove", { id: d.id }, say("message.saved")),
            ),
          };
        }),
    );
  };

  const read = async (): Promise<void> => {
    const mine = ++turn;
    const all = await Promise.all([
      send("messages.list"),
      send("messages.wish"),
      ...(push ? [send("messages.devices")] : []),
      ...(push && key === undefined ? [send("messages.key")] : []),
    ]);
    const [list, wish, devices, made] = all.map((a) => (a.ok ? a.value : undefined));
    key ??= (made as { key: string } | undefined)?.key;
    const where =
      devices === undefined || key === undefined || wish === undefined
        ? undefined
        : await wherePart((devices as { items: readonly Device[] }).items, wish as Wish, key);
    if (signal.aborted || mine !== turn) {
      return;
    }
    const unseen = ((list as Messages | undefined)?.items ?? []).filter((m) => !m.seen);
    for (const m of unseen) {
      came.add(m.id);
    }
    s.show(all, () => [
      listPart(list as Messages),
      (wish as Wish).offered.length > 0 && wishPart(wish as Wish),
      where ?? false,
    ]);
    if (unseen.length > 0 && all.every((a) => a.ok)) {
      page.whenActive(() => {
        if (!signal.aborted && document.visibilityState === "visible") {
          void page.look("messages.seen", { body: { ids: unseen.map((m) => m.id) } });
        }
      });
    }
  };
  page.hear("messages.list", theirs(page, read), signal);
  void read();
  return { root: s.root, title: say("message.title") };
}
