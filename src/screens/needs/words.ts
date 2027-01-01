/**
 * words.ts — the words of what waits for a person.
 * @module
 * @internal
 */

import type { Thing } from "../../core/shown/shown.js";

export interface NeedsWords {
  readonly name: string;
  readonly waiting: string;
  readonly muted: string;
  readonly fresh: string;
  /** What an entry is, by the server's three kinds. */
  readonly kinds: Readonly<Record<"problem" | "decision" | "warning", string>>;
  /** When it began, where it can have begun before `when`. */
  readonly orEarlier: (when: Thing) => Thing;
  readonly nothing: string;
  readonly nothingMuted: string;
  readonly untilNews: string;
  readonly forDay: string;
  readonly forWeek: string;
  readonly unmute: string;
  /** Who has muted it, and until when; without a time until something new happens. */
  readonly mutedBy: (who: string, until: string | undefined) => string;
  /** `count` of those chosen have ended, or something new has happened there. */
  readonly refused: (count: number) => string;
  readonly undone: (why: string) => string;
  /** Nobody knows whether it was done, or whether all of it was. */
  readonly unsure: string;
  readonly unread: string;
}

export const WORDS: NeedsWords = {
  name: "What waits for you",
  waiting: "Waiting",
  muted: "Muted",
  fresh: "New",
  kinds: { problem: "Problem", decision: "To decide", warning: "Warning" },
  orEarlier: (when) => [when, " or earlier"],
  nothing: "Nothing waits for you.",
  nothingMuted: "Nothing is muted.",
  untilNews: "Mute until something new happens",
  forDay: "Mute for a day",
  forWeek: "Mute for a week",
  unmute: "Unmute",
  mutedBy: (who, until) =>
    `Muted${who === "" ? "" : ` by ${who}`} until ${until ?? "something new happens"}`,
  refused: (count) =>
    count === 1
      ? "It has changed meanwhile, so it was not muted."
      : `${String(count)} of them have changed meanwhile, so they were not muted.`,
  undone: (why) => `Nothing has changed. ${why}`,
  unsure: "The app did not say whether it did all of that. The list shows what it has.",
  unread: "What waits for you cannot be read right now.",
};
