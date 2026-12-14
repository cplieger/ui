# loader

`@cplieger/ui/loader`

Random moves for a `.cp-loader`. With no script, the loader turns a quarter at a time through the harmony colours, rounding into a circle and back, twice round, then rests as the square it started as. `enhanceLoader()` makes each shape pick its next move instead: a quarter turn either way, a half turn, a full spin as a circle, a hop that rounds in the air and squashes as it lands, or a round swell, now and then changing colour round the hue wheel, with a short rest between moves, and the last move ends at rest within 5 seconds. Every change is a turn, a move or a fade, which the browser draws on the compositor without repainting the page. The [status guide](../guide/status.md) says when to use it.

## Usage

```ts
import { enhanceLoader } from "@cplieger/ui/loader";

enhanceLoader(document.querySelector(".cp-loader")!);
```

```html
<p role="status" class="cp-visually-hidden" id="library-status"></p>
<section id="library" aria-busy="true">
  <span class="cp-inline-load">
    <span class="cp-loader" aria-hidden="true"><span></span></span>Checking 412 entries…
  </span>
</section>

<main class="cp-gate">
  <span class="cp-loader" data-variant="trio" role="progressbar" aria-label="Loading"><span></span><span></span><span></span></span>
  <strong>Release tracker</strong>
  <p role="status"></p>
</main>
```

A status is announced when its words change, so it is on the page, empty, before the load starts, and outside the region that is busy. The page fills it only for a load slower than about 1.5 seconds, clears `aria-busy` when the work settles, and says the outcome once:

```ts
const status = document.querySelector("#library-status")!;
const slow = setTimeout(() => (status.textContent = "Checking 412 entries…"), 1500);
try {
  await api.check();
  status.textContent = "412 entries checked";
} finally {
  clearTimeout(slow);
  library.removeAttribute("aria-busy");
}
```

## API

- `enhanceLoader(loader, options?)` plays random moves on each shape of a `.cp-loader` or a `.cp-loader[data-variant="trio"]` and marks it `data-cp-random`. It returns nothing. A second call while that mark stands does nothing, and the first call's signal still ends the moves, so the motion keeps one 5-second clock.
- `LoaderOptions` = `{ signal? }`. Aborting the signal stops the moves and gives the loader back to the stylesheet's turns at the same point, so it still rests within 5 seconds of starting. Once the moves have ended, the loader lets go of the signal.

## Notes

- The trio is the whole screen loading, before the app can draw. In a `.cp-gate` it sits centred over the app's name and one status line, which fades in after 1.5 seconds so a quick load shows only the shapes. Until the script runs, the three shapes turn in a wave, three times.
- A loader is 28px, about a 24px icon's room. `data-size="ui"` sets it at a control's glyph size, 18px with a 14px shape, for a field's glass place or a toast's lead; a trio takes it too.
- A loader beside words is `aria-hidden="true"`, since the words say what is loading. A loader alone takes `role="progressbar"` and an `aria-label`.
- A shape makes no move while the loader is hidden, and waits for it to show with no timer running. Under reduced motion `enhanceLoader()` does nothing: the stylesheet pulses the whole loader instead, twice over 4 seconds, then rests at full opacity, and follows a change of the preference itself.
- Each shape keeps a thin edge in the strong border colour, so it holds 3:1 on every surface whatever the harmony colours are ([WCAG 1.4.11](https://www.w3.org/TR/WCAG22/#non-text-contrast)).
- Every loader stops moving within 5 seconds of starting, as [WCAG 2.2.2](https://www.w3.org/TR/WCAG22/#pause-stop-hide) asks of motion that starts by itself: the stylesheet's turns end after 4.8 seconds, and `enhanceLoader()` starts no move that would end past 5 seconds from the first turn, the stylesheet's included. The words beside it, or the gate's status line, keep saying what is loading, so the page still reads as busy once the shapes rest. A new load shows a new loader.
- A loader that is off the page when its next move falls due stops and gets the stylesheet back. Enhance it again once it is back.
