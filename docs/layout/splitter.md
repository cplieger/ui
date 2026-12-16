# splitter

`@cplieger/ui/splitter`

The handle between two panes the person sizes, such as a sidebar beside the work or a panel docked under it. A pointer drags it, the arrow keys, Home and End move it, and Enter can close one pane and restore it. It is the [Window Splitter](https://www.w3.org/WAI/ARIA/apg/patterns/windowsplitter/) pattern of the ARIA Authoring Practices. The module reports the primary pane's size and the app sizes and stores it: ui keeps no size and sizes no pane.

## Markup

```html
<div class="app-split">
  <nav id="sidebar" aria-label="Folders">…</nav>
  <div class="cp-splitter" role="separator" aria-label="Folders" aria-controls="sidebar"></div>
  <main>…</main>
</div>
```

The handle sits between the two panes, a `role="separator"` so the page reads it as one before the script runs. Its `aria-label`, or an `aria-labelledby`, names the primary pane, the one whose size it reports, and `aria-controls` names that pane's `id`. The module writes the role too, with `aria-orientation`, `tabindex="0"`, `aria-valuenow`, `aria-valuemin` and `aria-valuemax`, the primary pane's size and range in whole px, and `aria-valuetext` when `valueText` is given. It writes each one only when its value changes, so a move or a refresh that leaves it as it was writes nothing.

The range starts at 0 when `collapse` is set, since a closed pane is 0 across, and widens to take in a size past a limit, so the value never falls outside it.

`.cp-splitter` draws the handle, on a flex or grid row or column of the app's own:

- a line of `--cp-line-w` in `--cp-line`, which takes that width in the layout, while its hit area, `--cp-hit-min` across (24px under a mouse, 44px under a finger), reaches over both panes' edges above them;
- the resize cursor for its `aria-orientation`, `col-resize` or `row-resize`, `touch-action: none` and no text selection;
- the line in `--cp-border-strong` under a hovering mouse, in `--cp-accent` while dragged, and in `CanvasText`, then `Highlight` while dragged, in forced colours;
- the focus ring every control takes.

A host that draws its own handle leaves the class off, and gives the handle `touch-action: none`, or a touch drag pans the page and cancels.

## Script

```ts
import { enhanceSplitter } from "@cplieger/ui/splitter";

const sidebar = document.getElementById("sidebar")!;
const handle = sidebar.nextElementSibling as HTMLElement;
const width = () => sidebar.getBoundingClientRect().width;
const splitter = enhanceSplitter(handle, {
  orientation: "vertical",
  primary: "before",
  size: width,
  limits: () => ({ min: 192, max: Math.max(192, innerWidth / 2) }),
  onMove: (px) => sizeSidebar(px),
  onCommit: (px) => storeSidebar(px),
  onReset: () => sizeSidebar(null),
  valueText: (px) => `${String(Math.round(px))} pixels`,
  signal: page.signal,
});
addEventListener("resize", () => splitter.refresh(), { signal: page.signal });
```

`enhanceSplitter(handle, options)` returns a `Splitter`.

| Option | Default | What it does |
| --- | --- | --- |
| `orientation` | required | `"vertical"`: a handle between side-by-side panes, moved along x and by Left and Right. `"horizontal"`: between stacked panes, moved along y and by Up and Down. Written to `aria-orientation`. |
| `primary` | required | Where the primary pane is: `"before"` is left or top, `"after"` right or bottom. Moving the handle away from it grows it. |
| `size` | required | The primary pane's size now, in CSS px. |
| `limits` | required | Its range now, `{ min, max }` in CSS px, read at each press, each key and each refresh. |
| `onMove` | required | The size to show, clamped to the limits except past a collapse grace, where it is the size the pointer asks for, never under 0: each drag position, at most once per animation frame, and each key step. The app sizes the pane here. |
| `onCommit` | required | The size to keep, once per finished gesture: a release after a drag, an arrow key's release, so a held key commits once, Home, End, Enter's restore, and the handle's blur with an arrow step not yet committed. The app stores it here. |
| `step` | the root font size, read at each press | One arrow press, in CSS px. |
| `valueText` | none | The spoken value, written to `aria-valuetext` when a move or a refresh changes it. |
| `onReset` | none | Runs on a double-click on the handle, after which the module re-reads the size. |
| `collapse` | none | `{ grace, onCollapse }` lets a pane close, as [Closing a pane](#closing-a-pane) says. `grace` is 0 or more px. |
| `signal` | none | Aborting it removes the listeners, ends a drag under way with no call, and puts back the attributes the module wrote as the page served them. |

`refresh()` re-reads `size()` and `limits()` and writes the aria values that changed, for a host whose limits move with the window or whose size another control set. It does nothing once the signal aborts.

`enhanceSplitter` throws a `TypeError` before it writes anything when the handle has no `aria-label` or `aria-labelledby`, or no `aria-controls`, when `orientation` or `primary` is another value, when `step` is not a positive number, or when `collapse.grace` is negative or not a number. A second call on the same handle replaces the first.

## Behaviour

- **A drag.** A primary pointer's main-button press on the handle takes pointer capture and follows that pointer on the window too, so a pointer the browser no longer captures still drags. The press moves no focus and selects no text. The drag starts after 8px of travel along the handle's axis, and the handle carries `data-cp-dragging` from then until the release or the cancel, for a host that holds a transition still or blocks selection while it runs. A press released before 8px commits nothing. The release reports the last position through `onMove` first, then commits it. A cancel, such as the system taking the pointer, puts the size from the press back through `onMove` and commits nothing. A release that never reaches the window, over another frame or outside the browser with no capture, ends the drag the same way at the pointer's next move with no button down or its next press. A press during an uncommitted arrow run commits that run first.
- **Keys**, while no drag runs and with no modifier held: the orientation's two arrows move the handle by `step` the way the arrow points, so Left moves a vertical handle left whichever pane is primary. Home gives the primary pane its minimum and End its maximum, each committed at once. A key never takes the size past a limit, and a key at a limit reports nothing. Enter closes and restores a pane when `collapse` is set, and is left to the page when it is not.
- **Double-click** runs `onReset`, for a host that puts its default size back, and commits nothing.
- The module runs in the handle's own document and window, so a handle in another frame takes that frame's animation frames and root font size.
- The module does nothing when it is imported.

## Closing a pane

With `collapse` set, a drag more than `grace` px under the primary pane's minimum reports the size the pointer asks for, down to 0, so the pane follows the pointer. A drag more than `grace` px over its maximum, the other pane's minimum, does the same for the other pane. While a release there would close a pane, the handle carries `data-cp-collapsing="primary"` or `"secondary"`, for the host to dim that pane.

- A release there calls `onCollapse(pane)`. Returning `true` means the host closed it: nothing is committed, and Enter restores the size from the press.
- Returning `false` refuses the close: the size from the press is shown and committed.
- A drag that went past a grace and came back inside the range also puts the size from the press back. One released past a limit but inside the grace commits that limit.

Enter on an open primary pane, one at its minimum or more, calls `onCollapse("primary")` and, when it returns `true`, remembers the size it had. Enter on a closed one, under its minimum, shows and commits the size remembered from the last close, or the minimum when none is, clamped to the limits. Any commit or a reset forgets the remembered size. The pane's size decides which Enter does, so a pane the app opens or closes with its own control takes the right one.

## What the app writes

- The panes' sizes, in its own stylesheet, from `onMove`, and the stored size, from `onCommit`. A host whose own follow-up work is heavier than a paint, such as a terminal's resize, throttles it in `onMove`.
- A way to size the panes with one press and no drag, such as a pane toggle or a menu of sizes, since a drag and the keys are not one ([2.5.7 Dragging movements](../accessibility.md#257-dragging-movements)).
