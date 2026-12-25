/**
 * setting-fields.ts: the fields of one section of an app's settings, drawn
 * from what the section says about itself: its kinds, limits, secrets and
 * lists of entries. Knows how to read them back and where a fault belongs.
 * @module
 */

import { announce } from "../../src/feedback/announce/announce.js";
import { registerPiece, touched } from "../../src/forms/form/pieces.js";
import { enhanceReveal } from "../../src/forms/secret/secret.js";
import { outside } from "./address.js";
import {
  button,
  choiceField,
  glyph,
  h,
  severalField,
  textField,
  uid,
  yesField,
  type Child,
  type Option,
} from "./draw.js";
import type { Fields } from "./editor.js";
import { away, foreign } from "./entry.js";
import type { Page } from "./run.js";
import type { Shape } from "./screens.js";
import { section } from "./sheet.js";
import { written } from "./speech.js";

/** What a section says about one of its fields. */
export interface Told {
  /** `sites[].url` for a field of a list's entries. */
  readonly path: string;
  /** text, number, switch, choice, choices, secret, list, map, object, or a
   *  form's word such as address or minutes. */
  readonly kind: string;
  readonly min?: number | null;
  readonly max?: number | null;
  readonly restart?: boolean;
  /** What can be chosen, where the shapes do not say it. */
  readonly options?: readonly Option[];
  /** A secret's: the fields beside it that say where it is sent. */
  readonly for?: readonly string[];
}
interface Node extends Told {
  readonly name: string;
  readonly kids: Node[];
}
/** One field on the page, or a group of them. */
interface Slot {
  readonly root: HTMLElement;
  /** Its value as the call takes it. */
  readonly read: () => unknown;
  /** The control a fault below this field belongs to. */
  readonly at: (path: readonly string[]) => HTMLElement;
  /** Hears that the secret would now go to another address. */
  readonly moves?: (on: boolean) => void;
}
type Row = Readonly<Record<string, unknown>>;
const isRow = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);
/** A plain value as it is typed. */
export const textOf = (v: unknown): string =>
  typeof v === "string" ? v : v == null ? "" : JSON.stringify(v);
const plain = (path: string): string => path.replace(/\[\]|\{\}/g, "");

/** The fields as a tree, by the names in their paths. */
function tree(fields: readonly Told[]): Node[] {
  const top: Node[] = [];
  const all = new Map<string, Node>();
  for (const f of fields) {
    const path = plain(f.path);
    const cut = path.lastIndexOf(".");
    const node: Node = { ...f, path, name: path.slice(cut + 1), kids: [] };
    all.set(path, node);
    (all.get(path.slice(0, Math.max(cut, 0)))?.kids ?? top).push(node);
  }
  return top;
}
const SIGNS = new Set(["minutes", "seconds", "hours", "days"]);
/** The app's word for a field, or nothing. */
const wordOf = (page: Page, set: string, path: string): string | undefined => {
  const own = page.said.word("set", `${set}.${path}`);
  return own === `${set}.${path}` ? undefined : own;
};
const openShape = (page: Page, s: Shape | undefined): Shape | undefined =>
  s?.r === undefined ? s : (page.app.api.SHAPES[s.r] ?? s);
const shapeBelow = (page: Page, s: Shape | undefined, name: string): Shape | undefined => {
  const f = openShape(page, s)?.f;
  return f?.[name] ?? f?.[`${name}?`];
};
/** An entry of a list by its first text, as its own line names it. */
const entryName = (n: Node, read: () => Row): string | undefined => {
  const first = n.kids.find((k) => k.name !== "id" && (k.kind === "text" || k.kind === "address"));
  const text = first === undefined ? undefined : read()[first.name];
  return typeof text === "string" && text.trim() !== "" ? foreign(text) : undefined;
};

/** A section in words: each field with what it holds, a secret only as
 *  saved or not. */
export function settingFacts(
  page: Page,
  spec: Pick<Section, "set" | "told" | "shape" | "value">,
): readonly (readonly [name: string, value: string])[] {
  const { set, told, shape, value } = spec;
  const { say } = page.said;
  const none = say("set.none");
  const join = (all: readonly string[]): string => (all.length === 0 ? none : all.join(", "));
  const words = (n: Node, s: Shape | undefined, v: unknown): string => {
    const many = Array.isArray(v) ? (v as readonly unknown[]) : [];
    switch (n.kind) {
      case "secret":
        return say(isRow(v) && v["set"] === true ? "set.secret_there" : "set.none");
      case "switch":
        return say(v === true ? "set.yes" : "set.no");
      case "choice":
        return textOf(v) === "" ? none : page.word(s?.r, foreign(textOf(v)));
      case "choices":
        return join(
          many.map(
            (x) =>
              n.options?.find((o) => o.value === x)?.words ??
              page.word(s?.i?.r, foreign(textOf(x))),
          ),
        );
      case "list":
        return join(
          many.map((x) =>
            n.kids.length === 0
              ? foreign(textOf(x))
              : ((isRow(x) ? entryName(n, () => x) : undefined) ?? say("set.new_entry")),
          ),
        );
      case "map":
        return join(isRow(v) ? Object.keys(v).map(foreign) : []);
      case "object":
        return n.kids
          .map((k) => {
            const inner = words(k, shapeBelow(page, s, k.name), isRow(v) ? v[k.name] : undefined);
            return `${wordOf(page, set, k.path) ?? k.name}: ${inner}`;
          })
          .join(" · ");
      default:
        return typeof v === "number"
          ? new Intl.NumberFormat(
              page.lang,
              SIGNS.has(n.kind)
                ? { style: "unit", unit: n.kind.slice(0, -1), unitDisplay: "long" }
                : {},
            ).format(v)
          : textOf(v) === ""
            ? none
            : foreign(textOf(v));
    }
  };
  return tree(told)
    .filter((n) => n.name !== "id")
    .map((n) => [
      wordOf(page, set, n.path) ?? n.name,
      words(n, shapeBelow(page, shape, n.name), value[n.name]),
    ]);
}

interface Section {
  /** Its name in the words: `set.search.every`. */
  readonly set: string;
  readonly told: readonly Told[];
  readonly shape: Shape | undefined;
  readonly value: Row;
  /** The paths of what is fixed where the app is started. */
  readonly fixed?: readonly string[];
  /** Whether the person may change it at all. */
  readonly edit: boolean;
  /** Said beside a field's own help, by its path. */
  readonly notes?: Readonly<Record<string, string>>;
  readonly signal: AbortSignal;
}
export function settingFields(page: Page, spec: Section): Fields {
  const { set, told, shape, value, fixed = [], edit, notes = {}, signal } = spec;
  const { said } = page;
  const { say } = said;
  const { WORDS } = page.app.api;
  /** What is written beside the fields follows them, also when a reset puts
   *  them back without a word. */
  const follow = new Set<() => void>();
  document.addEventListener(
    "reset",
    () => {
      setTimeout(() => {
        for (const f of follow) {
          f();
        }
      });
    },
    { capture: true, signal },
  );
  const word = (path: string): string | undefined => wordOf(page, set, path);
  const named = (n: Node): string => word(n.path) ?? n.name;
  const open = (s: Shape | undefined): Shape | undefined => openShape(page, s);
  const below = (s: Shape | undefined, name: string): Shape | undefined =>
    shapeBelow(page, s, name);
  const isFixed = (path: string): boolean =>
    fixed.some((f) => plain(f) === path || path.startsWith(`${plain(f)}.`));

  const helpOf = (n: Node, numeric: boolean): string | undefined => {
    const { min, max } = n;
    const limits =
      numeric && min != null && max != null
        ? say(SIGNS.has(n.kind) ? `set.${n.kind}` : "set.between", {
            min: written(min, page.lang),
            max: written(max, page.lang),
          })
        : SIGNS.has(n.kind)
          ? say(`set.${n.kind}_plain`)
          : undefined;
    const parts = [
      word(`${n.path}.help`),
      notes[n.path],
      limits,
      n.restart === true && say("set.restart"),
      isFixed(n.path) && say("set.fixed"),
    ].filter((x) => typeof x === "string");
    return parts.length === 0 ? undefined : parts.join(" ");
  };

  const secretSlot = (n: Node, v: unknown): Slot => {
    const stored = isRow(v) && v["set"] === true;
    const id = uid("secret");
    const input = h("input", {
      class: "cp-input",
      id,
      type: "password",
      autocomplete: "new-password",
      autocapitalize: "none",
      spellcheck: "false",
      name: n.path,
      "aria-describedby": `${id}-help`,
    });
    const show = h(
      "button",
      {
        class: "cp-button",
        "data-variant": "quiet",
        type: "button",
        "aria-label": say("set.show_secret"),
        "data-cp-tip": say("set.show_secret"),
      },
      glyph("eye"),
      h("span", {
        class: "cp-icon",
        "data-cp-icon": "eye-off",
        "data-part": "on",
        "aria-hidden": "true",
      }),
    );
    enhanceReveal(show, input, { signal });
    const forget = h("input", {
      class: "cp-checkbox",
      type: "checkbox",
      name: `${n.path}.clear`,
    });
    const help = [say(stored ? "set.secret_saved" : "set.secret_none"), helpOf(n, false)]
      .filter((x) => x !== undefined)
      .join(" ");
    const moved = h("span", { class: "cp-help", "aria-live": "polite" });
    return {
      root: h(
        "div",
        { class: "cp-setting" },
        h(
          "div",
          {},
          h("label", { class: "cp-label", for: id }, named(n)),
          h("span", { class: "cp-help", id: `${id}-help` }, help),
          moved,
          stored && h("label", { class: "cp-page-forget" }, forget, say("set.secret_forget")),
        ),
        h("div", { class: "cp-input-wrap" }, input, show),
      ),
      read: () =>
        input.value !== ""
          ? { value: input.value }
          : forget.checked
            ? { clear: true }
            : isRow(v)
              ? v
              : undefined,
      moves: (on) => {
        const words = on && stored ? say("set.secret_moves") : "";
        if (moved.textContent !== words) {
          moved.textContent = words;
        }
      },
      at: () => input,
    };
  };

  /** A list of entries: each opens to its own fields. */
  const listSlot = (n: Node, s: Shape | undefined, v: unknown): Slot => {
    const box = h("div", { class: "cp-accordion" });
    const none = h("p", { class: "cp-meta" }, say("set.no_entries"));
    interface Entry {
      readonly root: HTMLDetailsElement;
      readonly slots: Group;
      readonly was: Row;
    }
    let entries: Entry[] = [];
    const locked = !edit || isFixed(n.path);
    const full = (): boolean => n.max != null && entries.length >= n.max;
    const titleOf = (e: Entry): string =>
      entryName(n, () => e.slots.read()) ?? say("set.new_entry");
    const settle = (): void => {
      none.hidden = entries.length > 0;
      box.hidden = entries.length === 0;
      if (full()) {
        add.setAttribute("aria-disabled", "true");
      } else {
        add.removeAttribute("aria-disabled");
      }
    };
    const make = (was: Row, isOpen: boolean): Entry => {
      const slots = group(n.kids, open(s)?.i, was);
      const title = h("bdi", {});
      const remove = button(say("own.remove"), { small: true });
      const root = h(
        "details",
        {},
        h("summary", {}, title),
        h("div", { class: "cp-page-entry" }, ...slots.roots, !locked && h("div", {}, remove)),
      );
      root.open = isOpen;
      const e: Entry = { root, slots, was };
      const name = (): void => {
        const words = titleOf(e);
        title.textContent = words;
        remove.setAttribute("aria-label", `${say("own.remove")}: ${words}`);
      };
      name();
      follow.add(name);
      root.addEventListener("input", name);
      remove.addEventListener("click", () => {
        const i = entries.indexOf(e);
        const words = titleOf(e);
        entries = entries.filter((x) => x !== e);
        root.remove();
        settle();
        touched(box);
        const next = (entries[i] ?? entries[i - 1])?.root.querySelector("summary");
        (next ?? add).focus();
        announce(say("set.removed", { name: words }));
      });
      return e;
    };
    const add = button(word(`${n.path}.add`) ?? say("set.add"), { icon: "plus" });
    add.addEventListener("click", () => {
      if (full()) {
        announce(say("fault.at_most", { max: n.max ?? 0 }), "assertive");
        return;
      }
      const e = make({}, true);
      entries.push(e);
      box.append(e.root);
      settle();
      touched(box);
      e.root.querySelector<HTMLElement>("input, select, textarea")?.focus();
    });
    const fill = (all: readonly unknown[]): void => {
      entries = all.map((x) => make(isRow(x) ? x : {}, false));
      box.replaceChildren(...entries.map((e) => e.root));
      settle();
    };
    fill(Array.isArray(v) ? v : []);
    // The app gives a new entry its mark: until then it is empty.
    const mark = n.kids.some((k) => k.name === "id") ? { id: "" } : {};
    const read = (): unknown[] => entries.map((e) => ({ ...mark, ...e.was, ...e.slots.read() }));
    registerPiece(
      {
        element: box,
        value: () => ({ [n.path]: read().map((x) => JSON.stringify(x)) }),
        set: (now) => {
          fill((now[n.path] ?? []).map((x) => JSON.parse(x) as unknown));
          touched(box);
        },
      },
      signal,
    );
    return {
      root: section(named(n), helpOf(n, false), none, box, !locked && h("div", {}, add)),
      read,
      at: ([i, ...rest]) => {
        const e = i === undefined ? undefined : entries[Number(i)];
        if (e === undefined) {
          return add;
        }
        e.root.open = true;
        return e.slots.at(rest) ?? e.root;
      },
    };
  };

  /** Several short texts or numbers, one on each line. */
  const linesSlot = (n: Node, s: Shape | undefined, v: unknown): Slot => {
    const numeric = s?.i?.k === "integer" || s?.i?.k === "number";
    const help = [helpOf(n, false), say("set.one_per_line")]
      .filter((x) => x !== undefined)
      .join(" ");
    const text = (Array.isArray(v) ? v : []).map(textOf).join("\n");
    const f = textField(n.path, named(n), help, text, "long");
    return {
      ...f,
      read: () =>
        (f.control as HTMLTextAreaElement).value
          .split("\n")
          .map((x) => x.trim())
          .filter((x) => x !== "")
          .map((x) => (numeric && Number.isFinite(Number(x)) ? Number(x) : x)),
      at: () => f.control,
    };
  };

  const slot = (n: Node, s: Shape | undefined, v: unknown): Slot => {
    const input = (): string => (f.control as HTMLInputElement).value;
    const words = named(n);
    let f: { readonly root: HTMLElement; readonly control: HTMLElement };
    const one = (read: () => unknown): Slot => ({ root: f.root, read, at: () => f.control });
    const known = (type: string | undefined): readonly string[] => [
      // What it holds stays to be chosen, also when a newer app sent it.
      ...new Set([...(WORDS[type ?? ""] ?? []), ...[v ?? []].flat().map(textOf)]),
    ];
    if (n.kind === "secret") {
      return secretSlot(n, v);
    }
    if (n.kind === "switch") {
      f = yesField(n.path, words, helpOf(n, false), v === true);
      return one(() => (f.control as HTMLInputElement).checked);
    }
    if (n.kind === "choice") {
      const type = s?.r;
      const none = s?.n === 1 ? [{ value: "", words: say("set.none") }] : [];
      f = choiceField(n.path, words, helpOf(n, false), textOf(v), [
        ...none,
        ...known(type).map((x) => ({ value: x, words: page.word(type, foreign(x)) })),
      ]);
      return one(() => (input() === "" && s?.n === 1 ? null : input()));
    }
    if (n.kind === "choices") {
      const type = s?.i?.r;
      const on = new Set((Array.isArray(v) ? v : []).map(textOf));
      const words_ = (x: string): string =>
        n.options?.find((o) => o.value === x)?.words ?? page.word(type, foreign(x));
      const offered = [...new Set([...(n.options ?? []).map((o) => o.value), ...known(type)])];
      f = severalField(
        n.path,
        words,
        helpOf(n, false),
        offered.map((x) => ({ value: x, words: words_(x), on: on.has(x) })),
      );
      return one(() =>
        [...f.control.querySelectorAll<HTMLInputElement>("input:checked")].map((i) => i.value),
      );
    }
    if (n.kind === "list") {
      return n.kids.length > 0 ? listSlot(n, s, v) : linesSlot(n, s, v);
    }
    if (n.kind === "object") {
      const inner = group(n.kids, s, isRow(v) ? v : {});
      return {
        root: section(words, helpOf(n, false), h("div", { class: "cp-panel" }, ...inner.roots)),
        read: () => ({ ...(isRow(v) ? v : {}), ...inner.read() }),
        at: (path) => inner.at(path) ?? inner.roots[0] ?? document.body,
      };
    }
    if (n.kind === "map") {
      const root = h("div", { class: "cp-setting" }, h("div", {}, words), say("set.by_call"));
      return { root, read: () => v, at: () => root };
    }
    const numeric = s?.k === "integer" || s?.k === "number";
    f = textField(
      n.path,
      words,
      helpOf(n, numeric),
      textOf(v),
      numeric ? "number" : (n.max ?? 0) >= 500 ? "long" : "text",
    );
    if (n.kind === "address") {
      f.control.setAttribute("inputmode", "url");
      f.control.setAttribute("autocapitalize", "none");
      f.control.setAttribute("spellcheck", "false");
    }
    return one(() => {
      const text = input().trim();
      if (text === "" && s?.n === 1) {
        return null;
      }
      return !numeric
        ? text
        : text === ""
          ? undefined
          : Number.isFinite(Number(text))
            ? Number(text)
            : text;
    });
  };
  interface Group {
    readonly roots: readonly HTMLElement[];
    readonly read: () => Record<string, unknown>;
    readonly at: (path: readonly string[]) => HTMLElement | undefined;
  }
  const group = (nodes: readonly Node[], s: Shape | undefined, v: Row): Group => {
    const all = nodes
      .filter((n) => n.name !== "id") // the app's own mark of an entry
      .map((n) => ({ n, slot: slot(n, below(s, n.name), v[n.name]) }));
    for (const x of all) {
      // Where to get what belongs in here, such as a key made on a site's page.
      const words = word(`${x.n.path}.get`);
      const to = outside(page.app.links?.[`set.${set}.${x.n.path}.get`] ?? "");
      if (words !== undefined && to?.startsWith("https:") === true) {
        x.slot.root.querySelector(":scope > div")?.append(away(page, to, words));
      }
      if (isFixed(x.n.path)) {
        for (const c of x.slot.root.querySelectorAll<HTMLInputElement>(
          "input, select, textarea, details button",
        )) {
          c.disabled = true;
        }
      }
    }
    // A stored secret goes with its address: said while the address changes.
    const read = (): Record<string, unknown> =>
      Object.fromEntries(all.map((x) => [x.n.name, x.slot.read()]));
    for (const { n, slot: secret } of all.filter((x) => x.slot.moves !== undefined)) {
      const look = (): void => {
        const now = read();
        secret.moves?.((n.for ?? []).some((f) => textOf(now[f]) !== textOf(v[f])));
      };
      follow.add(look);
      for (const f of all.filter((x) => n.for?.includes(x.n.name))) {
        f.slot.root.addEventListener("input", look);
      }
    }
    return {
      roots: all.map((x) => x.slot.root),
      read,
      at: ([name, ...rest]) => all.find((x) => x.n.name === name)?.slot.at(rest),
    };
  };

  const top = tree(told);
  const wide = new Set(top.filter((n) => n.kids.length > 0).map((n) => n.name));
  const whole = group(top, shape, value);
  const roots: HTMLElement[] = [];
  const short: Child[] = [];
  top
    .filter((n) => n.name !== "id")
    .forEach((n, i) => {
      const root = whole.roots[i];
      if (root !== undefined && wide.has(n.name)) {
        roots.push(root);
      } else {
        short.push(root);
      }
    });
  if (short.length > 0) {
    roots.unshift(h("div", { class: "cp-panel" }, ...short));
  }
  return {
    roots,
    read: () => ({ ...value, ...whole.read() }),
    at: (path) => whole.at(path.split(/[.[\]]+/).filter((x) => x !== "")),
  };
}
