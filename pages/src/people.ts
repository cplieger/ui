/**
 * people.ts: who has an account and what each may do, and one person. The
 * same in every app, on the calls of cplieger/access.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { place } from "./address.js";
import { showError } from "../../src/forms/form/form.js";
import { h, link, mark, select, uid, type Child } from "./draw.js";
import { editor, type Fields, type Made } from "./editor.js";
import { at, foreign } from "./entry.js";
import { showSecrets, type KeyMade } from "./keys.js";
import type { Page, View } from "./run.js";
import type { Answer } from "./screens.js";
import { secrets } from "./secrets.js";
import {
  atField,
  every,
  fault,
  permissionTicks,
  rows,
  section,
  setting,
  sheet,
  small,
  ticked,
  type Permission,
} from "./sheet.js";
import { inWindow } from "./window.js";

export interface Person {
  readonly id: number;
  readonly name: string;
  readonly shown: string;
  readonly admin: boolean;
  readonly holds: readonly string[];
  readonly off: boolean;
  readonly joined: boolean;
  readonly service: boolean;
  readonly asleep: boolean;
  readonly made: string;
}
interface CodeMade {
  readonly code: string;
  readonly ends: string;
}
const listAt = (page: Page): string => `${page.settings}/people`;

/** Whether somebody gets in, and why not. */
function stateOf(page: Page, p: Person): Child {
  const { say } = page.said;
  return p.off
    ? mark("warning", say("people.off"))
    : p.asleep
      ? mark("warning", say("own.asleep"))
      : p.joined
        ? mark("success", say("people.joined"))
        : mark("neutral", say("people.invited"));
}
/** The switch that makes an admin, drawn for admins alone. */
function adminBox(page: Page, on: boolean): HTMLElement {
  const { say } = page.said;
  const id = uid("admin");
  const box = h("input", {
    class: "cp-checkbox",
    type: "checkbox",
    id,
    name: "admin",
    "aria-describedby": `${id}-help`,
  });
  box.defaultChecked = on;
  return h(
    "div",
    { class: "cp-setting" },
    h(
      "div",
      {},
      h("label", { class: "cp-label", for: id }, say("people.admin")),
      h("span", { class: "cp-help", id: `${id}-help` }, say("people.admin_help")),
    ),
    box,
  );
}

export function peopleView(page: Page, signal: AbortSignal): View {
  const { said } = page;
  const { say } = said;
  const read = async (): Promise<void> => {
    const a = await every(page, "people.list");
    if (signal.aborted) {
      return;
    }
    s.show([a.answer], () => {
      const people = a.items as readonly Person[];
      s.meta.textContent = say("people.count", { count: people.length });
      const asleep = people.filter((p) => p.asleep).length;
      return [
        asleep > 1 &&
          page.may("people.wake_all") &&
          section(
            say("people.all_asleep"),
            say("people.all_asleep_help"),
            h(
              "div",
              {},
              s.press(say("people.wake_all"), {}, () =>
                s.change("people.wake_all", {}, say("people.woken")),
              ),
            ),
          ),
        rows(people, (p) => {
          const to = place(`${listAt(page)}/${String(p.id)}`);
          const name = h("bdi", {}, foreign(p.shown));
          const may = p.admin
            ? say("people.is_admin")
            : say("people.may", { count: p.holds.length });
          return {
            title: to === undefined ? name : link(to, { "data-open": "" }, name),
            facts: p.shown === p.name ? may : `${foreign(p.name)} · ${may}`,
            end: stateOf(page, p),
          };
        }),
      ];
    });
  };
  const s = sheet(page, say("people.title"), read);
  const add = async (): Promise<void> => {
    const list = await s.send("permissions.list");
    if (!list.ok) {
      s.complain(page.why(list));
      return;
    }
    const all = (list.value as { items: readonly Permission[] }).items;
    let form: HTMLElement | undefined;
    let made: CodeMade | undefined;
    let who = "";
    const did = await inWindow(said, {
      title: say("people.add"),
      go: say("people.add_go"),
      body: (life) => {
        const name = secrets(said, life).field("name", say("sign.name"), say("people.name_help"), {
          maxlength: "64",
          autocomplete: "off",
        });
        form = h(
          "div",
          { class: "cp-stack" },
          name.root,
          page.admin() && adminBox(page, false),
          permissionTicks(
            said,
            all.filter((p) => p.give_people),
            new Set(),
          ),
        );
        return [form];
      },
      send: async () => {
        const name = form?.querySelector<HTMLInputElement>('input[name="name"]');
        who = name?.value.trim() ?? "";
        const a = await s.send("people.add", {
          body: {
            name: who,
            admin: form?.querySelector<HTMLInputElement>('input[name="admin"]')?.checked ?? false,
            holds: [...ticked(form, "holds"), ...ticked(form, "grave")],
          },
        });
        if (a.ok) {
          made = a.value as CodeMade;
          return undefined;
        }
        const here = fault(said, a, "name") ?? (a.code === "name_taken" ? page.why(a) : undefined);
        return atField(name, here, page.why(a));
      },
    });
    if (did && made !== undefined) {
      await giveCode(page, s.once, who, made);
      await read();
    }
  };
  if (page.may("people.add")) {
    s.tools.append(s.press(say("people.add"), { icon: "plus" }, add));
  }
  page.hear("people.list", () => void read(), signal);
  void read();
  return { root: s.root, title: say("people.title") };
}
const giveCode = (
  page: Page,
  once: (title: string, lead: string, name: string, text: string) => Promise<boolean>,
  name: string,
  made: CodeMade,
): Promise<boolean> =>
  once(
    page.said.say("people.code_title", { name }),
    page.said.say("people.code_lead", {
      name,
      address: location.host,
      time: at(made.ends, page.lang),
    }),
    page.said.say("people.code"),
    made.code,
  );

export function personView(page: Page, id: string, signal: AbortSignal): View {
  const { said } = page;
  const { say } = said;
  const read = async (): Promise<Made | Answer> => {
    const [got, list] = await Promise.all([
      s.send("people.get", { id }),
      s.send("permissions.list"),
    ]);
    const bad = [got, list].find((a) => !a.ok);
    if (bad !== undefined || !got.ok || !list.ok) {
      return bad ?? got;
    }
    const p = got.value as Person;
    const name = foreign(p.name);
    const permissions = (list.value as { items: readonly Permission[] }).items;
    return {
      head: () => {
        s.heading.replaceChildren(h("bdi", {}, foreign(p.shown)));
        document.title = `${foreign(p.shown)} · ${page.app.name}`;
        s.meta.replaceChildren(
          `${say("people.signs_in_as", { name })} · ${say("own.made", { time: at(p.made, page.lang) })}`,
        );
        s.tools.replaceChildren(...[stateOf(page, p)].filter((x) => typeof x === "object"));
      },
      tag: got.tag,
      value: { shown: p.shown, admin: p.admin, holds: p.holds, off: p.off },
      fields: form(p, permissions),
      after: help(p, name),
    };
  };
  const form = (p: Person, all: readonly Permission[]): Fields => {
    const shown = uid("shown");
    const input = h("input", {
      class: "cp-input",
      id: shown,
      name: "shown",
      type: "text",
      maxlength: "64",
      autocomplete: "off",
    });
    input.defaultValue = p.shown;
    const chosen = new Set(p.holds);
    // What this person holds stays to be seen, also where one may not give it.
    const may = all.filter((x) => x.give_people || chosen.has(x.name));
    const ticks = permissionTicks(said, may, chosen);
    const boxes = (): HTMLInputElement[] => [...ticks.querySelectorAll("input")];
    for (const box of boxes()) {
      box.disabled = all.some((x) => x.name === box.value && !x.give_people);
    }
    const off = h("input", {
      class: "cp-checkbox",
      type: "checkbox",
      id: `${shown}-off`,
      name: "off",
    });
    off.defaultChecked = p.off;
    const admin = page.admin() ? adminBox(page, p.admin) : undefined;
    const roots: HTMLElement[] = [
      h(
        "div",
        { class: "cp-panel" },
        h(
          "div",
          { class: "cp-setting" },
          h("div", {}, h("label", { class: "cp-label", for: shown }, say("people.shown"))),
          input,
        ),
        admin,
        h(
          "div",
          { class: "cp-setting" },
          h(
            "div",
            {},
            h("label", { class: "cp-label", for: off.id }, say("people.switch_off")),
            h("span", { class: "cp-help" }, say("people.switch_off_help")),
          ),
          off,
        ),
      ),
    ];
    if (!p.admin) {
      roots.push(section(say("people.rights"), undefined, h("div", { class: "cp-panel" }, ticks)));
    }
    return {
      roots,
      read: () => ({
        shown: input.value.trim(),
        admin: admin?.querySelector("input")?.checked ?? p.admin,
        holds: p.admin
          ? p.holds
          : [
              // In the order they came, so that an untouched list stays the same.
              ...p.holds.filter((x) => !boxes().some((b) => b.value === x && !b.checked)),
              ...boxes()
                .filter((b) => b.checked && !chosen.has(b.value))
                .map((b) => b.value),
            ],
        off: off.checked,
      }),
      at: (path) => (path === "shown" ? input : path.startsWith("holds") ? ticks : undefined),
    };
  };
  const help = (p: Person, name: string): HTMLElement | false => {
    const parts: Child[] = [
      page.may("people.code") &&
        setting(
          say("people.locked_out"),
          say("people.locked_out_help"),
          s.press(say("people.new_code"), { small: true }, () => newCode(name)),
        ),
      page.may("people.unpause") &&
        setting(
          say("people.paused"),
          say("people.paused_help"),
          s.press(say("people.unpause"), { small: true }, () =>
            s.change("people.unpause", { id }, say("people.unpaused")),
          ),
        ),
      p.asleep &&
        page.may("people.wake") &&
        setting(
          say("own.asleep"),
          say("people.asleep_help"),
          s.press(say("people.wake"), { small: true }, () =>
            s.change("people.wake", { id }, say("people.woken")),
          ),
        ),
      page.may("people.sign_out") &&
        setting(
          say("people.lost_device"),
          say("people.lost_device_help"),
          s.press(say("people.sign_out"), { small: true }, () =>
            s.change("people.sign_out", { id }, say("people.signed_out")),
          ),
        ),
      page.may("people.remove") &&
        setting(
          say("people.remove"),
          say("people.remove_help"),
          s.press(say("own.remove"), small(name, say("own.remove")), () => remove(name)),
        ),
    ];
    return (
      parts.some((x) => x !== false) &&
      section(say("people.help"), undefined, h("div", { class: "cp-panel" }, ...parts))
    );
  };
  /** Removes somebody. When they have keys, the app asks what becomes of each,
   *  and so does the window: nothing is decided for the person. */
  const remove = async (name: string): Promise<void> => {
    const fates = h("div", { class: "cp-stack" });
    const choices = (): HTMLSelectElement[] => [...fates.querySelectorAll("select")];
    let made: readonly KeyMade[] = [];
    const ask = (keys: readonly { readonly id: string; readonly name: string }[]): void => {
      const words = say("people.has_keys", { name });
      announce(words);
      // The app names those it still has to hear about: what was said about
      // the others stays.
      if (fates.childElementCount === 0) {
        fates.append(h("p", {}, words));
      }
      const known = new Set(choices().map((x) => x.dataset["key"]));
      fates.append(
        ...keys
          .filter((key) => !known.has(key.id))
          .map((key) => {
            const field = uid("fate");
            // Going on means that they become one's own, which not everybody may.
            const may = page.may("keys.take_over") && page.may("keys.list");
            const ways = may
              ? (["goes_on_with_new_secret", "goes_on", "ends"] as const)
              : (["ends"] as const);
            return h(
              "div",
              { class: "cp-field" },
              h("label", { class: "cp-label", for: field }, h("bdi", {}, foreign(key.name))),
              select(
                [
                  { value: "", words: say("people.key_choose") },
                  ...ways.map((w) => ({ value: w, words: said.word("KeyThen", w) })),
                ],
                "",
                { id: field, "data-key": key.id },
              ),
            );
          }),
      );
    };
    const gone = await inWindow(said, {
      title: say("people.remove_ask", { name }),
      body: () => [h("p", {}, say("people.remove_why")), fates],
      go: say("own.remove"),
      danger: true,
      send: async () => {
        const open = choices().find((x) => x.value === "");
        if (open !== undefined) {
          showError(open, say("people.key_choose_first"));
          open.focus();
          return "";
        }
        const a = await s.send("people.remove", {
          id,
          body: {
            keys: choices().map((x) => ({ key: Number(x.dataset["key"]), then: x.value })),
          },
        });
        if (a.ok) {
          made = (a.value as { secrets: readonly KeyMade[] }).secrets;
          return undefined;
        }
        const { keys, ids } = (a.code === "has_keys" ? a.refusal?.detail : undefined) ?? {};
        if (Array.isArray(keys) && Array.isArray(ids)) {
          ask(ids.map((x, i) => ({ id: String(x), name: String(keys[i]) })));
          choices()
            .find((x) => x.value === "")
            ?.focus();
          return ""; // a question, and no fault
        }
        return page.why(a);
      },
    });
    if (!gone) {
      return;
    }
    edit.drop();
    announce(say("people.removed"));
    await showSecrets(said, s.once, made);
    page.go(listAt(page));
  };
  const newCode = async (name: string): Promise<void> => {
    let both: HTMLInputElement | undefined;
    let made: CodeMade | undefined;
    const did = await inWindow(said, {
      title: say("people.new_code"),
      go: say("people.new_code"),
      body: () => {
        const box = uid("both");
        both = h("input", { class: "cp-checkbox", type: "checkbox", id: box });
        return [
          h("p", {}, say("people.new_code_lead", { name })),
          h(
            "div",
            { class: "cp-setting" },
            h("div", {}, h("label", { class: "cp-label", for: box }, say("people.new_code_both"))),
            both,
          ),
        ];
      },
      send: async () => {
        const a = await s.send("people.code", {
          id,
          body: { second_factor: both?.checked === true },
        });
        if (a.ok) {
          made = a.value as CodeMade;
          return undefined;
        }
        return page.why(a);
      },
    });
    if (did && made !== undefined) {
      await giveCode(page, s.once, name, made);
    }
  };
  const s = sheet(page, say("list.loading"), () => edit.draw(), listAt(page));
  const edit = editor(page, { s, signal, save: "people.save", input: { id }, read });
  page.hear(
    "people.get",
    (changed) => {
      if (changed === undefined || changed === id) {
        void edit.draw();
      }
    },
    signal,
  );
  void edit.draw();
  return edit.view(say("people.title"));
}
