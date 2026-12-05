/**
 * notices.ts — records what a screen's notice slot says, for the tests that
 * read a notice that changes on its own, as a rate limit's countdown does.
 */

const bodyOf = (root: ParentNode): string =>
  root.querySelector("[data-part='notice'] .cp-notice [data-part='body']")?.textContent ?? "";

/** Records each text the notice under `root` shows from now on, in order,
 *  as it is drawn: a countdown's first text reads the same however late
 *  the test looks. An empty slot records nothing. */
export function recordNotices(root: ParentNode): () => readonly string[] {
  const shown: string[] = [];
  new MutationObserver(() => {
    const text = bodyOf(root);
    if (text !== "" && text !== shown.at(-1)) {
      shown.push(text);
    }
  }).observe(root, { childList: true, subtree: true, characterData: true });
  return () => shown;
}
