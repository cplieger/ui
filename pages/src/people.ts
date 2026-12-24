/**
 * people.ts: who has an account and what each may do, and one person. The
 * same in every app, on the calls of cplieger/access.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { reportErrors } from "../../src/forms/form/form.js";
import { place } from "./address.js";
import { h, link, mark, uid, type Child } from "./draw.js";
import { at, foreign } from "./entry.js";
import type { Page, View } from "./run.js";
import { savingForm, type Saving } from "./saving.js";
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
const HERE = "/settings/people";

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
          const to = place(`${HERE}/${String(p.id)}`);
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
        return atField(name, here) ?? page.why(a);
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
  let saving: Saving | undefined;
  let tag: string | undefined;
  let life: AbortController | undefined;
  const mayEdit = page.may("people.save");
  const read = async (): Promise<void> => {
    const all = await Promise.all([s.send("people.get", { id }), s.send("permissions.list")]);
    if (signal.aborted || (saving !== undefined && saving.guard.count > 0)) {
      return; // what is typed is not taken away; the save says when it is old
    }
    s.show(all, () => {
      const [got, list] = all;
      const p = (got.ok ? got.value : undefined) as Person;
      tag = got.ok ? got.tag : undefined;
      const name = foreign(p.name);
      s.heading.replaceChildren(h("bdi", {}, foreign(p.shown)));
      document.title = `${foreign(p.shown)} · ${page.app.name}`;
      s.meta.replaceChildren(
        `${say("people.signs_in_as", { name })} · ${say("own.made", { time: at(p.made, page.lang) })}`,
      );
      s.tools.replaceChildren(...[stateOf(page, p)].filter((x) => typeof x === "object"));
      const permissions = (list.ok ? list.value : { items: [] }) as {
        items: readonly Permission[];
      };
      return [form(p, permissions.items), help(p, name)];
    });
  };
  const form = (p: Person, all: readonly Permission[]): HTMLElement => {
    life?.abort();
    life = new AbortController();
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
    for (const box of ticks.querySelectorAll<HTMLInputElement>("input")) {
      box.disabled = all.some((x) => x.name === box.value && !x.give_people);
    }
    const off = h("input", {
      class: "cp-checkbox",
      type: "checkbox",
      id: `${shown}-off`,
      name: "off",
    });
    off.defaultChecked = p.off;
    saving = savingForm(
      said,
      AbortSignal.any([signal, life.signal]),
      [
        h(
          "div",
          { class: "cp-panel" },
          h(
            "div",
            { class: "cp-setting" },
            h("div", {}, h("label", { class: "cp-label", for: shown }, say("people.shown"))),
            input,
          ),
          page.admin() && adminBox(page, p.admin),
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
        !p.admin &&
          section(say("people.rights"), undefined, h("div", { class: "cp-panel" }, ticks)),
      ],
      async (from, summary) => {
        const kept = p.admin
          ? [...p.holds]
          : [...ticks.querySelectorAll<HTMLInputElement>("input")]
              .filter((b) => b.checked)
              .map((b) => b.value);
        const box = from.querySelector<HTMLInputElement>('input[name="admin"]');
        const a = await page.send(
          "people.save",
          {
            id,
            body: {
              shown: input.value.trim(),
              admin: box?.checked ?? p.admin,
              holds: kept,
              off: off.checked,
            },
          },
          tag === undefined ? {} : { tag },
        );
        if (a.ok) {
          saving = undefined;
          announce(say("form.saved"));
          await read();
          return;
        }
        const here = fault(said, a, "shown");
        reportErrors(from, here === undefined ? [] : [{ field: input, message: here }], {
          summary,
          heading: (count) => say("form.wrong", { count }),
        });
        if (here === undefined) {
          s.complain(a.code === "changed" ? say("people.changed") : page.why(a));
        }
      },
      mayEdit,
    );
    saving.form.className = "cp-page-sections";
    return saving.form;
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
          s.press(say("own.remove"), small(name, say("own.remove")), async () => {
            const gone = await inWindow(said, {
              title: say("people.remove_ask", { name }),
              body: () => [h("p", {}, say("people.remove_why"))],
              go: say("own.remove"),
              danger: true,
              send: async () => {
                const a = await s.send("people.remove", { id });
                return a.ok ? undefined : page.why(a);
              },
            });
            if (gone) {
              saving = undefined;
              announce(say("people.removed"));
              page.go(HERE);
            }
          }),
        ),
    ];
    return (
      parts.some((x) => x !== false) &&
      section(say("people.help"), undefined, h("div", { class: "cp-panel" }, ...parts))
    );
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
  const s = sheet(page, say("list.loading"), read, HERE);
  page.hear(
    "people.get",
    (changed) => {
      if (changed === undefined || changed === id) {
        void read();
      }
    },
    signal,
  );
  void read();
  return {
    root: s.root,
    title: say("people.title"),
    unsaved: () => (saving?.guard.count ?? 0) > 0,
    leave: () => saving?.guard.leave() ?? Promise.resolve(true),
  };
}
