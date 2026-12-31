/**
 * account.ts — one's own account, and in the settings who else may come in and
 * how: the screens of access.
 * @module
 */

import {
  mountAccessSettings,
  mountSecurity,
  mountSecurityLog,
  mountUsers,
} from "@cplieger/ui/account";
import { el } from "@cplieger/reactive/dom";

import type { Door } from "../door.ts";
import type { OwnMaker, OwnSite } from "../own.ts";

/** What every one of them is given. */
const sharedBy = ({ name: app, arrived }: OwnSite, { client, run, gone }: Door) => {
  const search = arrived();
  return { client, run, app, onSignedOut: gone, ...(search !== undefined && { search }) };
};

/** Where a password manager sends a person, by what stands behind `/account/`. */
const OPENS: Readonly<Record<string, "password" | "passkeys">> = {
  password: "password",
  passkeys: "passkeys",
  "passkeys/new": "passkeys",
};

export const account: OwnMaker = (host, site) => {
  const { door, signal } = site;
  if (door === undefined) {
    return { go: () => undefined, again: () => undefined };
  }
  const screen = mountSecurity(host, {
    ...sharedBy(site, door),
    redirect: "/account",
    log: {},
    signal,
  });
  let last: string | undefined;
  return {
    go: ({ part = "" }) => {
      const what = Object.hasOwn(OPENS, part) ? OPENS[part] : undefined;
      if (part !== last && what !== undefined) {
        screen.open(what).catch(reportError);
      }
      last = part;
      return undefined;
    },
    again: () => {
      screen.refresh().catch(reportError);
    },
  };
};

export interface Section {
  /** Reads it once more. */
  readonly again: () => void;
  /** Shows what the search terms of its address name. */
  readonly show: (search: string) => void;
}
type SectionMaker = (box: HTMLElement, site: OwnSite, door: Door, signal: AbortSignal) => Section;

export const people: SectionMaker = (box, site, door, signal) => {
  const screen = mountUsers(box, {
    ...sharedBy(site, door),
    redirect: "/settings/people",
    onQuery: (terms, isInPlace) => {
      site.query("people", terms, isInPlace);
    },
    level: 3,
    signal,
  });
  return {
    again: () => {
      screen.refresh().catch(reportError);
    },
    show: (search) => {
      screen.show(search);
    },
  };
};

export const security: SectionMaker = (box, site, door, signal) => {
  const policy = el("div");
  const log = el("div");
  box.append(el("div", { className: "cp-stack" }, policy, log));
  const shared = sharedBy(site, door);
  const screen = mountAccessSettings(policy, {
    ...shared,
    redirect: "/settings/security",
    level: 3,
    signal,
  });
  const viewer = door.person()?.user.id;
  const entries = mountSecurityLog(log, {
    client: shared.client,
    onSignedOut: shared.onSignedOut,
    onQuery: (terms, isInPlace) => {
      site.query("security", terms, isInPlace);
    },
    level: 3,
    ...(viewer !== undefined && { viewer }),
    signal,
  });
  return {
    again: () => {
      screen.refresh().catch(reportError);
      entries.refresh().catch(reportError);
    },
    show: (search) => {
      entries.show(search);
    },
  };
};
