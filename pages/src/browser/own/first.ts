/**
 * first.ts — the first start of an app: the first account or a backup, then the
 * sections of its settings that it asks for, one after another.
 * @module
 */

import { el } from "@cplieger/reactive/dom";
import { firstStart, type FirstStartOptions } from "@cplieger/ui/setup";

import type { FirstPlan } from "../../plan.ts";
import { mayWith, type Door, type SetupAt } from "../door.ts";
import { missingOf } from "../missing.ts";
import type { PlainSend } from "../plain.ts";
import { namesIn, sectionsOf, type SectionsSite } from "./sections.ts";

interface FirstSite {
  /** The app's name. */
  readonly name: string;
  readonly plan: FirstPlan;
  readonly site: SectionsSite;
  /** Whoever is signed in, and what the app lacks. */
  readonly door?: Door | undefined;
  readonly missing?: readonly (readonly string[])[];
  /** Before anybody is: what makes the account. */
  readonly account?: SetupAt;
  /** Another `fetch`, for tests. */
  readonly fetchFn?: typeof fetch | undefined;
  /** The way into the app. */
  readonly done: () => void;
  readonly signal: AbortSignal;
}
type Read = FirstStartOptions["read"];

/** Fills `panel` with the first start. */
export function firstIn(
  panel: HTMLElement,
  { name, plan, site, door, missing = [], account, fetchFn = fetch, done, signal }: FirstSite,
): void {
  const { words, plan: app } = site;
  const { why, end, command, backups } = plan;
  // Whoever makes the first account owns the app, so no right is missing.
  const steps = plan.steps.filter((step) =>
    ["get", "save"].every((part) =>
      mayWith(door, app.calls[`settings.${step}.${part}`]?.access?.right),
    ),
  );
  const alone = backups?.alone === true && app.data?.backups && site.plain(app.data.backups.path);
  const may = missing.every((group) => group.some((one) => steps.includes(one)));
  firstStart(panel, {
    app: name,
    sections: sectionsOf(site, door, undefined),
    steps,
    why: Object.fromEntries(Object.entries(why).map(([step, key]) => [step, words[key] ?? ""])),
    may,
    read: async (until) => {
      await account?.learn();
      const answer = (await site.send("settings.sections", {}, { signal: until })) as Awaited<
        ReturnType<Read>
      >;
      return answer.ok
        ? { ...answer, data: { ...answer.data, missing: missingOf(answer.data, plan.steps) } }
        : answer;
    },
    ...(account && {
      account: {
        ...{ client: account.client, trusted: account.trusted, run: account.run },
        ...(command !== undefined && { token: { command } }),
        onSetupComplete: account.done,
      },
    }),
    ...(backups && {
      backups: {
        send: (code) => withCode(backups.path, code, app.wire, fetchFn),
        ...(alone && {
          signedIn: async (call) => {
            await sureOf(account, signal);
            return alone(call);
          },
        }),
        words: namesIn(site),
        ...(backups.mount !== undefined && { mount: backups.mount }),
      },
    }),
    end: { text: words[end] ?? "", run: done },
    signal,
  });
  if (!may) {
    panel.append(...waysOut(door));
  }
}

const WORDS = { again: "Try again", signOut: "Sign out" };

/** For somebody who can do nothing here: the owner may have done it by now, or
 *  they have another account. */
function waysOut(door: Door | undefined): readonly HTMLElement[] {
  const why = el("p", { role: "alert" });
  const way = (label: string, onclick: () => void): HTMLElement =>
    el("button", { type: "button", className: "cp-button", onclick }, label);
  const ways = el(
    "div",
    { className: "cp-cluster" },
    way(WORDS.again, () => {
      location.reload();
    }),
    ...(door === undefined
      ? []
      : [
          way(WORDS.signOut, () => {
            door
              .signOut()
              .then((still) => {
                why.textContent = still ?? "";
                if (still === undefined) {
                  door.gone({ reason: "signed-out" });
                }
              })
              .catch(reportError);
          }),
        ]),
  );
  return [ways, why];
}

/** How long until it is asked once more who has made the account, in ms. */
const AGAIN_MS = 2000;

/** Ends once it is known who has made the account. Nothing was sent until then,
 *  so nothing is lost by waiting for it. */
async function sureOf(account: SetupAt | undefined, signal: AbortSignal): Promise<void> {
  for (;;) {
    // The sign-in stands there by then, and is not to be asked for once more.
    signal.throwIfAborted();
    try {
      await account?.learn();
      return;
    } catch {
      // It is asked again.
    }
    await new Promise((over) => setTimeout(over, AGAIN_MS));
  }
}

/** Sends below `path` with the code of the setup, and with nothing that says who
 *  is signed in. */
const withCode =
  (path: string, code: string, wire: string, fetchFn: typeof fetch): PlainSend =>
  async ({ method, path: below, body, signal }) => {
    const answer = await fetchFn(path + below, {
      method,
      signal,
      mode: "same-origin",
      credentials: "omit",
      redirect: "error",
      headers: {
        "Wire-Version": wire,
        "X-Auth-Setup-Token": code,
        ...(body !== undefined && { "Content-Type": "application/json" }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    return { status: answer.status, body: (await answer.json().catch(() => undefined)) as unknown };
  };
