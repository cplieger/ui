/**
 * kinds.ts — how each kind of field looks and what it finds wrong with what
 * stands in it: one row in one table for each. Whatever shows a field, a form,
 * a list or a question before an act, takes it from here.
 * @module
 */

import { h, type Kid } from "../../core/draw/draw.js";
import { pieceOf } from "../form/pieces.js";
import { enhanceReveal } from "../secret/secret.js";
import { enhanceTokens } from "../tokens/tokens.js";
import { numberIn, readAmount, writeAmount } from "./amount.js";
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
  /** To call when what `pending` answers may have changed. */
  readonly typing: () => void;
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

/** The ids of what describes a control: its own before its field's. */
const described = (props: FieldEnv["props"], own: string | undefined): string | undefined => {
  const field = props["aria-describedby"];
  return own !== undefined && typeof field === "string"
    ? `${own} ${field}`
    : (own ?? (field as string | undefined));
};

/** Up to this many choices stand beside each other. */
const FEW = 4;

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

const choice: Row<"choice"> = {
  set: true,
  draw: (field, env) => {
    const { id, value, put, props, closed, words } = env;
    if (field.choices.length <= FEW) {
      return field.choices.map((choice) =>
        choiceRow("radio", choice, choice.value === value, env, () => {
          put(choice.value);
        }),
      );
    }
    const known = field.choices.some((choice) => choice.value === value);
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
            { key: "", value: textIn(value) },
            isEmpty(value) ? words.nothing : textIn(value),
          ),
        field.choices.map((choice) => {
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
        }),
      ),
    );
  },
  say: ({ choices }, value) => nameOf(choices, value),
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
    draw: (_, { id, value, put, props }) =>
      h("input", {
        ...props,
        id,
        class: "cp-checkbox",
        type: "checkbox",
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
      const chosen = Array.isArray(env.value) ? (env.value as readonly Value[]) : [];
      return field.choices.map((choice) =>
        choiceRow("checkbox", choice, chosen.includes(choice.value), env, (on) => {
          // In the order they stand in, and what is no choice stays.
          env.put([
            ...chosen.filter((one) => !field.choices.some(({ value }) => value === one)),
            ...field.choices
              .map(({ value }) => value)
              .filter((value) => (value === choice.value ? on : chosen.includes(value))),
          ]);
        }),
      );
    },
    say: ({ choices }, value, words) =>
      isEmpty(value)
        ? words.nothing
        : (value as readonly Value[]).map((one) => nameOf(choices, one)).join(", "),
  },

  number: {
    draw: (field, { id, value, typed, put, props, words }) => {
      const { step = 1, min, max, unit } = field;
      const read = (text: string): void => {
        const n = numberIn(text);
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
      const button = (by: number, name: string, glyph: string): Kid =>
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
          icon(glyph),
        );
      return h(
        "div",
        { class: "cp-cluster", "data-gap": "tight" },
        h(
          "div",
          { class: "cp-stepper", role: "group", "aria-labelledby": `${id}-label` },
          button(-step, words.fewer, "minus"),
          h("input", {
            ...props,
            "aria-describedby": described(props, unit === undefined ? undefined : `${id}-unit`),
            id,
            type: "text",
            inputmode: Number.isInteger(step) && (min ?? 0) >= 0 ? "numeric" : "decimal",
            autocomplete: "off",
            value: typed ?? textIn(value),
            on: {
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
          button(step, words.more, "plus"),
        ),
        unit !== undefined && h("span", { id: `${id}-unit` }, unit),
      );
    },
    wrong: (field, value, words) =>
      typeof value !== "number" ? words.noNumber : limits(value, field, (n) => String(n), words),
    say: (_, value) => textIn(value),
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
    draw: (field, { id, put, props, words, own, typing }) =>
      h(
        "div",
        {
          class: "cp-tokens",
          use: (box, signal) => {
            let taking = false;
            const tokens = enhanceTokens(box as HTMLElement, {
              signal,
              ...(field.most !== undefined && { max: field.most }),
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
                // One that nobody has ended with Enter counts too.
                const text = input?.value.trim() ?? "";
                if (input !== null && text !== "" && tokens.add(text)) {
                  input.value = "";
                }
              },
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
          ...props,
          id,
          type: "text",
          placeholder: words.add,
          autocomplete: "off",
          on: { input: typing },
        }),
      ),
    say: (_, value, words) =>
      isEmpty(value) ? words.nothing : (value as readonly string[]).join(", "),
  },

  secret: {
    set: true,
    draw: (field, env) => {
      const { id, put, props, words } = env;
      const secret = (env.value as Secret | undefined) ?? { state: "not_set" };
      const { state, text, clear } = secret;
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
      if (text === undefined) {
        const [glyph, said]: readonly [string, string] =
          clear === true
            ? ["trash-2", words.cleared]
            : state === "set"
              ? ["lock", words.set]
              : state === "unreadable"
                ? ["triangle-alert", words.unreadable]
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
        value: text,
        spellcheck: "false",
        on: {
          input: (event: Event) => {
            put({ state, text: inputOf(event).value });
          },
        },
        use: (el: Element) => {
          (el as HTMLElement).focus();
        },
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
        h("div", null, button("keep", words.keep, { state })),
      );
    },
    wrong: (_, value, words) =>
      (value as Secret | undefined)?.text === "" ? words.missing : undefined,
    say: (_, value, words) => {
      const { state } = (value as Secret | undefined) ?? { state: "not_set" };
      return state === "set" ? words.set : state === "unreadable" ? words.unreadable : words.notSet;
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
  !((field.kind === "choice" || field.kind === "shape") && field.choices.length > FEW);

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
