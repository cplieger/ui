/**
 * fonts.ts — waits for the system stylesheet's web fonts, for the tests
 * that read a screen's layout.
 */

/** Resolves once the body and mono fonts of the linked system stylesheet
 *  have loaded. Its faces swap in when they arrive (font-display: swap),
 *  so a layout read before then measures the fallback font, and a later
 *  read the narrower web font. */
export async function loadFonts(): Promise<void> {
  const style = getComputedStyle(document.documentElement);
  await Promise.all(
    ["--cp-font-body", "--cp-font-mono"].map((name) =>
      document.fonts.load(`1rem ${style.getPropertyValue(name)}`),
    ),
  );
}
