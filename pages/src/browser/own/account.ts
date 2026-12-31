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

const nothing = { go: () => undefined, again: () => undefined };

export const account: OwnMaker = (host, site) => {
  const { door, signal } = site;
  if (door === undefined) {
    return nothing;
  }
  const screen = mountSecurity(host, {
    ...sharedBy(site, door),
    redirect: "/account",
    log: {},
    signal,
  });
  return {
    go: () => undefined,
    again: () => {
      screen.refresh().catch(reportError);
    },
  };
};

/** Answers what reads it once more. */
type Section = (box: HTMLElement, site: OwnSite, signal: AbortSignal) => () => void;

export const people: Section = (box, site, signal) => {
  const { door } = site;
  if (door === undefined) {
    return () => undefined;
  }
  const screen = mountUsers(box, {
    ...sharedBy(site, door),
    redirect: "/settings/people",
    level: 3,
    signal,
  });
  return () => {
    screen.refresh().catch(reportError);
  };
};

export const security: Section = (box, site, signal) => {
  const { door } = site;
  if (door === undefined) {
    return () => undefined;
  }
  const policy = el("div");
  const log = el("div");
  box.append(el("div", { className: "cp-stack" }, policy, log));
  const { search, ...shared } = sharedBy(site, door);
  const screen = mountAccessSettings(policy, {
    ...shared,
    ...(search !== undefined && { search }),
    redirect: "/settings/security",
    level: 3,
    signal,
  });
  const viewer = door.person()?.user.id;
  const entries = mountSecurityLog(log, {
    client: shared.client,
    onSignedOut: shared.onSignedOut,
    level: 3,
    ...(viewer !== undefined && { viewer }),
    signal,
  });
  return () => {
    screen.refresh().catch(reportError);
    entries.refresh().catch(reportError);
  };
};
