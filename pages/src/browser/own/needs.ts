/**
 * needs.ts — what waits for a person, over the calls of storewire's `needsapi`:
 * its number, and the page that shows it.
 * @module
 */

import { mountNeeds, whatWaits, type Needs, type Send } from "@cplieger/ui/needs";

import type { Plan } from "../../plan.ts";
import { sentenceOf, wordOf } from "../facts.ts";
import type { OwnMaker } from "../own.ts";
import type { App } from "../shown.ts";
import { at } from "../values.ts";

export interface Waits {
  readonly count: Needs["count"];
  readonly screen: OwnMaker;
  /** Reads the number once more, and the list where it is open. */
  readonly now: () => Promise<unknown>;
}

interface WaitsOptions {
  readonly plan: Plan;
  readonly app: App;
  readonly send: Send;
  /** Told what to call when something has changed, where the server says so. */
  readonly on?: ((moved: () => void, signal: AbortSignal) => void) | undefined;
  /** Whether the person may mute, by the time the page is opened. */
  readonly mayMute: () => boolean;
  readonly signal: AbortSignal;
}

export function waitsOf({ plan, app, send, on, mayMute, signal }: WaitsOptions): Waits {
  const needs = whatWaits({ send, ...(on !== undefined && { on }), signal });
  /** The word of each code. A condition can wait as well, and has its own. */
  const keys = new Map(
    Object.keys(app.words).flatMap((key) => {
      const [part, code, ...reason] = key.split(".");
      return (part === "conditions" || part === "needs") && code !== undefined && !reason.length
        ? [[code, key] as const]
        : [];
    }),
  );
  const entries = Object.fromEntries(
    [...keys].map(([code, key]) => [
      code,
      (row: Readonly<Record<string, unknown>>) => {
        const { go } = plan.conditions[code] ?? {};
        const href = go && app.href(go, { row });
        const facts = at(row, "/facts");
        return {
          text: sentenceOf(wordOf(app.words, key, facts) ?? code, facts),
          ...(href !== undefined && { href }),
        };
      },
    ]),
  );
  return {
    count: (hear, its) => {
      needs.count(hear, its);
    },
    now: () => needs.refresh(),
    screen: (host, { signal: own }) => {
      mountNeeds(host, { needs, may: { mute: mayMute() }, entries, signal: own });
      // It reads by itself when something has changed.
      return { go: () => undefined, again: () => undefined };
    },
  };
}
