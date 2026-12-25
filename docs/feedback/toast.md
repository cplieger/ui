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
| `subject` | none | What the toast is about. A raise with the subject of an open toast updates that toast in place and returns its handle, so one stays per subject. It is the browser notification's `tag`. |
| `once` | none | A key this page shows at most once. The page remembers its last 256 keys, whatever each raise showed, and a repeat raises nothing. Checked before `subject`. |
| `surface` | `"page"` | Where the toast may show, as [Away from the page](#away-from-the-page) lays out. |
| `here` | none | The person is on this subject's screen. Asked only while they are looking, and `true` raises nothing new. |
| `open` | none | The click target. The title becomes a `button.cp-toast-open` drawn as the title, and a press on it or on the toast's body, or a click on its browser notification, runs `open` and closes the toast. Without it, a press dismisses. |

- `toast()` returns `{ shown, dismiss, update }`. `shown` says where the toast showed: `"page"`, `"browser"`, or `"none"` when it was not raised (`once` repeated, or `here` true or a surface that had nowhere to show it while no toast of its subject was open), and then `dismiss` and `update` do nothing. `dismiss` and `update` reach a browser notification too. `update` takes the same options and changes the toast in place: a working toast that counts keeps its loader turning, words it leaves unchanged keep a selection in them, and buttons with the same labels stay where they are, so focus on one survives, while their `run` and `keep` take the new values.
- Focus on a button an update moves along the row stays on the button with its label and occurrence. Focus on a button an update removes or relabels moves to the button in its place, else to Dismiss. An update to a toast that is leaving, dismissed or pushed out does nothing.
- A press anywhere on a toast but its buttons dismisses it, or runs its `open` first, and a finger can swipe it away. It leaves by sliding out and fading, then its row closes so the toasts above settle. Under reduced motion it only fades.
- Four show at once. The oldest passing one makes room, or the oldest of all when every one stays.
- The stack is a popover, kept inside the topmost modal dialog while one is open, since the dialog makes the rest of the page inert. It carries its own `.cp` scope, so its glyphs draw on a page that adopted the language in one subtree. It takes the `data-theme` of the `.cp` subtree that holds focus when a toast is raised. With focus on the body, it takes the page's first `.cp` subtree with a `data-theme`.
- When a toast that holds focus leaves, focus moves to the first button of the toast below it, else of the one above, else back to the control it came from, else to the modal dialog the stack sits in, else to the page's `main`, which takes `tabindex="-1"` if it has none. Each is tried in turn until one takes focus, so a control behind a modal dialog, or gone, is passed by. An action whose `run` moves focus elsewhere keeps it there. A leaving toast is inert while it slides out.
- Under a finger each toast button's target is at least 44 by 44 pixels: the actions by the tier's small control height, Dismiss by a target wider than its drawn square.
- A toast's title and body are said through [announce](announce.md) once it is in the page, politely, or assertively for a danger toast, and again when an update changes them. The toast itself is no live region, since one inserted already holding its words is missed by some browser and screen reader pairs. Toasts raised within 100ms of each other are said together, in turn.
- A working toast is said as it first shows and at its outcome, the update without `busy`, even in words already said. An update that keeps it working is not said, so its count is read on the toast itself. An update that makes it a danger toast is said.
- A toast holds the announcer from its first toast until the last has left and its words are written, however long modals keep moving them. So it is heard on a page that installed none, and the page's regions go once the page's own announcer and the toasts have both stopped.
- Each toast is its own source: its updates within the pause are read as its last words only. An update that makes it a danger toast takes its earlier words out of the polite pause.

## Away from the page

A toast is for one person, and a person who is away from the page can get it as a browser notification, with the same words and the same click target. The person is looking while the page is focused and visible, unless `configureToasts` says otherwise. Every `surface` but `"browser-only"` shows the toast in the page to a person who is looking:

| `surface` | Person looking | Person away, a browser notification can show | Person away, it cannot |
| --- | --- | --- | --- |
| `"page"` | in the page | in the page | in the page |
| `"browser-or-page"` | in the page | browser notification | in the page, found on return |
| `"browser-or-nothing"` | in the page | browser notification | nothing |
| `"browser-only"` | nothing | browser notification | nothing |

```ts
import { toast } from "@cplieger/ui/toast";

toast({
  kind: "success",
  title: "Export finished",
  body: "412 entries are ready to download.",
  subject: "export",
  surface: "browser-or-page",
  open: () => location.assign("/exports"),
});
```

- A browser notification can show when the page holds the `Notification` permission, which [notifications](notifications.md) asks for. It cannot without the API, without the grant, or where the constructor throws or shows nothing.
- It shows through the page's service-worker registration when a worker controls the page, found with `navigator.serviceWorker.getRegistration()`, else through the `Notification` constructor. Chrome and Samsung Internet on Android throw from the constructor, and an iOS Home Screen app's constructor shows nothing, so there it shows through the registration the page has, a worker controlling it or not. When the registration does not show it, `shown` moves to what the table gives for "it cannot", and a `"browser-or-page"` toast then shows in the page.
- The words go to the Notification API alone and never enter the page, so a host can pass text it did not write.
- A replacement on the same subject shows again under the same `tag`, with `silent: true`, so it asks for no sound or vibration. A raise on a subject whose toast is on the other surface closes that one, so one stays. A raise that shows nowhere, such as a `"browser-only"` one while the person looks, still updates its subject's open toast where it is, and shows nothing new.
- Once the person closes a notification shown through the registration, a raise on its subject shows it again as new, not silent, and an `update` from its handle does nothing, as for a constructor notification the person closed.
- Safari ignores `tag` ([WebKit bug 258922](https://bugs.webkit.org/show_bug.cgi?id=258922)). Through the registration, a toast closes the notification it replaced, so one stays. Through the constructor, a repeat on a subject stacks a second banner there, since Chromium keys a notification by its tag: closing the replaced one after posting would close the repeat there, and closing it before posting would show the repeat as a new banner rather than a quiet replacement.
- Every notification a toast shows carries `data: { "cp-toast": { page, id, rev, subject } }`, the page's token, the toast's number, the count of times it was shown again, and its subject when it has one, which `closeToasts` and `toastClicked` read.
- A click on a constructor notification focuses the window, runs `open` and closes the toast. A click on a registration notification reaches the service worker, so a page with a worker calls `toastClicked` from [worker](../core/worker.md) first in its `notificationclick` handler.

## closeToasts

`closeToasts(subjects)` takes a subject, or a function that answers for each subject, and closes every match: the page's toasts, their browser notifications, and the registration's other notifications whose marker subject or, without a marker, whose `tag` matches, such as the service worker's own push notifications. It resolves once those are closed, a matched toast's notification still on its way to showing included.

```ts
import { closeToasts } from "@cplieger/ui/toast";

await closeToasts("export");
await closeToasts((subject) => subject.startsWith("run:"));
```

## configureToasts

`configureToasts({ looking, icon })` sets the page's rule for when the person is looking and the browser notification's icon. Each call sets the whole configuration, and an option left out takes its default.

| Option | Default | What it does |
| --- | --- | --- |
| `looking` | `"focused"` | `"focused"`: the page is focused and visible. `"visible"`: the page is visible, as a terminal on a second screen is watched. A function: the host's own answer, asked at each raise; one that throws reads as away. |
| `icon` | none | The URL of the browser notification's icon, such as `"/icon-192.png"`. |
