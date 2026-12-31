/**
 * tools.ts — the right end of every page's header: the look, the settings and
 * the person.
 * @module
 */

import { el } from "@cplieger/reactive/dom";
import { enhanceMenu } from "@cplieger/ui/menu";
import { enhanceToggle } from "@cplieger/ui/toggle";
import { viewTransition } from "@cplieger/ui/view-transition";

import { FIRST_SECTION } from "./address.ts";
import type { Door } from "./door.ts";
import type { Look } from "./look.ts";
import { TITLES } from "./own.ts";

const WORDS = {
  dark: "Dark theme",
  person: (name: string) => `${name}, account`,
  menu: (name: string) => `Account, signed in as ${name}`,
  signedIn: (name: string) => `Signed in as ${name}`,
  signOut: "Sign out",
};
const MENU = "app-person";

interface ToolsOptions {
  /** The sign, which stands before the others. */
  readonly sign: readonly HTMLElement[];
  readonly look: Look;
  readonly door?: Door | undefined;
  readonly signOut: () => void;
  /** Told once the server has said again who the person is and what they may do. */
  readonly renewed: () => void;
  readonly signal: AbortSignal;
}

export function toolsOf({ sign, look, door, signOut, renewed, signal }: ToolsOptions): HTMLElement {
  return el(
    "div",
    { className: "cp-toolbar" },
    ...sign,
    themeOf(look, signal),
    el(
      "a",
      {
        className: "cp-button",
        "data-variant": "quiet",
        href: `/settings/${FIRST_SECTION}`,
        "aria-label": TITLES.settings,
        "data-cp-tip": TITLES.settings,
      },
      icon("settings"),
    ),
    ...(door === undefined ? [] : personOf(door, { signOut, renewed, signal })),
  );
}

const icon = (name: string, more: Readonly<Record<string, string>> = {}): HTMLElement =>
  el("span", { className: "cp-icon", "data-cp-icon": name, "aria-hidden": "true", ...more });

function themeOf({ theme, follow }: Look, signal: AbortSignal): HTMLElement {
  const button = el(
    "button",
    {
      type: "button",
      className: "cp-button cp-toggle",
      "data-variant": "quiet",
      "data-kind": "theme",
      "aria-label": WORDS.dark,
      "data-cp-tip": WORDS.dark,
    },
    icon("sun"),
    icon("moon", { "data-part": "on" }),
  ) as HTMLButtonElement;
  const toggle = enhanceToggle(button, {
    onChange: (isDark) => {
      viewTransition(
        () => {
          theme.set(isDark ? "dark" : "light");
        },
        { from: button },
      ).catch(reportError);
    },
    signal,
  });
  follow(() => {
    const isDark = theme.resolved() === "dark";
    // A press has set it already, and setting it once more would end its motion.
    if (toggle.on !== isDark) {
      toggle.set(isDark);
    }
  }, signal);
  return button;
}

/** The button with the person's letters, and its menu. */
function personOf(
  door: Door,
  { signOut, renewed, signal }: Pick<ToolsOptions, "signOut" | "renewed" | "signal">,
): HTMLElement[] {
  const letters = el("span", { className: "cp-avatar", "data-size": "sm" });
  const button = el(
    "button",
    {
      type: "button",
      className: "cp-button cp-account",
      "data-variant": "quiet",
      popovertarget: MENU,
      "aria-haspopup": "menu",
    },
    letters,
  );
  const who = el("div", { className: "cp-list-heading", "aria-hidden": "true" });
  const out = el(
    "button",
    { type: "button", className: "cp-list-row", role: "menuitem" },
    icon("log-out"),
    WORDS.signOut,
  );
  const menu = el(
    "div",
    { className: "cp-popover cp-menu", id: MENU, popover: "auto", role: "menu" },
    who,
    el(
      "a",
      { className: "cp-list-row", role: "menuitem", href: "/account" },
      icon("user"),
      TITLES.account,
    ),
    el("hr"),
    out,
  );
  const write = (): void => {
    const user = door.person()?.user;
    const name = user?.display_name ?? user?.username ?? "";
    letters.textContent = lettersOf(name);
    who.textContent = WORDS.signedIn(name);
    menu.setAttribute("aria-label", WORDS.menu(name));
    button.setAttribute("aria-label", WORDS.person(name));
  };
  write();
  enhanceMenu(menu, {
    onOpen: () => {
      write();
      // A person can have given themselves another name meanwhile.
      const ask = async (): Promise<void> => {
        await door.renew();
        write();
        renewed();
      };
      ask().catch(reportError);
    },
    onSelect: (item) => {
      if (item === out) {
        signOut();
      }
    },
    signal,
  });
  return [button, menu];
}

/** The first letters of the first two words of a name, or of an address. */
const lettersOf = (name: string): string =>
  name
    .split("@", 1)
    .join("")
    .split(/[\s._-]+/u)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toUpperCase();
