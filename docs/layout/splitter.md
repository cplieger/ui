# splitter

`@cplieger/ui/splitter`

The handle between two panes the person sizes, such as a sidebar beside the work or a panel docked under it. A pointer drags it, a click opens a panel of buttons that move it a step at a time, the arrow keys, Home and End move it, and Enter can close one pane and restore it. It is the [Window Splitter](https://www.w3.org/WAI/ARIA/apg/patterns/windowsplitter/) pattern of the ARIA Authoring Practices. The module reports the primary pane's size and the app sizes and stores it: ui keeps no size and sizes no pane.

## Markup

```html
<div class="app-split">
  <nav id="sidebar" aria-label="Folders">…</nav>
  <div class="cp-splitter" role="separator" aria-label="Folders" aria-controls="sidebar"></div>
  <main>…</main>
</div>
```

The handle sits between the two panes, a `role="separator"` so the page reads it as one before the script runs. Its `aria-label`, or an `aria-labelledby`, names the primary pane, the one whose size it reports, and `aria-controls` names that pane's `id`. The module writes the role too, with `aria-orientation`, `tabindex="0"`, `aria-valuenow`, `aria-valuemin` and `aria-valuemax`, the primary pane's size and range as percentages of `span` to one decimal place, such as `48` or `49.6`, and `aria-valuetext` when `valueText` is given. It writes each one only when its value changes, so a move or a refresh that leaves it as it was writes nothing.

With `collapse` set the range is 0 to 100, since a closed pane on either side is 0 or 100. Without it the range is the limits as percentages. A size past the range is written as its nearer end, so the value never falls outside the range a screen reader announces, while the callbacks carry the real size in px. While `span()` is not a positive number, as on a handle not yet laid out, no value is written and the ones before stay.

`.cp-splitter` draws the handle, on a flex or grid row or column of the app's own:

- a line of `--cp-line-w` in `--cp-border-strong`, 3:1 or more on every surface in both themes, which takes that width in the layout, while its hit area, `--cp-hit-min` across (24px under a mouse, 44px under a finger), reaches over both panes' edges above them;
- the resize cursor for its `aria-orientation`, `col-resize` or `row-resize`, `touch-action: none` and no text selection;
- the line in `--cp-ink-muted` under a hovering mouse, in `--cp-accent` from the press, so a finger sees it at once, and in `CanvasText`, then `Highlight` from the press, in forced colours;
- the focus ring every control takes.

A host that draws its own handle leaves the class off, and gives the handle `touch-action: none`, or a touch drag pans the page and cancels.

`.cp-splitter-panel` lays the [step panel](#the-step-panel)'s buttons in a row that wraps inside the view, less 8px from each edge, on `.cp-popover` and `.cp-button`, each button `--cp-hit-min` across at least. A host that loads no ui stylesheet styles `.cp-splitter-panel` itself, or loads ui's popover, button and icon CSS: without them the panel opens in its place as bare buttons with no glyphs.

## Script

```ts
import { enhanceSplitter } from "@cplieger/ui/splitter";

const sidebar = document.getElementById("sidebar")!;
const handle = sidebar.nextElementSibling as HTMLElement;
const main = handle.nextElementSibling as HTMLElement;
const width = () => sidebar.getBoundingClientRect().width;
const splitter = enhanceSplitter(handle, {
  orientation: "vertical",
  primary: "before",
  size: width,
  span: () => width() + main.getBoundingClientRect().width,
  limits: () => ({ min: 192, max: Math.max(192, innerWidth / 2) }),
  onMove: (px) => sizeSidebar(px),
  onCommit: (px) => storeSidebar(px),
  onRevert: (px) => sizeSidebar(px),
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
| `span` | required | The length the two panes share along the handle's axis now, in CSS px, of which the aria values are percentages. Read at each write of them: each drag frame, the release, each key and panel step, and each refresh. |
| `limits` | required | Its range now, `{ min, max }` in CSS px, read at each drag frame, the release, each key, each step panel press and each refresh, so a drag clamps to the range of the frame it is in. A range whose `min` is over its `max`, a `size` that is not a finite number or a `span` that is not a positive finite number writes no aria value. |
| `onMove` | required | The size to show, clamped to the limits except past a collapse grace, where it is the size the pointer asks for, never under 0: each drag position, at most once per animation frame, the release's own position when it differs from the last one shown, and each key or step panel step. The app sizes the pane here. |
| `onCommit` | required | The size to keep, once per finished gesture: a release after a drag that is not put back, an arrow key's release, so a held key commits once, Home, End, a restore by Enter or the step panel, each press of a step panel's Move button, and the handle's blur with an arrow step not yet committed. The app stores it here. |
| `onRevert` | required | The size from the press, in CSS px, when a drag that sent `onMove` is put back to it: a pointer cancel, `cancel()`, a release the window missed, a new press from the same pointer, a release after a trip past a grace, or a refused close. No `onMove` or `onCommit` is called for that revert, so the app shows the size here, as in `onMove`, and stores nothing. A drag put back before it sent any `onMove` has nothing to undo and calls nothing. A drag released at the press size is a commit, not a revert, and sends that size through `onMove` first when it sent none, as a drag a limit holds at the press size does. |
| `step` | the root font size, read at each press | One arrow press, in CSS px. |
| `valueText` | none | The spoken value, written to `aria-valuetext` when a move or a refresh changes it. |
| `onReset` | none | Runs on a double-click on the handle or the step panel's Reset divider, either of which closes the step panel, after which the module re-reads the size. |
| `collapse` | none | `{ restore, grace, onCollapse }` lets a pane close, as [Closing a pane](#closing-a-pane) says. `restore` is required: `"handle"` where the handle stays beside a closed pane, `"host"` where a close takes the handle out of the layout and the host's own control reopens the pane. `grace` is 0 or more px. |
| `words` | English | The step panel's button names, as [The step panel](#the-step-panel) lists them: `{ move?, close?, restore?, reset? }`, where `move(toward)`, `close(pane)` and `restore(pane)` take the side on screen, `"left"`, `"right"`, `"top"` or `"bottom"`, and `reset` is a string. Each one left out keeps its default. |
| `signal` | none | Aborting it removes the listeners and the step panel, ends a drag under way with no call, and puts back the attributes the module wrote as the page served them. |

`refresh()` re-reads `size()`, `span()` and `limits()` and writes the aria values that changed, for a host whose limits move with the window or whose size another control set. A drag under way is clamped to the new limits at its next frame, even with the pointer still.

`cancel()` ends a press, a drag, an arrow run not yet committed and the step panel with no `onMove`, `onCommit`, `onCollapse` or `onReset`, calling `onRevert` with the size from the press for a drag that sent `onMove`, then rewrites the aria values as `refresh()` does. That pointer's later moves and release and the held key's repeats and release are ignored, the size Enter restores is kept, and the splitter stays live for the next press and the next key. A host calls it when it must end a gesture, such as a split it closes under the pointer.

Both do nothing once the signal aborts.

Every callback may call `refresh()`, `cancel()` or `enhanceSplitter` on the handle again. What was under way stops once it no longer owns the handle, the press or the key: a `cancel()` from the release's own `onMove` commits nothing, a `cancel()` from inside `size()` at a press installs no drag, and a call whose `onCollapse` replaced it puts nothing back. A `refresh()` asked for from inside a getter is read once more after the one under way, never recursively.

`enhanceSplitter` throws a `TypeError` before it writes anything when the handle has no `aria-label` or `aria-labelledby`, or no `aria-controls`, when `orientation` or `primary` is another value, when `span` or `onRevert` is not a function, when `step` is not a positive number, when `collapse.restore` is missing or another value, or when `collapse.grace` is negative or not a number. A second call on the same handle replaces the first.

## Behaviour

- **A drag.** A primary pointer's main-button press on the handle takes pointer capture and follows that pointer on the window too, so a pointer the browser no longer captures still drags. The press moves no focus and selects no text. The handle carries `data-cp-pressed` from the press until its release, its cancel, the missed release below or `cancel()`, for a host that draws its own handle. The drag starts after 8px of travel along the handle's axis, and the handle carries `data-cp-dragging` from then until the same end, for a host that holds a transition still or blocks selection while it runs. A press released less than 8px from where it started commits nothing: it is a click, which opens the [step panel](#the-step-panel). One released 8px or more away is a drag, moves between included or not. The release decides its outcome from its own position and the trips past a grace since the last frame before it reports anything: a commit reports that position through `onMove` first when it differs from the last one shown, then commits it, and the aria values are written again from it. A cancel, such as the system taking the pointer, puts the size from the press back through `onRevert` and commits nothing. A release that never reaches the window, over another frame or outside the browser with no capture, ends the drag the same way at the pointer's next move with no button down or its next press, before that press reads its own start. A press during an uncommitted arrow run commits that run first.
- **Keys**, while no drag runs and with no modifier held: the orientation's two arrows move the handle by `step` the way the arrow points, so Left moves a vertical handle left whichever pane is primary. Home gives the primary pane its minimum and End its maximum, each committed at once. A key never takes the size past a limit, and a key at a limit reports nothing. From a closed pane an arrow moves only the way that opens it, to the nearer limit first when the size is past it. A held arrow's repeats extend only its own press, so after `cancel()` or another key action they do nothing until a fresh press. Enter closes and restores a pane under `collapse.restore: "handle"`, and is left to the page under `"host"` or without `collapse`. No key opens the step panel.
- **Double-click** runs `onReset`, for a host that puts its default size back, commits nothing and closes the step panel. Each of its clicks opens the panel, as any click does, so without `onReset` it ends with the panel open at the second click.
- The module runs in the handle's own document and window, so a handle in another frame takes that frame's animation frames and root font size, and its step panel opens in that frame's document.
- The module does nothing when it is imported.

## Closing a pane

With `collapse` set, a drag more than `grace` px under the primary pane's minimum reports the size the pointer asks for, down to 0, so the pane follows the pointer. A drag more than `grace` px over its maximum, the other pane's minimum, does the same for the other pane. While a release there would close a pane, the handle carries `data-cp-collapsing="primary"` or `"secondary"`, for the host to dim that pane.

- A release there calls `onCollapse(pane)`. Returning `true` means the host closed it: nothing is committed, and under `restore: "handle"` Enter or the step panel's Restore brings back the size from the press.
- Returning `false` refuses the close: the size from the press is put back through `onRevert` and nothing is committed.
- A drag that went past a grace and came back inside the range also puts the size from the press back through `onRevert`. One released past a limit but inside the grace commits that limit.

Each close, by a drag, Enter or the step panel, rewrites the aria values once `onCollapse` returns `true`.

Under `restore: "handle"`, Enter acts once per press: the key's auto-repeats are claimed from the page and do nothing. With both panes open, the primary pane at its minimum or more and at its maximum or less, Enter calls `onCollapse("primary")` and, when it returns `true`, remembers the size it had. With a pane closed, the primary pane's size under its minimum, or over its maximum, which closes the secondary pane, or a pane a close here shut whose size is still at its limit, such as a minimum of 0, Enter shows and commits the size remembered from the last close, or else the nearest limit, the minimum for a closed primary pane and the maximum for a closed secondary one, clamped to the limits. Any commit or a reset forgets the remembered size, and so does a refresh that finds the size back inside both limits while no drag or arrow run is under way. The pane's size decides which Enter does, so a pane the app opens or closes with its own control takes the right one.

Under `restore: "host"`, a close takes the handle out of the layout, such as a split that leaves one pane, and the host's own control reopens it. Enter is left to the page: the module neither claims it nor calls anything, and the drag close works as above.

## The step panel

A click on the handle, a primary pointer's main-button press released less than 8px from where it started, opens a panel of buttons at the release point, placed there again when its buttons change, its box 8px under it, or ending 8px over it where the view has no room below, so a double-click's second press still lands on the handle, so a single pointer sizes the panes with no drag ([2.5.7 Dragging movements](../accessibility.md#257-dragging-movements)). The panel is a `<div popover="auto" class="cp-popover cp-splitter-panel" role="group">` named by the handle's `aria-labelledby` or `aria-label`, or by the handle's accessible name as `aria-label` when the handle is in a shadow root, whose ids name nothing in the body, put in the handle's own document body at its first opening and removed at abort, never inside the handle, whose children are presentational. Each button is a quiet icon `.cp-button` whose `aria-label` and `data-cp-tip` hold its name. In order, with the default names:

| Button | Shown | Default name | What it does |
| --- | --- | --- | --- |
| Move toward the start | always | `"Move divider left"`, or `"Move divider up"` on a horizontal handle | One `step` the way it names, clamped to the limits, shown through `onMove` and committed through `onCommit`, as an arrow key and its release do. At a limit, and on the side of a closed pane, it carries `aria-disabled="true"` and does nothing. From a closed pane the other one opens it, to the nearer limit first when the size is past it. |
| Move toward the end | always | `"Move divider right"`, or `"Move divider down"` | The same, the other way. |
| Close, one per pane | `collapse` set and both panes open | `"Close left pane"` and `"Close right pane"`, or `"Close top pane"` and `"Close bottom pane"`, by each pane's place on screen | `onCollapse` with that pane, as a release past its grace does. `true` closes the panel and rewrites the aria values; `false` changes nothing and the panel stays. |
| Restore | `restore: "handle"` and a pane closed, in place of Close | `"Restore left pane"`, by the closed pane's side | What Enter does on a closed pane. The panel stays open with Close in its place, and focus that was on Restore moves to a Move button. |
| Reset | `onReset` given | `"Reset divider"` | What a double-click does, then closes the panel. |

- The panel stays open across the Move and Restore presses, so repeated taps walk the size, and a button they replace never takes focus with it. It closes on Escape, on a press outside it or on the handle, when a pane closes, on Reset, at `cancel()` and at abort. A click on the handle while it is open closes it at the press and opens it again at the new point.
- Opening it moves no focus, so a terminal or a field beside the handle keeps its caret and its on-screen keyboard. A close with focus outside the panel moves no focus. A close with focus inside it, whatever closes it, gives focus to the handle first, so neither the platform nor the popover gives it back to what had it at the opening: a Close button does so before `onCollapse` runs, so a host that moves focus as a pane closes finds it on the handle. A refused Close gives focus back to its button. Its buttons are native: Tab and Shift+Tab move between them, and Enter or Space presses one.
- The panel's listeners and its place, kept 8px inside the view, use the handle's own document and window, so a handle in a frame opens its panel in that frame.
- `words` renames every button, in the host's language: `move(toward)`, `close(pane)` and `restore(pane)` get the side on screen, `"left"`, `"right"`, `"top"` or `"bottom"`, and `reset` is the Reset button's name.

## What the app writes

- The panes' sizes, in its own stylesheet, from `onMove` and `onRevert`, and the stored size, from `onCommit`. A host whose own follow-up work is heavier than a paint, such as a terminal's resize, throttles it in `onMove`.
- `span`, the panes' shared length, such as a row's width less the line the handle takes, and `collapse.restore` where a pane can close: `"host"` with its own control to reopen it when a close takes the handle out of the layout, `"handle"` otherwise.
- `splitter.cancel()` when it must end a gesture, such as closing a split under the pointer, in place of aborting the splitter and enhancing the handle again.
- The step panel's look, from ui's stylesheet or the host's own `.cp-splitter-panel` rules, and its `words` in a language other than English.
- A page that lists ui's files one by one lists the module's imports with it: `core/lifetime`, `core/press/slop`, `core/realm`, `foundations/icons/glyph`, `foundations/icons/icons`, `overlays/anchor` and `overlays/popup`.
