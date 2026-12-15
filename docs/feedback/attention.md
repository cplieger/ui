# attention

`@cplieger/ui/attention`

Shows outside the page how many things want the person: a count first in the tab's title, the installed app's badge, and a variant of the tab icon. The host feeds it one count, such as the header status's needs-you count in an app on `@cplieger/ui`, or a terminal's tab cues. The [status guide](../guide/status.md#notifications) says when it shows.

```ts
import { createAttention } from "@cplieger/ui/attention";

const attention = createAttention({ signal: page.signal });
attention.report({ count: 3, icon: null }); // "(3) Inbox", and a badge of 3
attention.report({ count: 0, icon: null }); // "Inbox", and no badge
```

Make one per page: two would each write the title, the badge and the icons.

| Option | Default | What it does |
| --- | --- | --- |
| `title` | the mark first on the title the page had at this call | Gets the mark, such as `"(3) "`, or `""` at 0, each time it changes. A host that owns `document.title`, such as a terminal that names the running program, passes its own writer and composes the mark itself. |
| `icon` | none, so no link is written | Maps a variant and a tab icon link's original href to the variant's href, or `null` to keep that link's original. |
| `signal` | none | Its abort restores the title and the icons and clears the badge. |

`createAttention(options)` returns `{ report, resync }`:

- `report({ count, icon })` shows `count` and the icon variant `icon`, or the original icons for `null`.
- `resync()` writes the reported count to the badge again, for a host that knows the OS dropped it, such as after its own push handler ran.

## The three surfaces

- **The title.** The mark, `"(N) "`, goes first, since a tab strip cuts a title to its first few characters, and it is written only when the count changes. Without `title`, the title the page had when `createAttention` ran is the one the mark goes before, so a page that changes its title later passes its own `title`.
- **The badge.** The installed app's icon badge, drawn by the OS through the [Badging API](https://developer.mozilla.org/en-US/docs/Web/API/Badging_API). Where the API is absent, nothing is written. The badge is always a number: `setAppBadge(n)` above 0, and at 0 `clearAppBadge()`, or `setAppBadge(0)` where clear is absent, since iOS draws nothing for a bare `setAppBadge()`. Reports within one task write it once. An OS can drop a write without refusing it, so the badge is written again on `pageshow`, on the window's `focus`, on a return to visible and on `resync()`. A refused or throwing write is an OS that draws no badge, and is dropped.
- **The tab icon.** With `icon`, each `link[rel~="icon"]` in the page when `createAttention` ran takes `icon(variant, href)` from its original href, so a second variant replaces the first. A link whose mapping returns `null` keeps its original, and `report` with `icon: null` puts every original back. An `apple-touch-icon` is never written: it is the home screen's icon, and its rel holds no `icon` token. A link's href is set only when it changes, since some browsers fetch an icon again on each write.

A throw from `title` or `icon` is reported to the page as an uncaught error, and the other surfaces are still written.

## The page's lifecycle

- `pagehide` puts the title and the icons back, since a browser keeps one icon per address, and leaves the badge, which counts for the whole app, not for this page. `pageshow` paints them again.
- The signal's abort puts the title and the icons back and clears the badge, if a count was reported. Under a signal already aborted, `createAttention` writes nothing.

## Mapping the icon

ui rewrites no file name, so an app's mapping says where its variants are. A webbundle app passes no `icon`: webbundle serves its tab icons as `assets/icon-any-<hash>.svg` and `assets/icon-any-32-<hash>.png` and no variant of them, so its tab shows the count in the title and the badge alone until webbundle serves variant icons.

An app that serves its variants beside `favicon` files, such as `/favicon-32x32.png` and `/favicon-unread-32x32.png`, maps each link by its name, and keeps any other link's original:

```ts
const attention = createAttention({
  icon: (variant, href) => {
    const next = href.replace(/(^|\/)favicon(?=[-.])/, `$1favicon-${variant}`);
    return next === href ? null : next;
  },
  signal: page.signal,
});
attention.report({ count: 2, icon: "unread" });
```
