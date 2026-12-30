/**
 * kept.ts — a text that the browser keeps for the page.
 * @module
 * @internal
 */

export interface Kept {
  get(): string | undefined;
  /** `undefined` forgets it. */
  set(text: string | undefined): void;
}

/** What stands in `store()` under `key`. Where the browser blocks that, it lasts
 *  as long as the page. */
export function kept(store: () => Storage, key: string): Kept {
  let text: string | undefined;
  const reach = (run: (from: Storage) => void): void => {
    try {
      run(store());
    } catch {
      // Blocked: the page still has `text`.
    }
  };
  return {
    get: () => {
      let said = text;
      reach((from) => {
        said = from.getItem(key) ?? undefined;
      });
      return said;
    },
    set: (next) => {
      text = next;
      reach((from) => {
        if (next === undefined) {
          from.removeItem(key);
        } else {
          from.setItem(key, next);
        }
      });
    },
  };
}
