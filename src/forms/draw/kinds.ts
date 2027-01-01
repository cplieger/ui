/**
 * kinds.ts — how each kind of field looks and what it finds wrong with what
 * stands in it: one row in one table for each. Whatever shows a field, a form,
 * a list or a question before an act, takes it from here.
 * @module
 */

import { isImeKey } from "../../core/ime/ime.js";
import { h, type Kid } from "../../core/draw/draw.js";
import { announce } from "../../feedback/announce/announce.js";
import { bytes, number as inWords, separators } from "../../core/format/format.js";
import { isFile } from "../../core/realm/realm.js";
import { enhanceFiles } from "../file/file.js";
import { pieceOf } from "../form/pieces.js";
import { enhanceReveal } from "../secret/secret.js";
import { enhanceTokens } from "../tokens/tokens.js";
import { numberIn, readAmount, writeAmount } from "./amount.js";
import { enhanceCombobox } from "../combobox/combobox.js";
import type { Choice, Field, FieldOf, Kind } from "./fields.js";
import { isEmpty, same, type Secret, type Value } from "./model.js";
import type { AllWords } from "./words.js";

/** A value of a choice that cannot be taken now, and why. */
export interface ClosedValue {
  readonly value: string;
  readonly text: string;
}

/** A control whose inside belongs to its helper and not to the drawing. */
export interface OwnControl {
  /** Is told the value at every drawing. */
  readonly update: (value: Value) => void;
  /** Whether something is typed that is no value yet. */
  readonly pending: () => boolean;
  /** Makes a value of it. */
  readonly settle: () => void;
  /** Forgets it. */
  readonly drop: () => void;
  /** What is wrong with what is typed and stays no value. */
  readonly wrong?: () => string | undefined;
}

interface FieldEnv {
  /** The id of the control. */
  readonly id: string;
  readonly value: Value;
  /** What stands in the field as it was typed, where that is not how its
   *  value would be written. */
  readonly typed?: string | undefined;
  /** What a person has made of it. */
  readonly put: (value: Value, typed?: string) => void;
  /** Somebody is in the control now. */
  readonly isIn: boolean;
  /** To call when somebody has come into the control or left it. */
  readonly passed: () => void;
  /** To call when what `pending` answers may have changed. */
  readonly typing: () => void;
  /** It is saved as soon as it is changed. */
  readonly atOnce: boolean;
  /** What is chosen and no choice any more. */
  readonly lost: readonly Choice[];
  /** The choices are there, and not on their way or unread. */
  readonly isRead: boolean;
  /** Takes a control that changes its own markup. Gives what ends it. */
  readonly own: (control: OwnControl) => () => void;
  /** For the control: whether it is wrong or closed, and what describes it. */
  readonly props: Readonly<Record<string, string | boolean | undefined>>;
  readonly closed: readonly ClosedValue[];
  readonly words: AllWords;
}

interface Row<K extends Kind> {
  readonly draw: (field: FieldOf<K>, env: FieldEnv) => Kid;
  /** What is wrong with a value, before the server is asked. */
  readonly wrong?: (field: FieldOf<K>, value: Value, words: AllWords) => string | undefined;
  /** The value in words, for a note. */
  readonly say?: (field: FieldOf<K>, value: Value, words: AllWords) => string;
  /** One control has no name of its own to be labelled: a set of them, or a
   *  secret. The label is then a legend or a text. */
  readonly set?: true;
}

const inputOf = (event: Event): HTMLInputElement => event.currentTarget as HTMLInputElement;
const textIn = (value: Value): string =>
  typeof value === "string" || typeof value === "number" ? String(value) : "";
/** An address typed as a host, with a port or a path: what stands in front of it. */
const BARE = /^(?:\[[\da-f:.]+\]|[a-z\d_-]+(?:\.[a-z\d_-]+)*\.?)(?::\d+)?(?:[/?#].*)?$/iu;
/** A host at home, by the list of `httpclient.HomeProxyFunc` in cplieger/go: a
 *  name without a dot, or with an ending that only one's own network has, and
 *  a private, shared, link-local or loopback address. */
const HOME =
  /^(?:[^.[]+|.+\.(?:local|lan|home|localdomain|home\.arpa|internal|localhost|fritz\.box)|(?:10|127|192\.168|169\.254|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.[\d.]+|\[(?:::1|f[cd]|fe[89ab]).*)\.?$/iu;
/** `typed` with its scheme, `http` at home and `https` elsewhere. It stands in
 *  the field before it is saved, so nobody sends a secret in the open without
 *  having seen it. */
const whole = (typed: string): string => {
  const address = `http://${typed}`;
  return !BARE.test(typed) || !URL.canParse(address)
    ? typed
    : HOME.test(new URL(address).hostname)
      ? address
      : `https://${typed}`;
};
const icon = (name: string, part?: string): Kid =>
  h("span", { class: "cp-icon", "data-cp-icon": name, "data-part": part, "aria-hidden": "true" });

const limits = (
  n: number,
  { min, max }: { readonly min?: number; readonly max?: number },
  say: (n: number) => string,
  words: AllWords,
): string | undefined => {
  if ((min === undefined || n >= min) && (max === undefined || n <= max)) {
    return undefined;
  }
  if (min !== undefined && max !== undefined) {
    return words.between(say(min), say(max));
  }
  return min === undefined ? words.atMost(say(max ?? 0)) : words.atLeast(say(min));
};

/** `n` as it is read: a count of something, "100,000 lines", with the thousands
 *  apart, and a number that is a name, such as a port, as it is typed. */
const counted = ({ unit }: FieldOf<"number">, n: number): string =>
  unit === undefined ? plainly(n) : inWords(n, { maximumFractionDigits: 20 });
/** `n` in digits alone. In German "1.125" would be a thousand and more. */
const plainly = (n: number): string => String(n).replace(".", separators().decimal);

/** The place in `plain` that has as many digits before it as `at` has in `text`. */
const placeIn = (plain: string, text: string, at: number | null): number => {
  let left = text.slice(0, at ?? text.length).replaceAll(/\D/gu, "").length;
  let place = 0;
  for (; left > 0; place += 1) {
    left -= /\d/u.test(plain[place] ?? "0") ? 1 : 0;
  }
  return place;
};

/** The ids of what describes a control: its own before its field's. */
const described = (props: FieldEnv["props"], own: string | undefined): string | undefined => {
  const field = props["aria-describedby"];
  return own !== undefined && typeof field === "string"
    ? `${own} ${field}`
    : (own ?? (field as string | undefined));
};

/** Up to this many choices stand beside each other. */
const FEW = 6;
/** More than these nobody reads through: one searches. */
const MANY = 15;

/** Those that are read stand in their place by the time a field is drawn. */
const listed = (field: FieldOf<"choice" | "choices" | "shape">): readonly Choice[] =>
  "read" in field.choices ? [] : field.choices;

/** The choices under their headings, those without one first. */
const grouped = (
  choices: readonly Choice[],
  one: (choice: Choice) => Kid,
  box: (heading: string, inside: Kid) => Kid,
): Kid =>
  [...Map.groupBy(choices, ({ group = "" }) => group)]
    .toSorted(([a], [b]) => Number(a !== "") - Number(b !== ""))
    .map(([heading, inside]) => (heading === "" ? inside.map(one) : box(heading, inside.map(one))));

/** Choices that stand beside each other, under their headings. */
const boxes = (choices: readonly Choice[], one: (choice: Choice) => Kid): Kid =>
  grouped(choices, one, (heading, inside) =>
    h(
      "fieldset",
      { key: `group ${heading}`, class: "cp-choices" },
      h("legend", { class: "cp-help" }, heading),
      inside,
    ),
  );

/** What a drawn list calls `value`. A control is made once, so it asks the
 *  list, which always holds the choices of now. */
const nameIn = (list: Element | null, value: Value): string =>
  list?.querySelector(`[role="option"][data-value="${CSS.escape(textIn(value))}"]`)?.firstChild
    ?.textContent ?? textIn(value);

/** The one choice in a list that `text` names. Two of one name are told apart
 *  in the list. */
const byText = (list: Element, text: string): string | undefined => {
  const [one, second] = [
    ...list.querySelectorAll<HTMLElement>('[role="option"]:not([aria-disabled="true"])'),
  ].filter(
    (option) => option.firstChild?.textContent?.trim().toLowerCase() === text.trim().toLowerCase(),
  );
  return second === undefined ? one?.dataset["value"] : undefined;
};

/** Says under a search what is chosen and no choice any more. */
const lostLine = ({ id, lost, words }: FieldEnv): Kid =>
  lost.length > 0 &&
  h(
    "span",
    { key: "lost", class: "cp-help", id: `${id}-lost` },
    `${lost.map(({ text }) => text).join(", ")}: ${words.noChoice}`,
  );
const describedLost = ({ id, lost, props }: FieldEnv): string | undefined =>
  described(props, lost.length > 0 ? `${id}-lost` : undefined);

const noneThere = (choices: readonly Choice[], { lost, isRead, words }: FieldEnv): Kid =>
  isRead && choices.length + lost.length === 0 && h("span", { class: "cp-help" }, words.noneThere);

const filesIn = (value: Value): readonly File[] => [value].flat().filter(isFile);
/** Takes the files that are dropped on `zone` or chosen in it. Those of a
 *  field for several come to the ones that are there. */
const chooser = (
  zone: Element,
  { own, words }: FieldEnv,
  options: { readonly maxSize?: number; readonly signal: AbortSignal },
  takes: (files: readonly File[], refused?: string) => void,
): void => {
  const input = zone.querySelector("input");
  if (input === null) {
    return;
  }
  /** What the form holds, and what the browser's own field does. */
  let held: readonly File[] = [];
  let inside: readonly File[] = [];
  let refused: string | undefined;
  enhanceFiles(input, {
    ...options,
    words: words.files,
    onRefuse: (why) => {
      refused = why;
    },
    onChange: (files) => {
      inside = files;
      // The same one chosen again is another object, and two folders can hold
      // the same name.
      const isNew = ({ name, size, lastModified }: File): boolean =>
        !held.some(
          (one) => one.name === name && one.size === size && one.lastModified === lastModified,
        );
      takes(
        input.multiple ? [...held, ...files.filter(isNew)] : files.length > 0 ? files : held,
        refused,
      );
    },
  });
  const end = own({
    update: (value) => {
      held = filesIn(value);
      if (held.length !== inside.length || held.some((file, i) => file !== inside[i])) {
        inside = held;
        const now = new DataTransfer();
        for (const file of held) {
          now.items.add(file);
        }
        input.files = now.files;
      }
    },
    pending: () => false,
    settle: () => undefined,
    drop: () => undefined,
  });
  options.signal.addEventListener("abort", end, { once: true });
};

/** By its id, in whatever tree `el` stands. */
const beside = (el: Element, id: string): HTMLElement | null =>
  (el.getRootNode() as Document | ShadowRoot).getElementById(id);

/** What stands under a search: a list drawn once for the same choices, since
 *  there may be thousands and every key draws the form. */
const lists = new WeakMap<
  readonly Choice[],
  Map<string, { readonly closed: FieldEnv["closed"]; readonly list: Kid }>
>();
const options: typeof listOf = (id, label, choices, closed, look) => {
  const drawn = lists.get(choices) ?? new Map<string, never>();
  lists.set(choices, drawn);
  const old = drawn.get(id);
  if (old?.closed === closed) {
    return old.list;
  }
  const list = listOf(id, label, choices, closed, look);
  drawn.set(id, { closed, list });
  return list;
};
const listOf = (
  id: string,
  label: string,
  choices: readonly Choice[],
  closed: FieldEnv["closed"],
  look?: string,
): Kid =>
  h(
    "ul",
    { still: true, class: look, id: `${id}-list`, role: "listbox", "aria-label": label },
    grouped(
      choices,
      ({ value, text, help }) => {
        const why = closed.find((one) => one.value === value)?.text ?? help;
        return h(
          "li",
          {
            key: value,
            class: "cp-list-row",
            role: "option",
            "data-value": value,
            "aria-disabled": closed.some((one) => one.value === value) ? "true" : undefined,
          },
          text,
          why !== undefined && h("small", null, why),
        );
      },
      (heading, inside) =>
        h(
          "li",
          { key: `group ${heading}`, role: "group", "aria-label": heading },
          h("p", { class: "cp-list-heading", "aria-hidden": "true" }, heading),
          inside,
        ),
    ),
  );

/** One of many: a line that shows the choice, and searches while one types. */
const search = (field: FieldOf<"choice" | "shape">, env: FieldEnv): Kid => {
  const { id, props, put, words, own, typing } = env;
  return h(
    "div",
    { key: "search", class: "cp-field" },
    h("input", {
      ...props,
      "aria-describedby": describedLost(env),
      id,
      class: "cp-input",
      type: "text",
      autocomplete: "off",
      spellcheck: "false",
      placeholder: words.search,
      on: { input: typing },
      use: (el, signal) => {
        const input = el as HTMLInputElement;
        const [list, popup, empty] = ["list", "popup", "none"].map((part) =>
          beside(input, `${id}-${part}`),
        );
        let is: Value;
        // What the line made of the name: a browser drops a line break.
        let written = "";
        const write = (value: Value): void => {
          is = value;
          input.value = isEmpty(is) ? "" : nameIn(list ?? null, is);
          written = input.value;
        };
        const isTyped = (): boolean => input.value !== written;
        const choose = (value: Value): void => {
          write(value);
          put(value);
        };
        if (list && popup && empty) {
          enhanceCombobox(input, list, {
            popup,
            empty,
            // Until somebody types, the name of the choice is no search.
            filter: (option) => (isTyped() ? option.textContent : input.value),
            autoActivate: true,
            openOnFocus: true,
            clearOnEscape: false,
            onAccept: (option) => {
              choose(option.dataset["value"]);
            },
            signal,
          });
        }
        input.addEventListener(
          "keydown",
          (event) => {
            // The first Escape closed the list. This one takes back what is
            // typed, and the next is for the dialog around it.
            if (
              event.key === "Escape" &&
              !event.defaultPrevented &&
              !isImeKey(event) &&
              isTyped()
            ) {
              event.preventDefault();
              write(is);
              typing();
            }
          },
          { signal },
        );
        const end = own({
          update: (value) => {
            if (!same(value, is) || !isTyped()) {
              write(value);
            }
          },
          pending: isTyped,
          settle: () => {
            const text = input.value.trim();
            if (!isTyped()) {
              return;
            }
            const value = text === "" || !list ? undefined : byText(list, text);
            if (value !== undefined || (text === "" && field.needed !== true)) {
              choose(value);
            } else if (text === "") {
              write(is);
            }
          },
          drop: () => {
            write(is);
          },
          wrong: () => (isTyped() ? words.notListed : undefined),
        });
        signal.addEventListener("abort", end, { once: true });
      },
    }),
    h(
      "div",
      { class: "cp-popover cp-listbox", id: `${id}-popup` },
      options(id, field.label, listed(field), env.closed),
      h("p", { class: "cp-empty", id: `${id}-none`, hidden: true }, words.noMatch),
    ),
    lostLine(env),
  );
};

const choiceRow = (
  type: "radio" | "checkbox",
  { value, text, help }: Choice,
  checked: boolean,
  env: FieldEnv,
  put: (on: boolean) => void,
): Kid => {
  const why = env.closed.find((one) => one.value === value)?.text;
  const note = why ?? help;
  // Both are the set's, and a radio may carry neither.
  const { "aria-invalid": _wrong, "aria-required": _needed, ...props } = env.props;
  return h(
    "label",
    { key: value, class: "cp-list-row" },
    h("input", {
      ...props,
      class: type === "radio" ? "cp-radio" : "cp-checkbox",
      type,
      name: type === "radio" ? env.id : undefined,
      value,
      checked,
      disabled: props["disabled"] === true || (why !== undefined && !checked),
      on: {
        change: (event) => {
          put(inputOf(event).checked);
        },
      },
    }),
    h(
      "span",
      { class: "cp-cell-stack" },
      h("span", null, text),
      note !== undefined && h("small", null, note),
    ),
  );
};

const nameOf = (choices: readonly Choice[], value: Value): string =>
  choices.find((choice) => choice.value === value)?.text ?? textIn(value);

/** Several texts as chips, typed or taken from `list`. */
const chips = (
  env: FieldEnv,
  {
    most,
    list,
    key,
    placeholder,
  }: {
    readonly most?: number | undefined;
    readonly list?: Kid;
    readonly key?: string;
    readonly placeholder: string;
  },
): Kid => [
  h(
    "div",
    {
      ...(key !== undefined && { key }),
      class: "cp-tokens",
      use: (box, signal) => {
        const { id, put, own, words } = env;
        let taking = false;
        const suggestions = beside(box, `${id}-list`);
        const tokens = enhanceTokens(box as HTMLElement, {
          signal,
          ...(most !== undefined && { max: most }),
          ...(list !== undefined &&
            suggestions !== null && {
              suggestions,
              allowNew: false,
              textOf: (value) => nameIn(suggestions, value),
            }),
          onChange: (values) => {
            if (!taking) {
              put(values);
            }
          },
        });
        const input = box.querySelector("input");
        const end = own({
          update: (value) => {
            const chosen = (value ?? []) as readonly string[];
            if (!same(chosen, tokens.values, true)) {
              taking = true;
              pieceOf(box)?.set({ "": chosen });
              taking = false;
            }
          },
          pending: () => (input?.value.trim() ?? "") !== "",
          settle: () => {
            const text = input?.value.trim() ?? "";
            if (input === null || text === "") {
              return;
            }
            // One that nobody has ended with Enter counts too, where it is
            // the name of one that is listed.
            const value = suggestions === null ? text : byText(suggestions, text);
            if (value !== undefined && (tokens.values.includes(value) || tokens.add(value))) {
              input.value = "";
            }
          },
          ...(suggestions !== null && {
            wrong: () => ((input?.value.trim() ?? "") === "" ? undefined : words.notListed),
          }),
          drop: () => {
            if (input !== null) {
              input.value = "";
            }
          },
        });
        signal.addEventListener("abort", end, { once: true });
      },
    },
    h("input", {
      ...env.props,
      "aria-describedby": describedLost(env),
      id: env.id,
      type: "text",
      placeholder,
      autocomplete: "off",
      on: { input: env.typing },
    }),
  ),
  list,
  list !== undefined && lostLine(env),
];

const choice: Row<"choice"> = {
  set: true,
  draw: (field, env) => {
    const { id, value, put, props, closed, words } = env;
    const choices = listed(field);
    if (choices.length > MANY) {
      return search(field, env);
    }
    if (choices.length <= FEW) {
      return [
        noneThere(choices, env),
        boxes([...choices, ...env.lost], (choice) =>
          choiceRow("radio", choice, choice.value === textIn(value), env, () => {
            put(choice.value);
          }),
        ),
      ];
    }
    const known = choices.some((choice) => choice.value === value);
    return h(
      "span",
      { class: "cp-select" },
      h(
        "select",
        {
          ...props,
          id,
          class: "cp-input",
          "aria-labelledby": `${id}-label`,
          value: textIn(value),
          on: {
            change: (event) => {
              put((event.currentTarget as HTMLSelectElement).value);
            },
          },
        },
        // What stands there and is no choice stays in view.
        !known &&
          h(
            "option",
            { value: textIn(value) },
            isEmpty(value)
              ? words.nothing
              : [textIn(value), ...env.lost.map(({ help = "" }) => help)].join(": "),
          ),
        grouped(
          choices,
          (choice) => {
            const why = closed.find((one) => one.value === choice.value)?.text;
            return h(
              "option",
              {
                key: choice.value,
                value: choice.value,
                disabled: why !== undefined && choice.value !== value,
              },
              why === undefined ? choice.text : `${choice.text}: ${why}`,
            );
          },
          (label, inside) => h("optgroup", { key: `group ${label}`, label }, inside),
        ),
      ),
    );
  },
  say: (field, value) => nameOf(listed(field), value),
};

const KINDS: { readonly [K in Kind]: Row<K> } = {
  text: {
    draw: (field, { id, value, put, props }) => {
      const all = {
        ...props,
        id,
        class: "cp-input",
        value: textIn(value),
        placeholder: field.example,
        "data-format": field.format === "code" ? "code" : undefined,
        spellcheck: field.format === undefined ? undefined : "false",
        on: {
          input: (event: Event) => {
            put(inputOf(event).value);
          },
          ...(field.format === "url"
            ? {
                change: (event: Event) => {
                  put(whole(inputOf(event).value));
                },
              }
            : {}),
        },
      };
      return field.lines === undefined
        ? h("input", {
            ...all,
            type: field.format === "email" || field.format === "url" ? field.format : "text",
          })
        : h("textarea", { ...all, rows: field.lines });
    },
    wrong: ({ most }, value, words) =>
      most !== undefined && textIn(value).length > most ? words.tooLong(most) : undefined,
  },

  yes: {
    draw: (_, { id, value, put, props, atOnce }) =>
      h("input", {
        ...props,
        id,
        class: atOnce ? "cp-switch" : "cp-checkbox",
        type: "checkbox",
        role: atOnce ? "switch" : undefined,
        checked: value === true,
        on: {
          change: (event) => {
            put(inputOf(event).checked);
          },
        },
      }),
    say: (_, value, words) => (value === true ? words.yes : words.no),
  },

  choice,
  // Its fields stand under it by themselves.
  shape: choice as unknown as Row<"shape">,

  choices: {
    set: true,
    draw: (field, env) => {
      const choices = listed(field);
      const chosen = Array.isArray(env.value) ? env.value.map(textIn) : [];
      if (choices.length > MANY) {
        return chips(env, {
          list: options(env.id, field.label, choices, env.closed, "cp-popover cp-listbox"),
          key: "search",
          placeholder: env.words.search,
        });
      }
      return [
        noneThere(choices, env),
        boxes([...choices, ...env.lost], (choice) =>
          choiceRow("checkbox", choice, chosen.includes(choice.value), env, (on) => {
            const next = new Set(chosen);
            if (on) {
              next.add(choice.value);
            } else {
              next.delete(choice.value);
            }
            // In the order they stand in, after what is no choice any more.
            const all = choices.map(({ value }) => value);
            env.put([
              ...[...next].filter((one) => !all.includes(one)),
              ...all.filter((value) => next.has(value)),
            ]);
          }),
        ),
      ];
    },
    say: (field, value, words) =>
      isEmpty(value)
        ? words.nothing
        : (value as readonly Value[]).map((one) => nameOf(listed(field), one)).join(", "),
  },

  number: {
    draw: (field, { id, value, typed, put, isIn, passed, props, words }) => {
      const { step = 1, min, max, unit } = field;
      const read = (text: string): void => {
        const n = numberIn(text, separators());
        put(text.trim() === "" ? undefined : Number.isNaN(n) ? text : n, text);
      };
      const go = (by: number): void => {
        // From nothing it begins at the least there can be.
        const from = typeof value === "number" ? value + by : (min ?? 0);
        const places = Math.max(
          ...[step, from - by].map((n) => String(n).split(".")[1]?.length ?? 0),
        );
        put(Number(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, from)).toFixed(places)));
      };
      const button = (by: number, name: string, glyph: Kid): Kid =>
        h(
          "button",
          {
            key: name,
            class: "cp-button",
            type: "button",
            "data-variant": "quiet",
            "aria-label": name,
            "aria-controls": id,
            disabled: props["disabled"],
            on: {
              click: () => {
                go(by);
              },
            },
          },
          glyph,
        );
      return h(
        "div",
        { class: "cp-cluster", "data-gap": "tight" },
        h(
          "div",
          { class: "cp-stepper", role: "group", "aria-labelledby": `${id}-label` },
          button(-step, words.fewer, icon("minus")),
          h("input", {
            ...props,
            "aria-describedby": described(props, unit === undefined ? undefined : `${id}-unit`),
            id,
            type: "text",
            inputmode: Number.isInteger(step) && (min ?? 0) >= 0 ? "numeric" : "decimal",
            autocomplete: "off",
            // Nobody types around a separator: "100,0000" would read as 100.
            value:
              typed ??
              (typeof value !== "number"
                ? textIn(value)
                : isIn
                  ? plainly(value)
                  : counted(field, value)),
            on: {
              focus: (event) => {
                const input = inputOf(event);
                const { value: text, selectionStart, selectionEnd, selectionDirection } = input;
                passed();
                if (input.value !== text) {
                  input.setSelectionRange(
                    placeIn(input.value, text, selectionStart),
                    placeIn(input.value, text, selectionEnd),
                    selectionDirection ?? undefined,
                  );
                }
              },
              blur: passed,
              input: (event) => {
                read(inputOf(event).value);
              },
              keydown: (event) => {
                const by = { ArrowUp: step, ArrowDown: -step }[(event as KeyboardEvent).key];
                if (by !== undefined) {
                  event.preventDefault();
                  go((event as KeyboardEvent).shiftKey ? by * 10 : by);
                }
              },
            },
          }),
          button(step, words.more, icon("plus")),
        ),
        unit !== undefined && h("span", { id: `${id}-unit` }, unit),
      );
    },
    wrong: (field, value, words) =>
      typeof value !== "number"
        ? words.noNumber
        : limits(value, field, (n) => counted(field, n), words),
    say: (field, value) =>
      typeof value !== "number" || field.unit === undefined
        ? textIn(value)
        : `${counted(field, value)} ${field.unit}`,
  },

  amount: {
    draw: (field, { id, value, typed, put, props }) =>
      h(
        "div",
        { class: "cp-affix" },
        h("input", {
          ...props,
          "aria-describedby": described(props, field.unit === "" ? undefined : `${id}-unit`),
          id,
          class: "cp-input",
          type: "text",
          inputmode: "text",
          autocomplete: "off",
          value:
            typed ??
            (typeof value === "number" ? writeAmount(value, field.of, field.unit) : textIn(value)),
          on: {
            input: (event) => {
              const text = inputOf(event).value;
              put(
                text.trim() === "" ? undefined : (readAmount(text, field.of, field.unit) ?? text),
                text,
              );
            },
          },
        }),
        field.unit !== "" && h("span", { "data-part": "suffix", id: `${id}-unit` }, field.unit),
      ),
    wrong: (field, value, words) => {
      const say = (n: number): string => sayAmount(field, n);
      return typeof value !== "number"
        ? words.noAmount(say(field.min ?? field.max ?? readAmount("8", field.of, field.unit) ?? 8))
        : limits(value, field, say, words);
    },
    say: (field, value) => (typeof value === "number" ? sayAmount(field, value) : textIn(value)),
  },

  // The form draws the rows, since each holds fields of its own.
  rows: {
    set: true,
    draw: () => null,
    wrong: ({ most }, value, words) =>
      most !== undefined && Array.isArray(value) && value.length > most
        ? words.tooMany(most)
        : undefined,
    say: (_, value, words) => words.rows(Array.isArray(value) ? value.length : 0),
  },

  time: {
    // The browser tells nobody of a time that is half filled in, or of the
    // last part that is emptied, so it is read again when it is left.
    draw: (_, { id, put, props, own, typing }) =>
      h("input", {
        ...props,
        id,
        class: "cp-input",
        type: "time",
        on: { keyup: typing },
        use: (el, signal) => {
          const input = el as HTMLInputElement;
          let told: Value;
          const read = (): void => {
            const is = input.validity.badInput ? HALF : input.value;
            if (!same(is, told)) {
              told = is;
              put(is);
            }
          };
          const end = own({
            update: (value) => {
              told = value;
              if (value !== HALF && textIn(value) !== input.value) {
                input.value = textIn(value);
              }
            },
            pending: () => input.validity.badInput,
            settle: read,
            drop: () => {
              input.value = "";
            },
          });
          input.addEventListener("input", read, { signal });
          input.addEventListener("blur", read, { signal });
          signal.addEventListener("abort", end, { once: true });
        },
      }),
    wrong: (_, value, words) => (value === HALF ? words.noTime : undefined),
  },

  tokens: {
    draw: ({ most }, env) => chips(env, { most, placeholder: env.words.add }),
    say: (_, value, words) =>
      isEmpty(value) ? words.nothing : (value as readonly string[]).join(", "),
  },

  file: {
    draw: (field, env) => {
      const { id, props, put, typed, words } = env;
      const { accept = [], most, several = false } = field;
      const chosen = filesIn(env.value);
      const takes = (files: readonly File[], refused?: string): void => {
        put(several ? files : files[0], refused);
      };
      const size = (n: number): string => bytes(n, "binary");
      return [
        h(
          "label",
          {
            key: "drop",
            class: "cp-drop",
            use: (zone, signal) => {
              chooser(zone, env, { ...(most !== undefined && { maxSize: most }), signal }, takes);
            },
          },
          icon("cloud-upload"),
          h("strong", null, words.dropFile(several)),
          h(
            "span",
            { id: `${id}-takes` },
            words.chooseFile(accept, most === undefined ? undefined : size(most)),
          ),
          h("input", {
            ...props,
            id,
            // What stands round it is no part of its name.
            "aria-labelledby": `${id}-label`,
            type: "file",
            accept: accept.length === 0 ? undefined : accept.join(","),
            multiple: several,
            "aria-describedby": described(
              props,
              typed === undefined ? `${id}-takes` : `${id}-refused ${id}-takes`,
            ),
          }),
        ),
        // It is none of the field's, so what was taken can be saved.
        typed !== undefined &&
          h("span", { key: "refused", class: "cp-field-error", id: `${id}-refused` }, typed),
        chosen.length > 0 &&
          h(
            "ul",
            {
              key: "chosen",
              class: "cp-list",
              role: "list",
              "data-density": "compact",
              "aria-label": words.chosenFiles,
            },
            chosen.map((file) =>
              h(
                "li",
                null,
                h(
                  "div",
                  { class: "cp-list-row" },
                  icon("file-text"),
                  h("span", { class: "cp-cell-stack" }, file.name),
                  h("span", { "data-part": "end" }, size(file.size)),
                  h(
                    "button",
                    {
                      class: "cp-button",
                      type: "button",
                      "data-variant": "quiet",
                      "data-size": "sm",
                      "aria-label": words.drop(file.name),
                      disabled: props["disabled"],
                      on: {
                        click: () => {
                          takes(chosen.filter((other) => other !== file));
                          announce(words.dropped(file.name));
                        },
                      },
                    },
                    icon("trash-2"),
                  ),
                ),
              ),
            ),
          ),
      ];
    },
    say: (_, value) =>
      filesIn(value)
        .map(({ name }) => name)
        .join(", "),
  },

  secret: {
    set: true,
    draw: (field, env) => {
      const { id, put, props, words } = env;
      const secret = (env.value as Secret | undefined) ?? { state: "not_set" };
      const { state, text, clear } = secret;
      // What has to be typed anyway needs no press first.
      const isOpen = state === "not_set" && field.needed === true;
      const disabled = props["disabled"];
      const button = (key: string, label: string, next: Secret): Kid =>
        h(
          "button",
          {
            key,
            class: "cp-button",
            type: "button",
            "data-size": "sm",
            "aria-describedby": described(props, `${id}-label`),
            disabled,
            on: {
              click: () => {
                put(next);
              },
            },
          },
          label,
        );
      if (text === undefined && !isOpen) {
        const [glyph, said]: readonly [string, string] =
          clear === true
            ? ["trash-2", words.cleared]
            : state === "usable"
              ? ["lock", words.set]
              : state === "again"
                ? ["triangle-alert", words.typeAgain]
                : ["circle-dashed", words.notSet];
        return h(
          "div",
          { key: "saved", class: "cp-cluster", "data-part": "saved" },
          icon(glyph),
          h("span", null, said),
          clear === true
            ? button("keep", words.keep, { state })
            : button("replace", state === "not_set" ? words.enter : words.replace, {
                state,
                text: "",
              }),
          clear !== true &&
            state !== "not_set" &&
            field.needed !== true &&
            button("clear", words.clear, { state, clear: true }),
        );
      }
      const control = {
        ...props,
        id,
        class: "cp-input",
        "aria-labelledby": `${id}-label`,
        value: text ?? "",
        spellcheck: "false",
        on: {
          input: (event: Event) => {
            const { value } = inputOf(event);
            put({ state, ...(!(isOpen && value === "") && { text: value }) });
          },
        },
        ...(!isOpen && {
          use: (el: Element) => {
            (el as HTMLElement).focus();
          },
        }),
      };
      return h(
        "div",
        { key: "edit", class: "cp-field", "data-part": "edit" },
        field.long === true
          ? h("textarea", { ...control, rows: 6, autocomplete: "off", "data-format": "code" })
          : h(
              "div",
              { class: "cp-input-wrap" },
              h("input", { ...control, type: "password", autocomplete: "new-password" }),
              h(
                "button",
                {
                  class: "cp-button",
                  type: "button",
                  "data-variant": "quiet",
                  "aria-label": words.show(field.label),
                  use: (el, signal) => {
                    const input = el.parentElement?.querySelector("input");
                    if (input !== null && input !== undefined) {
                      enhanceReveal(el as HTMLButtonElement, input, { signal });
                    }
                  },
                },
                icon("eye"),
                icon("eye-off", "on"),
              ),
            ),
        !isOpen && h("div", null, button("keep", words.keep, { state })),
      );
    },
    wrong: (_, value, words) =>
      (value as Secret | undefined)?.text === "" ? words.missing : undefined,
    say: (_, value, words) => {
      const { state } = (value as Secret | undefined) ?? { state: "not_set" };
      return state === "usable" ? words.set : state === "again" ? words.typeAgain : words.notSet;
    },
  },
};

/** Stands for a time that is half filled in: the browser does not say what is
 *  there. */
const HALF = "half";

const sayAmount = ({ of, unit }: FieldOf<"amount">, n: number): string => {
  const text = writeAmount(n, of, unit);
  return numberIn(text) >= 0 && unit !== "" ? `${text} ${unit}` : text;
};

const rowOf = (field: Field): Row<Kind> => KINDS[field.kind] as unknown as Row<Kind>;

export const drawControl = (field: Field, env: FieldEnv): Kid => rowOf(field).draw(field, env);
export const isSet = (field: Field): boolean =>
  rowOf(field).set === true &&
  !((field.kind === "choice" || field.kind === "shape") && listed(field).length > FEW) &&
  !(field.kind === "choices" && listed(field).length > MANY);

/** Whether nothing stands in a field. */
const isBlank = (field: Field, value: Value): boolean => {
  if (field.kind === "secret") {
    const { state, text, clear } = (value as Secret | undefined) ?? { state: "not_set" };
    return text === undefined && (clear === true || state === "not_set");
  }
  return field.kind === "yes" ? value !== true : isEmpty(value);
};

/** Whether a value could be made of what was typed. */
export const isRead = (field: Field, value: Value): boolean =>
  field.kind === "number" || field.kind === "amount" ? typeof value !== "string" : value !== HALF;

/** What is wrong with what stands in `field`, as far as it can be told
 *  without the server. */
export function wrongWith(field: Field, value: Value, words: AllWords): string | undefined {
  return isBlank(field, value)
    ? field.needed === true
      ? words.missing
      : undefined
    : rowOf(field).wrong?.(field, value, words);
}

/** `value` in words. */
export const sayValue = (field: Field, value: Value, words: AllWords): string =>
  rowOf(field).say?.(field, value, words) ?? textIn(value);
