/**
 * signin.ts — the forms under "Security": by which address the app is opened and
 * through which proxies, what people need to sign in, and how long they stay. They
 * are access's `signin.<name>`, or `settings.reach` in an app without accounts.
 * @module
 */

import { el } from "@cplieger/reactive/dom";
import type { Section } from "@cplieger/ui/form";
import type { FormSection, OwnSection, Part } from "@cplieger/ui/settings";

import { toCopy } from "../copied.ts";
import type { Door } from "../door.ts";
import { at } from "../values.ts";
import { allIn, fieldIn, formIn, signInOf, type SectionsSite } from "./sections.ts";

const WORDS = {
  opened: (here: string) => `This page is open at ${here}, and that is not the app's address.`,
  take: "Make it the app's address",
  back: "Return address, to enter at the login service",
  noAddress:
    "The login service needs the address of this app, to send people back. Enter it above first.",
};
const CERTIFICATE =
  "Paste it whole, from -----BEGIN CERTIFICATE----- to -----END CERTIFICATE-----.";
const TOO_MANY =
  "Ten tests an hour are possible, one at a time. Wait a while, or save it and try it for real.";

/** What each section says in its own words: by the code of a refusal what to write,
 *  and what a test that was answered well has shown. */
const SAYS: Readonly<
  Record<
    string,
    { readonly texts: Readonly<Record<string, string>>; readonly words?: { works: string } }
  >
> = {
  address: {
    texts: {
      pattern:
        "Write it like https://notes.example.org, with nothing behind it. A number is only possible among the other names.",
    },
  },
  reach: {
    texts: {
      pattern:
        "For a proxy, write an address such as 172.20.0.5 or a network such as 172.20.0.0/16, but none that holds everybody. For monitoring, write the name by which it calls the app, such as notes.",
    },
  },
  mail: {
    texts: {
      "host.pattern": "Write its name alone, such as smtp.example.org.",
      "from.pattern": "Write the address alone, such as notes@example.org.",
      "username.pattern": "This cannot be a user name. Write it as the mail server has it.",
      "certificate.pattern": `${CERTIFICATE} It needs an encryption.`,
      "to.pattern": "The test needs an address to go to, such as you@example.org.",
      "to.required": "The test needs an address to go to, such as you@example.org.",
      rate_limited: TOO_MANY,
    },
    words: { works: "The server took the mail. Look whether it has arrived." },
  },
  provider: {
    texts: {
      "issuer.pattern":
        "Write it with https:// in front, such as https://auth.example.org/application/o/notes/.",
      "client_id.pattern": "Copy it from the login service as it stands there.",
      "name.pattern": "Write a short name, such as Authentik.",
      "certificate.pattern": CERTIFICATE,
      rate_limited: TOO_MANY,
    },
    words: { works: "It knows this app. Sign in through it once to be sure." },
  },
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
  const wayBack = el("div", { className: "cp-stack" });
  /** What the way back from the login service is, by the address that is stored and
   *  not by that of this page: the login service compares the whole of it. */
  let back: unknown;
  const backTo = (address: unknown): void => {
    // The same one is read again and again, and somebody may be at its button.
    if (wayBack.hasChildNodes() && address === back) {
      return;
    }
    back = address;
    wayBack.replaceChildren(...returnTo(address, site.plan.accounts, signal));
  };
  /** The field to go to once its form is there. */
  let due: string | undefined;
  box.className = "cp-stack";
  const forms = signInOf(site, door).map((form) => {
    const part = el("section", { className: "cp-stack" }, el("h3", {}, form.label));
    if (form.name === "provider") {
      part.append(wayBack);
    }
    box.append(part);
    /** What stands above the form, where there is something to offer. */
    let above: HTMLElement | undefined;
    const { texts, words } = SAYS[form.name] ?? {};
    const section: FormSection = {
      ...form,
      texts: { ...form.texts, ...texts },
      ...(words !== undefined && { words }),
      ...(form.name === "address" && {
        onStored: (value) => {
          backTo(at(value, "/address"));
          if (form.closed !== undefined) {
            return;
          }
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
    if (due === undefined) {
      return;
    }
    // The search names the form as well: two of them can have a field of one name.
    const [of, ...rest] = due.split(".");
    const its = rest.length > 0 ? forms.filter(({ section }) => section.name === of) : [];
    const name = its.length > 0 ? rest.join(".") : due;
    if (
      (its.length > 0 ? its : forms).some(({ section, drawn }) => {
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

/** The address to enter at the login service, or why there is none yet. */
function returnTo(
  address: unknown,
  accounts: string | undefined,
  signal: AbortSignal,
): readonly HTMLElement[] {
  if (accounts === undefined) {
    return [];
  }
  return typeof address !== "string" || address === ""
    ? [el("p", { className: "cp-help" }, WORDS.noAddress)]
    : [toCopy({ label: WORDS.back, value: `${address}${accounts}/oidc/callback`, signal })];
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
