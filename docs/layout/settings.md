# settings

`@cplieger/ui/settings`

`settings` draws the settings of an app from a list of its sections: the sections beside the open one, a search over all of them, and a mark at each one with unsaved changes.

```ts
import { settings } from "@cplieger/ui/settings";

const page = settings(host, {
  sections: [
    {
      name: "mail",
      label: "Mail",
      calls: { get: settingsMailGet, save: settingsMailSave, check: settingsMailSaveCheck },
      fields: [
        { name: "host", label: "Server", kind: "text", needed: true },
        { name: "port", label: "Port", kind: "number", min: 1, max: 65535 },
      ],
    },
    {
      name: "account",
      label: "Your account",
      terms: ["Password", "Passkeys"],
      open: async (box, { signal }) => {
        const { security } = await import("./security.js");
        security(box, signal);
      },
    },
  ],
  href: ({ section, item }) => `/settings/${section}${item === undefined ? "" : `?at=${encodeURIComponent(item)}`}`,
  signal: route.signal,
});
page.show({ section: "mail", item: "port" }); // what the address says
```

## Sections

- A section with `calls` and `fields` is a form, with the options of [section](../forms/form.md#a-section-of-the-settings). It is read when somebody opens it, and nothing else is to be written.
- A section with `open(box, { signal, waits, within })` is any part of a page. It is called when somebody opens the section for the first time, so an `import()` in it loads the code only then. When it rejects, the section says so with "Try again", and the error goes to the page's `error` event. `waits(3)` says how many changes wait in it, for the mark beside its name. Asking before they are lost is the part's own, as a form does: give a [form](../forms/form.md) in it `onChange: waits` and `within`. `signal` ends with the settings, and when `open` fails.
- What `open` returns, or resolves with, may have `point(item)`, which goes to what the search or an address names, and `changed()`, for when it was saved elsewhere.
- A section that was opened stays while the settings do. What is typed there is kept while another one is open.
- `group` puts a section under a heading, with those beside it that have the same. Leave out a section that the person may not see.

## Places

- `href(to)` gives the address of a place, `{ section, item }`. Every section and everything that is found is then a link, for the app's router to follow without loading the page anew. Leave `href` out in an app without such a router. The app calls `show` with what the address says. A link to another section asks nothing about unsaved changes, and a link out of the settings asks once.
- `go(to)` is told of a press instead of the link being followed. A press with Ctrl, Shift, Alt or Meta, or with another button, stays the link's.
- With neither, a press opens the section at once.
- `show({ section, item })` opens a section, the first one without a name. `item` is a field's name or one of the section's `terms`: the field gets the focus and lights up for a moment, as soon as it is read. When no section has the name, the first one opens and the page says that the other is not there any more.
- When a person opens a section, its heading gets the focus. When the page comes up with one, the focus stays where it is.
- `changed(name)` reads a section again that was saved elsewhere, or by an import. What is typed stays.
- `waiting()` answers how many changes wait in all sections, before an app draws the settings anew.

## Search

The line above the sections finds a section by its label, its group and its `terms`, and a field by its label, its `help` and `note`, its choices and the fields in its rows. What begins with the words comes first, then what holds them. Enter takes the first, and Escape gives the sections back. Nothing is asked of the server.

## A small box

The page measures the box it stands in. Under 48rem the sections fold up under the name of the open one. With one section there is nothing to choose, so the page shows it alone, without the sections and the search.

`words` replaces any word the page says by itself, and `signal` ends the page with everything in it.

## Markup by hand

The script of a settings page, as the [layouts guide](../guide/layouts.md#settings) describes it. It paints what the form's unsaved-changes guard reports: the save bar and its count, a dot on each category that holds a change, and a category select for a narrow screen. On a page of sections it also marks the category in view.

```html
<div class="cp-settings">
  <nav class="cp-settings-nav" aria-label="Settings">
    <ul class="cp-list" role="list" data-surface="plain" data-divider="none" data-density="control">
      <li><a class="cp-list-row" href="/settings/connections" aria-current="page"><span class="cp-cell-stack">Connections</span></a></li>
      <li><a class="cp-list-row" href="/settings/checks"><span class="cp-cell-stack">Checks</span></a></li>
    </ul>
  </nav>
  <form class="cp-stack" method="dialog" novalidate>
    <h2>Connections</h2>
    <section class="cp-stack" aria-labelledby="sonarr-h">
      <h3 id="sonarr-h">Sonarr</h3>
      <div class="cp-panel">…</div>
    </section>
    <div class="cp-savebar" role="group" aria-label="Unsaved changes" hidden>
      <span data-part="count"></span>
      <button class="cp-button" type="reset">Discard</button>
      <button class="cp-button" data-variant="primary" type="submit">Save changes</button>
    </div>
  </form>
</div>
```

An app links each category to its address, `/settings/<category>`, as [App conventions](../app-conventions.md#screen-paths) says, and marks the open one `aria-current="page"`: every field of the form is then that category's. Opening `/settings` opens the first category the app has. The script also drives a page of sections whose links are fragments, such as `#connections`, and marks the section in view there. The gallery uses that page, but an app's categories are addresses.

### Script

```ts
import { guardChanges } from "@cplieger/ui/form";
import { enhanceSettings } from "@cplieger/ui/settings";

const settings = enhanceSettings(form, { signal: page.signal });
const guard = guardChanges(form, {
  onChange: settings.paint,
  within: (to) => to.pathname === "/settings" || to.pathname.startsWith("/settings/"),
  signal: page.signal,
});
settings.paint(guard.changes());
```

The guard from [form](../forms/form.md) decides what waits: a field whose value differs from its default. `enhanceSettings` only paints it, so give its `paint` to the guard as `onChange` and call it once with what waits when the page opens. Save changes runs through [confirm](../buttons/confirm.md), and after the save's answer the app calls `guard.saved(values)`, so the values saved become the defaults that Discard, the count and the dots read from.

| Option | Default | What it does |
| --- | --- | --- |
| `nav` | the `.cp-settings-nav` of the form's `.cp-settings` | The categories: a `.cp-list` of `a.cp-list-row` links. Without one, `enhanceSettings` throws a `TypeError`. |
| `bar` | the form's `.cp-savebar` | The bar, with its count in `[data-part="count"]`. |
| `words` | below | The words it writes. |
| `signal` | none | Aborting it removes the select, the dots it wrote, the bar's height and its listeners. |

- The bar is a `div` with `role="group"` and its `aria-label`, a named group and not a landmark, so a page of several forms adds no region per form. It is `hidden` while nothing waits, and its count reads "1 unsaved change" or "3 unsaved changes". While a button in the bar plays its busy and done words, the bar stays with its last count, and it is painted again once the button is back at rest, so a save that leaves nothing waiting hides it then. When the bar hides while one of its buttons holds focus, focus moves to the first field that waited, else the form's first control. While the bar shows, a field that focus or a link scrolls into view stops with its focus ring above the bar: the script gives the form the bar's height as `--cp-savebar-size`, which grows when the bar wraps on a phone.
- A category with a change holds a `.cp-dot` in its row's `[data-part="end"]`, with ", unsaved changes" for a screen reader. It makes the end part when the row has none and removes it again when it empties. A dot painted as the page opens stands still, and one added later pops in.
- Below 48rem the stylesheet hides the links and shows a select labelled "Category", which the script appends to the nav, one option per link, the open category chosen. A changed category's option reads "Checks, unsaved changes", since an option holds only text. Choosing an option presses its link, so the router, the jump to the section and the guard's question treat it as the link, and a choice the page refused shows the open category again. A choice made with the arrow or letter keys of a closed select waits for Enter, and Escape or leaving the select puts the open category back, so the keys never move the page under the person. A choice made in the select's open picker moves at once. The jump a choice makes glides to its section, or jumps under `prefers-reduced-motion: reduce`, whatever `scroll-behavior` the page sets.
- On a page of sections, the first section in the band from 20% to 40% of the window gives its link `aria-current="location"`. A pressed link is current at once (a press with Ctrl, Meta, Shift or Alt, or another button, opens it elsewhere and leaves the current one) and stays current until the page scrolls after the press's own jump to its section, or stops that jump short of it, by any means: a wheel, a touch drag, the scrollbar or a key. So a last section too short to reach the band still reads as open, and keys a field or a widget takes, or a scroll inside a box, keep it so. A scroller inside a closed shadow root is out of the script's reach, so settings slotted into one keep a pressed link current until a scroller the page can see moves. `aria-current="page"` is the app's, and the script never writes it: while a link carries it, the app's router shows one section at a time and says which is open, so the script marks no section in view.
- `update()` reads the categories again, after the app added, removed or renamed one. A pressed category stays current on the new link with the same address, and when no link has that address any more, the section in view is marked.
- Without script, the categories stay a row of links that scrolls sideways below 48rem.

| Word | Default |
| --- | --- |
| `count(n)` | "1 unsaved change", "3 unsaved changes" |
| `unsaved` | ", unsaved changes" |
| `marked(name)` | "{name}, unsaved changes" |
| `category` | "Category" |

A form that the settings saved elsewhere while the person edited shows a warning `.cp-notice` whose button, "Load the latest and keep my changes", calls `guard.rebase(fresh)`, as [form](../forms/form.md) describes.
