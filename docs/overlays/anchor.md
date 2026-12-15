# anchor

`@cplieger/ui/anchor`

Native popovers placed by CSS anchor positioning on their implicit anchor. A `.cp-popover` opened by its button's `popovertarget` or `commandfor`, or by your code's `showPopover({ source })`, sits by that button and flips to stay in view. In a window too short for it on either side of its button, such as a phone held sideways or a page zoomed to 400%, it shrinks into the room under the button, or over it when less than 6rem is left under, and scrolls. It never leaves the window or covers its button. It closes on Escape and on a press outside by itself, and the browser keeps it in the top layer, so no z-index decides it. The [overlays guide](../guide/overlays.md) says when to use it.

```html
<button class="cp-button" type="button" popovertarget="row-menu">Actions</button>
<div class="cp-popover cp-menu" popover id="row-menu" role="menu">…</div>
```

```ts
import { installAnchors, showPopoverAt } from "@cplieger/ui/anchor";

installAnchors({ signal: page.signal }); // at startup
showPopoverAt(menu, event.clientX, event.clientY); // a context menu
```

- The browser places each popover by its opener with nothing to call: a popover several buttons share, such as one menu for every row, sits by the one pressed. For a popover your code opens, pass the element it belongs to: `popover.showPopover({ source: button })`. The opener is the `source` of the popover's `beforetoggle` and `toggle` events.
- `installAnchors(opts?)` gives focus back to the opener as a popover with focus inside it closes, or, for one a script opened with no `source`, to what had focus as it opened, where Safari, which focuses no button on a press, would leave it on the page, and every engine leaves a manual popover's there. The library's own popovers ([menu](menu.md), [panel](panel.md), [popconfirm](popconfirm.md), [select-panel](select-panel.md), [combobox](../forms/combobox.md), [tooltip](tooltip.md)) do this without it; call it for popovers of your own. A popover inside a shadow root is not held, since its toggle never reaches the document, and nor is one in a same-origin frame, since `installAnchors` listens on its own module's document; the library's own popovers hold themselves in either. Focus your code or the person moved out of the popover first stays where it went. Every call shares one listener, which stays until every caller's `signal` has aborted.
- `showPopoverAt(popover, x, y)` opens a popover at a point in viewport pixels, as a context menu: under the point and toward the end of the line, so right of it, or left of it in a right-to-left context. It keeps inside what the reader sees, the window less what a pinch zoom or the on-screen keyboard hides. Where it would pass the bottom of that view it opens above the point, 16px clear, so the finger that held still covers none of it, and where it would pass the side it opens on it opens toward the other side. Where neither side fits it moves in to keep 8px from every edge, or, wider than the view, keeps the start of its lines in view. One taller than the view shrinks to fit and scrolls. It grows out of the corner at the point. It no longer sits by, or takes its size from, the opener it had, and the next time a button or a `source` opens it, it sits by that one again.
- `.cp-popover[data-variant="panel"]` is a panel of controls rather than a list of choices, and [panel](panel.md) gives it its focus. With `.cp-popconfirm` it is a small confirmation, as [popconfirm](popconfirm.md) describes, and with `.cp-select-panel` a choice of several, as [select-panel](select-panel.md) describes.
