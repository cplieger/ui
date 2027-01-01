/**
 * signin.ts — the forms under "Security": by which address the app is opened and
 * through which proxies, what people need to sign in, and how long they stay. They
 * are access's `signin.<name>`, or `settings.reach` in an app without accounts.
 * @module
 */

import { el } from "@cplieger/reactive/dom";
import type { Section } from "@cplieger/ui/form";
import type { FormSection, OwnSection, Part } from "@cplieger/ui/settings";

import type { Door } from "../door.ts";
import { at } from "../values.ts";
import { allIn, fieldIn, formIn, signInOf, type SectionsSite } from "./sections.ts";

const WORDS = {
  opened: (here: string) => `This page is open at ${here}, and that is not the app's address.`,
  take: "Make it the app's address",
};
/** What to write where the server takes only one form, by the section. */
const PATTERNS: Readonly<Record<string, string>> = {
  address:
    "Write it like https://notes.example.org, with nothing behind it. A number is only possible among the other names.",
  reach:
    "For a proxy, write an address such as 172.20.0.5 or a network such as 172.20.0.0/16, but none that holds everybody. For monitoring, write the name by which it calls the app, such as notes.",
};

interface SignInSite {
  readonly site: SectionsSite;
  readonly door: Door | undefined;
  /** The address of this page, as a browser writes it. */
  readonly here?: string;
}

type Open = Parameters<OwnSection["open"]>[1];
type Values = Parameters<Extract<Parameters<Section["fill"]>[0], (now: never) => unknown>>[0];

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
    const pattern = PATTERNS[form.name];
    const section: FormSection = {
      ...form,
      ...(pattern !== undefined && { texts: { ...form.texts, pattern } }),
      ...(form.name === "address" &&
        form.closed === undefined && {
          onStored: (value) => {
            above?.remove();
            above = offerOf(value, here, (make) => {
              drawn.fill(make);
            });
            if (above !== undefined) {
              part.children[0]?.after(above);
            }
          },
        }),
    };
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
        const field =
          fieldIn(section, name) ?? (section.label === name ? allIn(section)[0]?.name : undefined);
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

/** Offers the address `here`, where the app has another one: it is saved only on
 *  the page that it names, so nobody has to type it. The old one stays a name of
 *  the app. */
function offerOf(
  stored: unknown,
  here: string,
  fill: (make: (now: Values) => Values) => void,
): HTMLElement | undefined {
  const was = at(stored, "/address");
  if (was === here || !isName(here)) {
    return undefined;
  }
  const run = (): void => {
    fill(({ aliases }) => {
      const names = new Set(aliases as readonly string[]);
      if (typeof was === "string" && was !== "") {
        names.add(was);
      }
      names.delete(here);
      return { address: here, aliases: [...names] };
    });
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
