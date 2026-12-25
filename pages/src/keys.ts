/**
 * keys.ts: one key, whoever it belongs to: its name, what it may do, its end,
 * its secrets, and whose it is. A key is one program; its secret can change
 * and it stays the same key.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { notice } from "../../src/feedback/notice/notice.js";
import { h, mark, select, uid, type Child } from "./draw.js";
import { editor, type Fields, type Made } from "./editor.js";
import { at, foreign } from "./entry.js";
import type { Page, View } from "./run.js";
import type { Answer } from "./screens.js";
import {
  ago,
  every,
  onlyLooks,
  permissionTicks,
  rows,
  section,
  setting,
  sheet,
  small,
  type Permission,
  type Sheet,
} from "./sheet.js";
import type { Speech } from "./speech.js";
import { inWindow } from "./window.js";

interface Secret {
  readonly hint: string;
  readonly made: string;
  readonly ends: string | null;
  readonly used: string | null;
  readonly from?: string;
}
export interface Key {
  readonly id: number;
  readonly person: number;
  readonly name: string;
  /** The newest first; an older one has an end. */
  readonly secrets: readonly Secret[];
  readonly off: boolean;
  readonly asleep: boolean;
  readonly holds: readonly string[];
  readonly grave: readonly string[];
  readonly ends: string | null;
  readonly made: string;
  readonly above?: number;
  readonly revision: number;
}
/** A key with its new secret. */
export interface KeyMade {
  readonly key: Key;
  readonly secret: string;
}
/** Shows new secrets one after the other: the app says each only once. */
export async function showSecrets(
  said: Speech,
  once: Sheet["once"],
  made: readonly KeyMade[],
): Promise<void> {
  for (const { key, secret } of made) {
    await once(
      said.say("key.secret_of", { name: foreign(key.name) }),
      said.say("own.key_made_help"),
      said.say("own.key"),
      secret,
    );
  }
}

/** After how many days a key may end; 0 is never. */
export const DAYS = [0, 30, 90, 365];
const DAY = 86_400_000;

export const keyFacts = (said: Speech, k: Key): string =>
  said.say("own.key_facts", {
    hint: foreign(k.secrets[0]?.hint ?? ""),
    count: k.holds.length + k.grave.length,
  });
export const keyState = (said: Speech, k: Key, signal: AbortSignal): Child => {
  if (k.asleep) {
    return mark("warning", said.say("own.asleep"));
  }
  if (k.off) {
    return mark("neutral", said.say("key.is_off"));
  }
  const used = k.secrets
    .map((x) => x.used)
    .filter((x) => x !== null)
    .toSorted((a, b) => Date.parse(b) - Date.parse(a));
  return used[0] === undefined ? said.say("own.never_used") : ago(used[0], signal);
};

export function keyView(
  page: Page,
  id: string,
  list: {
    /** The call that lists it, and the page that does. */
    readonly call: "me.keys" | "keys.list";
    readonly back: string;
    readonly names: () => Promise<(id: number | undefined) => string>;
  },
  signal: AbortSignal,
): View {
  const { said } = page;
  const { say } = said;
  const read = async (): Promise<Made | Answer> => {
    const [keys, permissions, whose] = await Promise.all([
      every(page, list.call),
      s.send("permissions.list"),
      list.names(),
    ]);
    if (!keys.answer.ok || !permissions.ok) {
      return keys.answer.ok ? permissions : keys.answer;
    }
    const all = keys.items as readonly Key[];
    const k = all.find((x) => String(x.id) === id);
    if (k === undefined) {
      return { ok: false, code: "no_such_key" };
    }
    const name = foreign(k.name);
    const mine = String(k.person) === page.person();
    const from = all.find((x) => x.id === k.above);
    return {
      head: () => {
        s.heading.replaceChildren(h("bdi", {}, name));
        document.title = `${name} · ${page.app.name}`;
        s.meta.textContent = [
          mine ? "" : say("key.whose", { name: whose(k.person) }),
          say("own.made", { time: at(k.made, page.lang) }),
          k.above === undefined
            ? ""
            : say("key.from", {
                name: from === undefined ? say("key.another") : foreign(from.name),
              }),
        ]
          .filter((x) => x !== "")
          .join(" · ");
        s.tools.replaceChildren(
          ...[keyState(said, k, signal)].filter((x) => typeof x === "object").flat(),
        );
      },
      tag: String(k.revision),
      value: { name: k.name, holds: k.holds, grave: k.grave, ends: k.ends, off: k.off },
      fields: form(k, (permissions.value as { items: readonly Permission[] }).items, mine),
      after: help(k, name, mine, whose, below(all, k)),
    };
  };

  /** How many keys were made with it, or with one of those. */
  const below = (all: readonly Key[], k: Key): number =>
    all.filter((x) => x.above === k.id).reduce((n, x) => n + 1 + below(all, x), 0);

  const form = (k: Key, all: readonly Permission[], mine: boolean): Fields => {
    const field = uid("key");
    const name = h("input", {
      class: "cp-input",
      id: field,
      name: "name",
      type: "text",
      maxlength: "64",
      autocomplete: "off",
    });
    name.defaultValue = k.name;
    const until = k.ends === null ? Infinity : Date.parse(k.ends);
    const ends = select(
      [
        ...(k.ends === null ? [] : [{ value: "as_it_is", words: at(k.ends, page.lang) }]),
        ...DAYS.filter(
          (d) => mine || (d > 0 && Date.now() + d * DAY < until) || (d === 0 && k.ends === null),
        ).map((d) => ({
          value: String(d),
          words:
            d > 0
              ? say("own.key_days", { days: d })
              : say(k.above === undefined ? "own.key_never" : "key.with_that_one"),
        })),
      ],
      k.ends === null ? "0" : "as_it_is",
      { id: `${field}-ends`, name: "ends" },
    );
    const off = h("input", {
      class: "cp-checkbox",
      type: "checkbox",
      id: `${field}-off`,
      name: "off",
      "aria-describedby": `${field}-off-help`,
    });
    off.defaultChecked = k.off;
    // One that became grave since does nothing in the ordinary list any more,
    // so it is not ticked there.
    const works = new Set([
      ...k.grave,
      ...k.holds.filter((x) => all.some((p) => p.name === x && !p.grave)),
    ]);
    const shown = all.filter((p) => works.has(p.name) || (mine && p.give_keys));
    const ticks = permissionTicks(said, shown, works, mine ? onlyLooks(page) : undefined);
    const boxes = (list_: "holds" | "grave"): HTMLInputElement[] => [
      ...ticks.querySelectorAll<HTMLInputElement>(`input[name="${list_}"]`),
    ];
    const chosen = (list_: "holds" | "grave", had: readonly string[]): string[] => {
      const all_ = boxes(list_);
      return [
        // In the order they came, so that an untouched list stays the same.
        // One that became grave since goes: what is not ticked, the key has not.
        ...had.filter(
          (x) =>
            !all_.some((b) => b.value === x && !b.checked) &&
            !(list_ === "holds" && all.some((p) => p.name === x && p.grave)),
        ),
        ...all_.filter((b) => b.checked && !had.includes(b.value)).map((b) => b.value),
      ];
    };
    const row = (control: HTMLElement, id_: string, words: string, more?: string): HTMLElement =>
      h(
        "div",
        { class: "cp-setting" },
        h(
          "div",
          {},
          h("label", { class: "cp-label", for: id_ }, words),
          more !== undefined && h("span", { class: "cp-help", id: `${id_}-help` }, more),
        ),
        control,
      );
    return {
      roots: [
        ...(mine ? [] : [notice("neutral", say("key.not_mine"))]),
        h(
          "div",
          { class: "cp-panel" },
          row(name, field, say("own.key_name")),
          row(ends, `${field}-ends`, say("own.key_ends")),
          row(off, `${field}-off`, say("key.off"), say("key.off_help")),
        ),
        section(
          say("key.may"),
          k.grave.length > 0
            ? say("own.key_grave_help")
            : mine
              ? say("key.first_grave")
              : undefined,
          h("div", { class: "cp-panel" }, ticks),
        ),
      ],
      read: () => {
        const days = ends.querySelector("select")?.value ?? "as_it_is";
        return {
          name: name.value.trim(),
          holds: chosen("holds", k.holds),
          grave: chosen("grave", k.grave),
          ends:
            days === "as_it_is"
              ? k.ends
              : days === "0"
                ? null
                : new Date(Date.now() + Number(days) * DAY).toISOString(),
          off: off.checked,
        };
      },
      at: (path) =>
        path === "name"
          ? name
          : path === "ends"
            ? (ends.querySelector("select") ?? undefined)
            : /^(holds|grave)/.test(path)
              ? ticks
              : undefined,
    };
  };

  /** A question with one tick, then the call, then the new secret. */
  const withTick = async (o: {
    /** The key as the question names it. Another one by now is refused. */
    readonly revision: number;
    readonly title: string;
    readonly lead: string;
    readonly tick: string;
    readonly tick_help: string;
    readonly go: string;
    readonly call: string;
    readonly body: (on: boolean) => object;
    readonly made: (value: unknown) => readonly KeyMade[];
    readonly done: string;
  }): Promise<void> => {
    let made: readonly KeyMade[] = [];
    const end = { lost: false };
    const box = uid("tick");
    const tick = h("input", {
      class: "cp-checkbox",
      type: "checkbox",
      id: box,
      "aria-describedby": `${box}-help`,
    });
    tick.checked = true;
    const did = await inWindow(said, {
      title: o.title,
      go: o.go,
      body: () => [
        h("p", {}, o.lead),
        h(
          "div",
          { class: "cp-setting" },
          h(
            "div",
            {},
            h("label", { class: "cp-label", for: box }, o.tick),
            h("span", { class: "cp-help", id: `${box}-help` }, o.tick_help),
          ),
          tick,
        ),
      ],
      send: async () => {
        const a = await page.send(
          o.call,
          { id, body: o.body(tick.checked) },
          { tag: String(o.revision) },
        );
        if (a.ok) {
          made = o.made(a.value);
          return undefined;
        }
        end.lost = a.code === "no_answer";
        return end.lost ? undefined : page.why(a);
      },
    });
    if (end.lost) {
      await edit.draw(); // what became of it stands there now
      s.complain(say("key.answer_lost"));
      return;
    }
    if (did) {
      announce(o.done);
      await showSecrets(said, s.once, made);
      await edit.draw();
    }
  };

  const help = (
    k: Key,
    name: string,
    mine: boolean,
    whose: (id: number | undefined) => string,
    others: number,
  ): HTMLElement => {
    const parts: Child[] = [
      k.asleep &&
        page.may("keys.wake") &&
        setting(
          say("own.asleep"),
          say("people.asleep_help"),
          s.press(say("people.wake"), { small: true }, () =>
            s.change("keys.wake", { id }, say("people.woken")),
          ),
        ),
      page.may("keys.take_over") &&
        (!mine || k.above !== undefined) &&
        setting(
          say("key.take_over"),
          say(mine ? "key.free_help" : "key.take_over_help"),
          s.press(say("key.take_over"), { small: true }, () =>
            withTick({
              revision: k.revision,
              title: say("key.take_over_ask", { name }),
              lead: [
                mine ? say("key.free_why") : say("key.take_over_why", { name: whose(k.person) }),
                others > 0 && !mine ? say("key.others", { count: others }) : "",
              ].join(" "),
              tick: say("key.fresh"),
              tick_help: say("key.fresh_help"),
              go: say("key.take_over"),
              call: "keys.take_over",
              body: (on) => ({ new_secret: on }),
              made: (value) => (value as { secrets: readonly KeyMade[] }).secrets,
              done: say("key.taken_over"),
            }),
          ),
        ),
      page.may(mine ? "me.withdraw" : "keys.withdraw") &&
        setting(
          say("own.withdraw"),
          say("key.withdraw_help"),
          s.press(say("own.withdraw"), small(name, say("own.withdraw")), async () => {
            const gone = await inWindow(said, {
              title: say("own.key_withdraw"),
              body: () => [h("p", {}, say("own.key_withdraw_why", { name }))],
              go: say("own.withdraw"),
              danger: true,
              send: async () => {
                const a = await s.send(mine ? "me.withdraw" : "keys.withdraw", { id });
                return a.ok ? undefined : page.why(a);
              },
            });
            if (gone) {
              edit.drop();
              announce(say("own.key_withdrawn"));
              page.go(list.back);
            }
          }),
        ),
    ];
    return h(
      "div",
      { class: "cp-page-sections" },
      section(
        say("key.secrets"),
        say("key.secrets_help"),
        rows(k.secrets, (x) => ({
          title: h("code", {}, foreign(x.hint)),
          facts: [
            say("own.made", { time: at(x.made, page.lang) }),
            x.used === null
              ? say("own.never_used")
              : x.from === undefined
                ? say("key.used", { time: at(x.used, page.lang) })
                : say("key.used_from", { time: at(x.used, page.lang), from: foreign(x.from) }),
          ].join(" · "),
          end:
            x.ends !== null && mark("warning", say("key.ends_at", { time: at(x.ends, page.lang) })),
        })),
        mine &&
          page.may("keys.new_secret") &&
          h(
            "div",
            {},
            s.press(say("key.new_secret"), { icon: "refresh-cw" }, () =>
              withTick({
                revision: k.revision,
                title: say("key.new_secret_ask", { name }),
                lead: say("key.new_secret_why"),
                tick: say("key.keep_old"),
                tick_help: say("key.keep_old_help"),
                go: say("key.new_secret"),
                call: "keys.new_secret",
                body: (on) => ({ keep_old: on }),
                made: (value) => [value as KeyMade],
                done: say("key.has_new_secret"),
              }),
            ),
          ),
      ),
      parts.some((x) => x !== false) &&
        section(
          say(mine && k.above === undefined ? "key.no_longer" : "key.take_or_end"),
          undefined,
          h("div", { class: "cp-panel" }, ...parts),
        ),
    );
  };

  const s = sheet(page, say("list.loading"), () => edit.draw(), list.back);
  const edit = editor(page, {
    s,
    signal,
    save: "keys.save",
    input: { id },
    read,
    saved: async (value) => {
      const { key, secret } = value as { key: Key; secret?: string };
      await showSecrets(said, s.once, secret === undefined ? [] : [{ key, secret }]);
    },
  });
  page.hear(list.call, () => void edit.draw(), signal);
  void edit.draw();
  return edit.view(say("own.key"));
}
