/**
 * review.ts — marks each gallery card for the owner's review: "Built" when
 * its element's look and behaviour come from the library's public API
 * alone, "Mockup" while it still draws with the gallery's own CSS, and "To
 * review" while its design waits for the owner (`data-new` in the page,
 * removed once he approves it). A card the class list cannot judge, drawn
 * by a gallery rule on library classes, simulating a component or showing
 * an action that does nothing, says so by `data-mockup`. Each status is
 * text in a `.g-marks` line after the card's heading, apart from its name;
 * wire/chrome.ts's Show control narrows the page to one of these.
 */

/** Gallery classes that frame or arrange a demo and draw no element: the
 *  page's chrome, the frames and the diagrams' placeholder boxes. */
const HARNESS = new Set([
  "play",
  "card",
  "wide",
  "stage",
  "variant",
  "controls",
  "screens",
  "screen",
  "is-full",
  "f-box",
  "f-tall",
  "f-mid",
  "g-header",
  "g-nav",
  "g-index",
  "g-row-inline",
  "g-gap-top",
  "g-grow",
  "g-grid",
  "g-section",
  "g-wide",
  "g-shell",
  "g-shell-page",
  "g-shell-view",
  "g-resizable",
  "g-mini-header",
  "g-statusline",
  "g-phone",
  "g-frame",
  "g-note",
  "g-sr",
  "g-h1",
  "g-focus-demo",
  "g-harmony",
  "g-ladders",
  "g-ladder",
  "g-buttons",
  "g-heard",
  "g-shape",
  "g-type",
  "g-icons",
  "g-icon",
  "g-marks",
  "g-mark",
]);

/** Every gallery class the gallery's own stylesheet draws, which build.ts
 *  lists in the page: a preview tab runs the page at an opaque origin, where
 *  reading the stylesheet's rules throws. */
function drawn(): Set<string> {
  const list = document.querySelector<HTMLMetaElement>('meta[name="gallery-classes"]');
  return new Set((list?.content ?? "").split(" ").filter(Boolean));
}

/** A `.g-marks` line saying `build` and, for a design in review, To review. */
function marks(build: string, review: boolean): HTMLElement {
  const line = document.createElement("p");
  line.className = "g-marks";
  for (const [kind, words] of [
    ...(review ? [["review", "To review"]] : []),
    [build, build === "built" ? "Built" : "Mockup"],
  ]) {
    const mark = document.createElement("span");
    mark.className = "g-mark";
    mark.dataset["kind"] = kind;
    mark.textContent = words ?? "";
    line.append(mark);
  }
  return line;
}

export function markCards(): void {
  const gallery = drawn();
  const mock = (root: Element): boolean =>
    root.hasAttribute("data-mockup") ||
    [...root.querySelectorAll<HTMLElement>("[class]")].some(
      (el) =>
        el.closest("footer, .card > h2, .g-marks") === null &&
        [...el.classList].some((c) => gallery.has(c) && !HARNESS.has(c)),
    );
  const cards = document.querySelectorAll<HTMLElement>(".card");
  for (const card of cards) {
    const build = mock(card) ? "mockup" : "built";
    card.dataset["build"] = build;
    card.querySelector(":scope > .g-marks")?.remove();
    const line = marks(build, card.hasAttribute("data-new"));
    const heading = card.querySelector(":scope > h2");
    if (heading === null) {
      card.prepend(line);
    } else {
      heading.after(line);
    }
  }
  // A screen page has no cards: the page itself is built or a mockup, said
  // in the gallery controls.
  const screen = document.querySelector("body > main");
  const controls = document.querySelector(".controls");
  if (cards.length === 0 && screen !== null) {
    const build = mock(screen) ? "mockup" : "built";
    document.body.dataset["build"] = build;
    controls?.querySelector(":scope > .g-marks")?.remove();
    controls?.prepend(marks(build, screen.hasAttribute("data-new")));
  }
}
