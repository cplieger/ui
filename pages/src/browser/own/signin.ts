/**
 * signin.ts — the settings of the sign-in under "Security": by which address the
 * app is opened, what people need, and how long they stay. They are access's own,
 * and each is a form over its calls `signin.<name>.get` and `.save`.
 * @module
 */

import { el } from "@cplieger/reactive/dom";
import type { Section } from "@cplieger/ui/form";
import type { FormSection, OwnSection, Part } from "@cplieger/ui/settings";

import type { Door } from "../door.ts";
import { at } from "../values.ts";
import { fieldIn, formIn, signInOf, type SectionsSite } from "./sections.ts";

const WORDS = {
  opened: (here: string) => `This page is open at ${here}, and that is not the app's address.`,
  take: "Make it the app's address",
};

interface SignInSite {
  readonly site: SectionsSite;
  readonly door: Door | undefined;
  /** The address of this page, as a browser writes it. */
  readonly here?: string;
}

type Open = Parameters<OwnSection["open"]>[1];
type Values = Parameters<Section["fill"]>[0];

export function signInIn(
  { site, door, here = location.origin }: SignInSite,
  box: HTMLElement,
  { signal, waits, within }: Open,
): Part {
  const waiting = new Map<string, number>();
  /** The field to go to once its form is there. */
  let due: string | undefined;
  box.className = "cp-stack";
  const forms = signInOf(site, door).map((form) => {
    const part = el("section", { className: "cp-stack" }, el("h3", {}, form.label));
    box.append(part);
    /** What stands above the form, where there is something to offer. */
    let above: HTMLElement | undefined;
    const section =
      form.name === "address" && form.closed === undefined
        ? telling(form, (value) => {
            above?.remove();
            above = offerOf(value, here, (values) => {
              drawn.fill(values);
            });
            if (above !== undefined) {
              part.children[0]?.after(above);
            }
          })
        : form;
    const drawn = formIn(
      section,
      part,
      {
        signal,
        within,
        waits: (changes) => {
          waiting.set(form.name, changes);
          waits([...waiting.values()].reduce((all, one) => all + one, 0));
        },
      },
      () => {
        go();
      },
    );
    return { section, drawn };
  });
  function go(): void {
    const name = due;
    if (
      name !== undefined &&
      forms.some(({ section, drawn }) => {
        const field = fieldIn(section, name);
        return field !== undefined && drawn.point(field);
      })
    ) {
      due = undefined;
    }
  }
  return {
    point: (item) => {
      due = item;
      go();
    },
    changed: () => {
      for (const { drawn } of forms) {
        drawn.reload().catch(reportError);
      }
    },
  };
}

/** Whether a browser makes passkeys for `origin`: a name with a dot, and no
 *  number. */
const isName = (origin: string): boolean => {
  const { protocol, hostname } = new URL(origin);
  return protocol === "https:" && /\.[^.]*[a-z][^.]*$/iu.test(hostname);
};

/** `form`, which tells `seen` what is stored each time it comes to know it. */
function telling(form: FormSection, seen: (value: unknown) => void): FormSection {
  const { get, save } = form.calls;
  const kept = <Got extends Awaited<ReturnType<typeof get | typeof save>>>(answer: Got): Got => {
    if (answer.ok) {
      seen(answer.data.value);
    }
    return answer;
  };
  return {
    ...form,
    calls: {
      ...form.calls,
      get: async (...asked) => kept(await get(...asked)),
      save: async (...asked) => kept(await save(...asked)),
    },
  };
}

/** Offers the address `here`, where the app has another one: it is saved only on
 *  the page that it names, so nobody has to type it. The old one stays a name of
 *  the app. */
function offerOf(
  value: unknown,
  here: string,
  take: (values: Values) => void,
): HTMLElement | undefined {
  const now = at(value, "/address");
  const names = at(value, "/aliases");
  if (now === here || !isName(here) || !Array.isArray(names)) {
    return undefined;
  }
  const aliases = [...new Set([...names, ...(now === "" ? [] : [now])])].filter(
    (one) => one !== here,
  );
  const run = (): void => {
    take({ address: here, aliases });
  };
  return el(
    "div",
    { className: "cp-notice", "data-tone": "accent" },
    el("span", { className: "cp-icon", "data-cp-icon": "info", "aria-hidden": "true" }),
    el("div", { "data-part": "body" }, el("p", {}, WORDS.opened(here))),
    el(
      "button",
      { type: "button", className: "cp-button", "data-size": "sm", onclick: run },
      WORDS.take,
    ),
  );
}
