/**
 * notices.ts — reads what a screen's notice slot first says, for the tests
 * that read a notice that changes on its own, as a rate limit's countdown does.
 */

const bodyOf = (root: ParentNode): string =>
  root.querySelector("[data-part='notice'] .cp-notice [data-part='body']")?.textContent ?? "";

/** Resolves with the first text the notice under `root` shows from now on,
 *  as it is drawn, then stops watching: a countdown's first text reads the
 *  same however late the test looks. An empty slot does not resolve it. */
export function firstNotice(root: ParentNode): Promise<string> {
  return new Promise((resolve) => {
    const watch = new MutationObserver(() => {
      const text = bodyOf(root);
      if (text !== "") {
        watch.disconnect();
        resolve(text);
      }
    });
    watch.observe(root, { childList: true, subtree: true, characterData: true });
  });
}
