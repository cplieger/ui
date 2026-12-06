import { renderSparkline } from "../../data/sparkline/sparkline.js";

/** Each inline element the library ships that a line of text may hold, by
 *  name, with its markup: a stack's line holding any of them keeps its
 *  loading row's height. A new inline element joins this list. */
export const LINE_MARKS: readonly (readonly [string, string])[] = [
  ["a chip", '<span class="cp-chip" data-tone="success">Best</span>'],
  [
    "a chip with its glyph",
    '<span class="cp-chip" data-tone="success"><span class="cp-icon" data-cp-icon="check" aria-hidden="true"></span>Best</span>',
  ],
  ["a badge", '<span class="cp-badge">3</span>'],
  ["a quiet badge", '<span class="cp-badge" data-variant="quiet">12</span>'],
  ["a state", '<span class="cp-state" data-tone="success">set</span>'],
  ["a state at the interface's size", '<span class="cp-state" data-size="ui">set</span>'],
  ["a work's state", '<span class="cp-state" data-cp-state="busy">Checking</span>'],
  [
    "a work's state at the interface's size",
    '<span class="cp-state" data-size="ui" data-cp-state="done">Done</span>',
  ],
  ["a glyph", '<span class="cp-icon" data-cp-icon="clock" aria-hidden="true"></span>'],
  [
    "a large glyph",
    '<span class="cp-icon" data-cp-icon="clock" data-cp-icon-size="lg" aria-hidden="true"></span>',
  ],
  ["a dot", '<span class="cp-dot" data-tone="success"></span>'],
  ["a key", "<kbd>K</kbd>"],
  ["a loader", '<span class="cp-loader" aria-hidden="true"><span></span></span>'],
  ["a sparkline", '<span class="cp-sparkline" data-series="1"></span>'],
  [
    "an info glyph",
    '<button type="button" class="cp-info" data-cp-tip="On disk" data-cp-tip-toggle><span class="cp-visually-hidden">About sizes</span></button>',
  ],
];

/** `html` as it sits inside a whole-row link or button, where HTML lets no
 *  button nest: an info glyph there is the glyph alone, a span. */
export function inRowAction(html: string): string {
  return html.replace(
    /<button type="button" class="cp-info"[^>]*>.*?<\/button>/gv,
    '<span class="cp-info" aria-hidden="true"></span>',
  );
}

/** How far what each line of a two-line stack draws reaches into the other
 *  line's trimmed box, first line then second, then into what the other
 *  draws, in px: 0 when clear. A line's trimmed box is its content box, the
 *  padding being its clip's; a visually hidden element draws nothing. */
export function reachIntoOtherLine(stack: Element): readonly [number, number, number] {
  const [first, second] = [...stack.children] as [HTMLElement, HTMLElement];
  const trimmed = (line: HTMLElement) => {
    const box = line.getBoundingClientRect();
    const style = getComputedStyle(line);
    return {
      top: box.top + parseFloat(style.paddingTop) + parseFloat(style.borderTopWidth),
      bottom: box.bottom - parseFloat(style.paddingBottom) - parseFloat(style.borderBottomWidth),
    };
  };
  const drawn = (line: HTMLElement) => {
    const boxes = [...line.querySelectorAll("*:not(.cp-visually-hidden)")].map((el) =>
      el.getBoundingClientRect(),
    );
    return {
      top: Math.min(...boxes.map((box) => box.top)),
      bottom: Math.max(...boxes.map((box) => box.bottom)),
    };
  };
  return [
    Math.max(0, drawn(first).bottom - trimmed(second).top),
    Math.max(0, trimmed(first).bottom - drawn(second).top),
    Math.max(0, drawn(first).bottom - drawn(second).top),
  ];
}

/** Draws every empty sparkline under `root`, as an app's script would. */
export function drawMarks(root: ParentNode): void {
  for (const host of root.querySelectorAll<HTMLElement>(".cp-sparkline:empty")) {
    renderSparkline(host, [4, 8, 6, 9]);
  }
}
