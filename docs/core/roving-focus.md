# roving-focus

`@cplieger/ui/roving-focus`

One Tab stop for a group of controls, such as a toolbar or a row of chips. Tab enters the group at the item last used, and the arrow keys, Home and End move among its items. The [navigation guide](../guide/navigation.md) says when to use it.

```ts
import { enhanceRovingFocus } from "@cplieger/ui/roving-focus";

enhanceRovingFocus(toolbar, { signal: page.signal });
const rows = enhanceRovingFocus(list, { items: "a", orientation: "vertical" });
rows.move(1); // the next row, as the page's j key does
rows.current(); // the row Tab enters at
```

| Option | Default | What it does |
| --- | --- | --- |
| `items` | buttons, links and `[role="option"]` | The items, matched at each key, so items added later need no call. |
| `orientation` | `"horizontal"` | `"vertical"` for the up and down arrows, or `"both"`. |
| `wrap` | `true` | From the last item an arrow goes back to the first. |
| `signal` | none | Aborting it removes the listeners, puts back the `tabindex` each item was served with and removes the ones it wrote. |

- A second call on the same group replaces the first.
- The inline arrows run the other way in a right-to-left group. Disabled and hidden items are skipped.
- A key with Alt, Ctrl, Meta or Shift held is left to the browser, such as Alt+Left for Back, and so is an arrow with nowhere to go, such as Down on the last item of a group that does not wrap, so the page scrolls as it would without the group. Home and End are always kept from the browser, even on the item they go to, so the page never scrolls under them.
- A press or a focus that reaches an item, or a control in an item's row such as the row's checkbox, makes that row's item the one Tab returns to. A press that moves no focus, as macOS Safari's press on a checkbox or a link does, focuses that row's item without scrolling, so `move()` steps from the row in every engine and a group that scrolls to its pressed item, as a tab strip glides, does so itself. Focus that a press or the row's own click handler moved stays where it went, and a move to another row's item makes that item the one Tab returns to.
- An item added later, such as a list's next page or a row that comes back after a filter, takes no Tab stop of its own, and when the item that held the stop leaves, the first item takes it. So a list of links whose rows come and go stays one Tab stop.
- `move(1)` and `move(-1)` move focus as the arrows do, so a page's `j` and `k` keys ([shortcuts](../overlays/shortcuts.md)) move between a list's rows by the same rule. From a control in an item's row they move from that row's item. From outside the group they focus the item Tab would enter at. `current()` is the item Tab returns to, so after a focus on a row's checkbox it names that row, the one a page's `x` key selects.
