# The look of an app

Where a page part stands inside an app that has a look of its own, the app gives it that look here. Two apps that show the same settings then share the page, and each keeps its colours, its type and its corners.

The part stands in an element with `class="cp"`. The app sets the names below on `:root`, after the stylesheet. What opens over the page, such as a menu or a question, then has the same look:

```css
@import "@cplieger/ui/css/system";

:root {
  --cp-accent-h: 250;
  --cp-accent-c: 0.15;
  --cp-surface-page: var(--panel);
  --cp-ink: var(--text);
  --cp-accent: var(--blue);
  --cp-font-body: var(--font-sans);
  --cp-radius-control: 0.5rem;
  --cp-look-row: 2.75rem;
}
```

Begin with the two seeds of the accent and of the greys. Every colour is computed from them, the washes and the coloured words too, for the light and the dark theme and for a person who asks for more contrast. Then set a name of the table where your app has an exact value. Such a value is the same in every theme, unless it is a `light-dark()` or a variable of your own that changes with the theme. Set on one element in place of `:root`, a name holds in there alone.

An app whose whole page is built with this library sets the [seeds](../design-colour.md#seeds) and nothing here.

These names stay. A name is removed or renamed only as an announced break, and a test sets each one to another value and sees it arrive.

| Name | What it is |
| --- | --- |
| `--cp-accent-h`, `--cp-accent-c` | the accent's hue and chroma, only on `:root` |
| `--cp-neutral-h`, `--cp-neutral-c` | the same for the greys, only on `:root` |
| `--cp-surface-page` | the ground the part stands on |
| `--cp-surface-raised` | the ground of a field and of what lies a step above the page |
| `--cp-surface-overlay` | the ground of a menu and a dialog |
| `--cp-ink` | words |
| `--cp-ink-muted` | words that matter less, such as a help line. Those of a closed control are drawn from it |
| `--cp-line` | the line between two rows and around a list |
| `--cp-border-strong` | the edge of a field, a box to tick and a switch |
| `--cp-fill` | the ground of a plain button |
| `--cp-accent` | a switch that is on, a bar that fills and the focus ring |
| `--cp-accent-fill` | the ground under words: the main button, a tick, a count. Its words and its colour under a mouse are drawn from it |
| `--cp-accent-ink` | coloured words, such as a link |
| `--cp-selected` | the ground of what is selected |
| `--cp-font-body` | the font of all words |
| `--cp-font-mono` | the font of a hash, a path or a version |
| `--cp-text-xs`, `--cp-text-sm` | the size of a help line and of all other words |
| `--cp-text-md`, `--cp-text-lg` | the size of a small heading and of a section's |
| `--cp-leading-ui` | the line height |
| `--cp-radius-control` | the corners of a button and a field |
| `--cp-radius-surface` | the corners of a list and a panel |
| `--cp-radius-overlay` | the corners of a menu's box and a dialog |
| `--cp-radius-chip` | the corners of a state, such as "Failed" |
| `--cp-look-control`, `--cp-look-control-sm` | the height of a button and a field, and of a small one, under a mouse. Under a finger both are 44px |
| `--cp-look-row` | the height of a list's row. Under a finger it is 44px at least |
| `--cp-look-row-pad`, `--cp-look-row-inset` | the space above and below a row's words, and beside them |
| `--cp-look-list-surface` | the ground of a list in a box. Without it the list has the raised surface on the page, and none inside another surface |
| `--cp-look-title-font` | the font of the names in a list, such as the mono for tools |

The names with `look` have no value of their own: without one, the part is drawn as everywhere else.
