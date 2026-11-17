# roving-focus

`@cplieger/ui/roving-focus`

One Tab stop for a group of controls, such as a toolbar or a row of chips. Tab enters the group at the item last used, and the arrow keys, Home and End move among its items.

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
| `signal` | none | Aborting it removes the listeners and the items' `tabindex`. |

- The inline arrows run the other way in a right-to-left group. Disabled and hidden items are skipped.
- A press or a focus that reaches an item, or a control in an item's row such as the row's checkbox, makes that row's item the one Tab returns to. A press that moves no focus, as macOS Safari's press on a checkbox or a link does, focuses that row's item, so `move()` steps from the row in every engine; focus a press or the row's own click handler moved stays where it went.
- `move(1)` and `move(-1)` move focus as the arrows do, so a page's `j` and `k` keys ([shortcuts](../overlays/shortcuts.md)) move between a list's rows by the same rule. From a control in an item's row they move from that row's item; from outside the group they focus the item Tab would enter at. `current()` is the item Tab returns to, so after a focus on a row's checkbox it names that row, the one a page's `x` key selects.
