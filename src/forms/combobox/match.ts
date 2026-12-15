/**
 * match.ts — a searched list's match order (`docs/guide/forms.md`, "A
 * form"): `rankBy` ranks an option's words against typed text, and
 * `matchOrder` moves the options into that order and back, for combobox's
 * `filter` and for tokens, which matches only the part being typed.
 * @module
 * @internal
 */

/** No match: a rank past every match, so these options sort last. */
const NONE = Number.POSITIVE_INFINITY;

const WORD = /[\p{L}\p{M}\p{N}]/u;

const fold = (text: string): string => text.trim().replaceAll(/\s+/gu, " ").toLocaleLowerCase();

/** Ranks words against `query`, compared without case and with each run of
 *  spaces as one: 0 when they start with it, or it is empty; 1 when a later
 *  word does; 2 when they hold it inside a word; `Infinity` when they do not
 *  hold it. */
export function rankBy(query: string): (words: string) => number {
  const q = fold(query);
  return (words) => {
    const w = fold(words);
    if (w.startsWith(q)) {
      return 0;
    }
    for (let i = w.indexOf(q, 1); i !== -1; i = w.indexOf(q, i + 1)) {
      // Two code units, so a letter outside the BMP before the match is read whole.
      const before = Array.from(w.slice(Math.max(0, i - 2), i)).at(-1) ?? "";
      if (!WORD.test(before)) {
        return 1;
      }
    }
    return w.includes(q) ? 2 : NONE;
  };
}

/** Whether a rank from `rankBy` is a match. */
export const matches = (rank: number): boolean => rank !== NONE;

export interface MatchOrder {
  /** Puts the options in rank order inside each parent, lowest first, each
   *  rank in the host's order. */
  sort(rank: (option: HTMLElement) => number): void;
  /** Puts the options back in the host's order. */
  restore(): void;
}

/** Orders the `role="option"` rows of `listbox`. Each moves only among its
 *  parent's options, so a group keeps its own, and no other child moves. */
export function matchOrder(listbox: HTMLElement): MatchOrder {
  const all = (): HTMLElement[] => [...listbox.querySelectorAll<HTMLElement>('[role="option"]')];
  /** The host's order, as `sort` last found it. */
  let home: HTMLElement[] = [];
  let moved = false;
  /** The host's order now: the DOM's, unless a sort moved options out of
   *  it. Then each option it knew takes its place in `home` again, and an
   *  option the host added since follows the one it follows in the DOM. */
  const base = (): HTMLElement[] => {
    const now = all();
    if (!moved) {
      return now;
    }
    const at = new Map(home.map((o, i) => [o, i]));
    let last = -1;
    const keyed = now.map((o, i) => {
      const known = at.get(o);
      if (known !== undefined) {
        last = known;
      }
      return { o, key: known ?? last, added: known === undefined ? 1 : 0, i };
    });
    keyed.sort((a, b) => a.key - b.key || a.added - b.added || a.i - b.i);
    return keyed.map((k) => k.o);
  };
  /** Moves each parent's options into the slots they hold, in `order`'s
   *  order. */
  const place = (order: readonly HTMLElement[]): void => {
    const parents = new Map<Element, HTMLElement[]>();
    for (const o of order) {
      const p = o.parentElement;
      if (p !== null) {
        const list = parents.get(p);
        if (list === undefined) {
          parents.set(p, [o]);
        } else {
          list.push(o);
        }
      }
    }
    for (const [p, wanted] of parents) {
      const mine = new Set<Element>(wanted);
      const slots = [...p.children].filter((c) => mine.has(c));
      if (slots.every((s, i) => s === wanted[i])) {
        continue;
      }
      // Each slot keeps its place through a marker, so a non-option child
      // between options, such as a heading, stays where it is.
      const marks = slots.map((s) => {
        const m = s.ownerDocument.createComment("");
        s.before(m);
        return m;
      });
      wanted.forEach((o, i) => {
        marks[i]?.replaceWith(o);
      });
    }
  };
  return {
    sort(rank) {
      const order = base();
      const ranked = order
        .map((o, i) => ({ o, r: rank(o), i }))
        .sort((a, b) => a.r - b.r || a.i - b.i)
        .map((k) => k.o);
      place(ranked);
      home = order;
      moved = ranked.some((o, i) => o !== order[i]);
    },
    restore() {
      if (moved) {
        place(base());
        moved = false;
        home = [];
      }
    },
  };
}
