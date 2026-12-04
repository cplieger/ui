# anchor

`@cplieger/ui/anchor`

Native popovers placed by CSS anchor positioning. A `.cp-popover` opened by its button's `popovertarget` sits by that button and flips to stay in view. In a window too short for it on either side of its button, such as a phone held sideways or a page zoomed to 400%, it shrinks into the room under the button, or over it when less than 6rem is left under, and scrolls. It never leaves the window or covers its button. It closes on Escape and on a press outside by itself, and the browser keeps it in the top layer, so no z-index decides it.

```html
<button class="cp-button" type="button" popovertarget="row-menu">Actions</button>
<div class="cp-popover cp-menu" popover id="row-menu" role="menu">…</div>
```

```ts
import { installAnchors, showPopoverAt } from "@cplieger/ui/anchor";

installAnchors({ signal: page.signal }); // at startup
showPopoverAt(menu, event.clientX, event.clientY); // a context menu
```

- `installAnchors(opts?)` names each button and the popover it opens as a pair when the button is pressed, so CSS can place one by the other. A popover several buttons share, such as one menu for every row, follows the one pressed. It covers `popovertarget` and a `commandfor` button with a popover command. Every call shares one listener, which stays until every caller's `signal` has aborted.
- `anchorTo(popover, opener)` names one pair by hand, for a popover your code opens.
- `anchorOf(popover)` returns the element it sits by, the opener pressed last or the one `anchorTo` named, or null before either and once it opened at a point.
- `showPopoverAt(popover, x, y)` opens a popover with its corner at a point in viewport pixels, moved in so it stays inside the window. It no longer sits by, or takes its size from, the opener it had.
- `addAnchorName(el, name)` and `removeAnchorName(el, name)` add or take out one name in an element's `anchor-name` list and keep its others, those its stylesheets give it included, so a control can anchor its own popover and its tooltip at once, and a list row's first line stays its row's anchor while its tip shows. A name is added beside the names the element computes to, so an inline `inherit` or `var()` declaration keeps its names. `removeAnchorName` takes out only a name `addAnchorName` added: a name the element declared itself stays, and a copy made with `cloneNode` loses the copied added names the same way, as the element carries them in `data-cp-anchor-added`. Once the last name added this way is out, the element has its own inline declaration back as it was, `none`, `inherit` and `!important` included, or none; a declaration your code writes while a name is added is kept, less that name.
- `.cp-popover[data-variant="panel"]` is a panel of controls rather than a list of choices, and [panel](panel.md) gives it its focus. `data-variant="confirm"` is a small confirmation, as [popconfirm](popconfirm.md) describes, and `.cp-select-panel` a choice of several, as [select-panel](select-panel.md) describes.
