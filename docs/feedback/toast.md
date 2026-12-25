# toast

`@cplieger/ui/toast`

Short notices in a stack at the window's inline-end corner. A passing toast leaves after 7 seconds, and a pointer or focus on the stack pauses its time. A danger toast, a toast with an action and a working toast stay until dismissed or updated. The [status guide](../guide/status.md) says when to use it.

```ts
import { toast } from "@cplieger/ui/toast";

toast({ kind: "success", title: "Saved", body: "The next check uses the new interval." });
toast({ title: "3 entries removed", actions: [{ label: "Undo", run: restore }] });

const check = toast({ title: "Checking 412 entries…", busy: true });
check.update({ kind: "success", title: "Check finished" });
```

| Option | Default | What it does |
| --- | --- | --- |
| `kind` | `"info"` | `"success"`, `"warning"` or `"danger"`, which picks the glyph, a `.cp-icon` span the [icon list](../foundations/icons.md) draws, and the tone. A danger toast leads with `circle-x`, as every danger does, and is said assertively. |
| `title`, `body` | | The words, the title in medium weight. |
| `actions` | none | Buttons, each `{ label, run, keep }`. An action closes the toast unless `keep`. |
| `sticky` | true for a danger toast or with an action | Stays until dismissed. |
| `life` | `7000` | How long a passing toast stays, in ms. |
| `busy` | false | Work in progress: a loader at the glyph's size (`data-size="ui"`) instead of the glyph, kept until `update`. |
| `subject` | none | What the toast is about. A raise with the subject of an open toast updates that toast in place and returns its handle; once it is leaving, the raise shows a new one. |

- `toast()` returns `{ dismiss, update }`. `update` takes the same options and changes the toast in place: a working toast that counts keeps its loader turning, words it leaves unchanged keep a selection in them, and buttons with the same labels stay where they are, so focus on one survives, while their `run` and `keep` take the new values.
- Focus on a button an update moves along the row stays on the button with its label and occurrence. Focus on a button an update removes or relabels moves to the button in its place, else to Dismiss. An update to a toast that is leaving, dismissed or pushed out does nothing.
- A press anywhere on a toast but its buttons dismisses it, and a finger can swipe it away. It leaves by sliding out and fading, then its row closes so the toasts above settle. Under reduced motion it only fades.
- Four show at once. The oldest passing one makes room, or the oldest of all when every one stays.
- The stack is a popover, kept inside the topmost modal dialog while one is open, since the dialog makes the rest of the page inert. It carries its own `.cp` scope, so its glyphs draw on a page that adopted the language in one subtree. It takes the `data-theme` of the `.cp` subtree that holds focus when a toast is raised. With focus on the body, it takes the page's first `.cp` subtree with a `data-theme`.
- When a toast that holds focus leaves, focus moves to the first button of the toast below it, else of the one above, else back to the control it came from, else to the modal dialog the stack sits in, else to the page's `main`, which takes `tabindex="-1"` if it has none. Each is tried in turn until one takes focus, so a control behind a modal dialog, or gone, is passed by. An action whose `run` moves focus elsewhere keeps it there. A leaving toast is inert while it slides out.
- Under a finger each toast button's target is at least 44 by 44 pixels: the actions by the tier's small control height, Dismiss by a target wider than its drawn square.
- A toast's title and body are said through [announce](announce.md) once it is in the page, politely, or assertively for a danger toast, and again when an update changes them. The toast itself is no live region, since one inserted already holding its words is missed by some browser and screen reader pairs. Toasts raised within 100ms of each other are said together, in turn.
- A working toast is said as it first shows and at its outcome, the update without `busy`, even in words already said. An update that keeps it working is not said, so its count is read on the toast itself. An update that makes it a danger toast is said.
- A toast holds the announcer from its first toast until the last has left and its words are written, however long modals keep moving them. So it is heard on a page that installed none, and the page's regions go once the page's own announcer and the toasts have both stopped.
- Each toast is its own source: its updates within the pause are read as its last words only. An update that makes it a danger toast takes its earlier words out of the polite pause.
