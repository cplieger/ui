# panel

`@cplieger/ui/panel`

The focus a panel of controls in a popover needs, such as a header status's panel, which [header-status](../navigation/header-status.md) writes and enhances itself, or a message's read receipt. A `.cp-popover[data-variant="panel"]` opens by its button's `popovertarget` and closes on Escape and on a press outside by itself. It does not trap focus, since it is not modal. A long panel scrolls inside `min(36rem, 100dvh - 5rem)`, its scroll kept from reaching the page. A `<form>` in it lays its parts out at the panel's gap, as the panel lays out its own. A [popconfirm](popconfirm.md) and a [select panel](select-panel.md) are panels too, each with its own class and focus.

```html
<button class="cp-header-status" type="button" data-state="ok" popovertarget="status">All good</button>
<div class="cp-popover" data-variant="panel" popover id="status">
  <h2>How it stands</h2>
  …
  <button class="cp-button" type="button">Run a full check</button>
</div>
```

```ts
import { installAnchors } from "@cplieger/ui/anchor";
import { enhancePanel } from "@cplieger/ui/panel";

installAnchors({ signal: page.signal });
enhancePanel(panel, { signal: page.signal });
// A read receipt's panel also opens at a mouse's rest on its button.
enhancePanel(readers, { hover: true, signal: page.signal });
```

- A panel with no `role` becomes a non-modal dialog, named by its first heading unless it has `aria-label` or `aria-labelledby`, so a reader hears what it is as focus lands in it.
- As a press, the keys or a script opens the panel, focus moves to its first heading, which takes `tabindex="-1"`, or else to its first control.
- Escape from inside the panel closes it and moves focus to the button that opened it, in every engine, WebKit included, where a mouse press focuses no button. A press outside closes it and leaves focus where the press put it, so a click into a text field keeps its caret.
- Tab past its last control, or past its heading when it has none, closes it, and focus goes on from the button that opened it. A question [ask](ask.md) opens inside the panel is not part of it: its heading and buttons count as neither, so Tab through the question leaves the panel open.
- `hover: true` also opens the panel when a mouse rests on its button, for the delay [tooltip](tooltip.md)'s `installTooltips` was given (500ms by default), through the one rest timer the tips use, and only while no other popover is open. A rest moves no focus, so a pointer passing over the button never takes a composer's caret. A panel a rest opened stays while the mouse is on the button or the panel, with the grace token's wait (300ms) to cross between them, and closes once the mouse has been off both for that wait (WCAG 1.4.13); Escape closes it and moves no focus. A press on its button keeps it open, moves focus into it as a press does, and from then on the mouse leaving no longer closes it; focus moving into it does the same. A finger and a pen open it by a press only.
- `signal` removes the listeners.
