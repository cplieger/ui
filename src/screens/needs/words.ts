/**
 * words.ts — the words of what waits for a person.
 * @module
 * @internal
 */

export interface NeedsWords {
  readonly name: string;
  readonly waiting: string;
  readonly muted: string;
  readonly fresh: string;
  readonly nothing: string;
  readonly nothingMuted: string;
  readonly untilNews: string;
  readonly forDay: string;
  readonly forWeek: string;
  readonly unmute: string;
  /** Who has muted it, and until when; without a time until something new happens. */
  readonly mutedBy: (who: string, until: string | undefined) => string;
  /** `count` of those chosen were not muted. */
  readonly refused: (count: number) => string;
  readonly undone: (why: string) => string;
  /** Nobody knows whether it was done. */
  readonly unsure: string;
  readonly unread: string;
}

export const WORDS: NeedsWords = {
  name: "What waits for you",
  waiting: "Waiting",
  muted: "Muted",
  fresh: "New",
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
      ? "Something new happened there, so it stays."
      : `Something new happened at ${String(count)} of them, so they stay.`,
  undone: (why) => `Nothing has changed. ${why}`,
  unsure: "The app did not say whether it did that. The list shows what it has.",
  unread: "What waits for you cannot be read right now.",
};
