// Markup text.test.ts and text.tier.test.ts share.

export const ABOUT = `<span class="cp-meta" data-part="about">
  <span>Version 3.0.0</span>
  <a href="#source" rel="external">Source<span class="cp-visually-hidden">, opens GitHub</span></a>
  <a href="#licence" rel="external">Licence<span class="cp-visually-hidden">, opens GitHub</span></a>
</span>`;
export const status = (width: number) =>
  `<footer class="cp-status" style="width: ${String(width)}px"><span>Data as of <time>14:02</time></span>${ABOUT}</footer>`;

export const listRow = (lines: string) =>
  `<ul class="cp-list" style="inline-size: 20rem"><li><div class="cp-list-row"><span class="cp-cell-stack">${lines}</span></div></li></ul>`;

export const STACKS = [
  [
    "a list row",
    (lines: string) =>
      `<ul class="cp-list" style="inline-size: 16rem"><li><div class="cp-list-row"><span class="cp-cell-stack">${lines}</span></div></li></ul>`,
  ],
  [
    "a right-to-left list row",
    (lines: string) =>
      `<ul class="cp-list" dir="rtl" style="inline-size: 16rem"><li><div class="cp-list-row"><span class="cp-cell-stack">${lines}</span></div></li></ul>`,
  ],
  [
    "a title cell",
    (lines: string) =>
      `<table class="cp-table" style="inline-size: 18rem"><tbody><tr><td><div class="cp-title-cell"><div class="cp-cell-stack">${lines}</div></div></td><td>1</td></tr></tbody></table>`,
  ],
] as const;
