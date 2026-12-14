# Navigation

How a person moves between screens and views, and what the address holds. Each element's page holds its markup and API: [tabs](../navigation/tabs.md), [disclosure](../navigation/disclosure.md), [wordmark](../navigation/wordmark.md), [pill](../core/pill.md), [roving-focus](../core/roving-focus.md) and [radio-focus](../core/radio-focus.md). Which region of a screen holds what is in the [layouts guide](layouts.md#which-region-holds-what), and the [inventory](inventory.md#navigation) lists the classes.

## Navigation and the URL

- The URL is the state. Filters, sort, search, the open tab, the page of a list and an open sheet each live in the path or the query, so a link, a refresh and Back reopen the same view.
- A navigation pushes a history entry, and a change while typing replaces the current one, so Back does not walk through every keystroke.
- Back and Forward restore the view, its scroll position and the focus they left.
- A [list-detail](../layout/list-detail.md)'s open entry is in the address at every width, as its path or its fragment, such as `/messages/42` or `#c-internal`. A load on it opens that entry, docked or in its sheet, and its row is current once the list has it. An entry pressed or linked to while none is shown adds a history entry. One pressed or linked to while another is shown replaces the current entry, since the detail is one panel whose content changes, so Back from it returns to what was there before the detail opened. Close, Escape and a press outside leave the entry: one Back when the entry before it showed the list, otherwise a navigation to the list's address, never a jump over several entries. A press on the entry already open only moves focus to its heading. A route that keeps its own state in `history.state`, such as an entry's scroll, adds its keys beside the app's others, never replacing the object.
- A route change moves focus to the new screen's `<h1>` and sets `<title>` to the screen's name.
- A link to something that is gone, or a query value the app does not know, opens the nearest valid view with a notice that says what was dropped.
- A destination is a link (`<a href>`), so a middle click, a new tab and a copied address all work. A button is for an action on this screen.
- A link that leaves the app, to another service or site, carries `rel="external"` and says where it goes in its words, such as "AniList" with ", opens AniList" in a `.cp-visually-hidden` span. As a pill, an `a.cp-filter-chip`, the stylesheet then draws the external mark in place of the chevron.
- A destination that shows only its icon, from 40rem to 60rem, keeps its word as its accessible name through `.cp-nav-label`, which the stylesheet hides from sight only, and a tooltip with the same word. Under 40rem the header's destinations move to a bar at the window's foot, each an icon over its word.
- The header holds four destinations at most, so each keeps its word on one line in the bar under 40rem. Others go in a menu or on a screen of their own.
- The current destination carries `aria-current="page"`, or `"true"` when the screen sits inside it, as an item sits inside its library.
- A screen opens with its `.cp-crumbs`, then a `.cp-heading-row` holding the `<h1>` with its `.cp-meta` line of facts under it, and the screen's `.cp-toolbar` at its end.

**The product's own links.** What the product is, rather than what the screen shows, has one place on every screen: the about line, a `.cp-meta` marked `data-part="about"`. In the app frame it is the status line's last part, which the stylesheet sets at the line's end, and on a gate page it is the one line under the panel, centred. It holds the version first, then the links to the source repository, the licence and the docs, each a link that leaves the app as above. The links keep the line's muted ink until a pointer or the keyboard reaches them, then take the accent, and each keeps the hit area's height.

```html
<footer class="cp-status">
  <span>Data as of <time datetime="2026-11-14T14:02">14:02</time></span>
  <span class="cp-meta" data-part="about">
    <span>Version 3.0.0</span>
    <a href="https://github.com/example/release-tracker" rel="external">Source<span class="cp-visually-hidden">, opens GitHub</span></a>
    <a href="https://github.com/example/release-tracker/blob/main/LICENSE" rel="external">Licence<span class="cp-visually-hidden">, opens GitHub</span></a>
  </span>
</footer>
```

**A page that does not exist.** An address that matches no route opens the not-found page: the app's frame with a `.cp-empty` marked `data-variant="page"` in `.cp-main`. It holds the `telescope` glyph, an `<h1>` that says the page does not exist, one sentence on why the address may be wrong, and a link to the app's start page. The stylesheet draws the glyph with no script. An address that matches a route but names an item the app does not hold, such as an entry the server answers it does not know, is not this page: it stays that item's screen, with its breadcrumbs, and shows a plain `.cp-empty` where the item would be, which says the item is not there, such as "This entry is not in your library", and links to the list it belongs to.

```html
<main class="cp-main" id="main" tabindex="-1">
  <section class="cp-empty" data-variant="page" aria-labelledby="not-found-title">
    <span class="cp-icon" data-cp-icon="telescope" aria-hidden="true"></span>
    <h1 id="not-found-title" tabindex="-1">This page does not exist</h1>
    <p>The address may be old, or the item was removed.</p>
    <a class="cp-button" data-variant="primary" href="/">Go to the start</a>
  </section>
</main>
```

## Tabs

Tabs follow the WAI-ARIA tabs pattern:

1. The `.cp-tabs` container is `role="tablist"` with an `aria-label`. Each `.cp-tab` is `role="tab"` with an `id`, `aria-controls` naming its panel, and `aria-selected`. Each panel is `role="tabpanel"` with `aria-labelledby` naming its tab, and the panels of the other tabs are `hidden`.
2. The tablist is one Tab stop, the selected tab. [tabs](../navigation/tabs.md) moves focus between tabs with the arrow keys, Home and End, and slides the pill under the selected one.
3. Moving focus selects the tab when its panel is already loaded. When a panel loads on demand, Enter or Space selects it instead.
4. The selected tab is in the URL.
5. When each tab is its own address, the tabs are links in a `<nav class="cp-tabs">` with an `aria-label`, and the current one carries `aria-current="page"`. They look like the tabs above and need no script.

Tabs and the segmented control share one look, the sliding pill, and differ in what they do. Tabs switch the view: the panel or the page under them changes and the choice is a place, in the URL. A `.cp-segmented` sets a value, such as the theme or a chart's range, and is a field of its form. A list's List and Grid view is a value of the list, so it is a `.cp-segmented` with `data-variant="icons"`.
