# disclosure

A section that opens and shuts is a native `<details>`, and sections that share a `name` open one at a time, as the browser groups them. It needs no script: the stylesheet glides it open and shut. The [navigation guide](../guide/navigation.md) says when to use it.

```html
<details name="settings">
  <summary>Sources</summary>
  …
</details>
```

- What it opens glides its height from nothing to its own on the medium length and the ease-out curve, with no overshoot, and back. It stays drawn until the glide ends, then the browser hides it, so find in page still opens a shut section. The glide ends on the height the shut section keeps, its summary, padding and border, so nothing moves once it ends.
- An app regroups sections at run time by writing their `name`, or an empty one to let each open on its own. Opening one shuts the open one in its group.
- Firefox 159 has no `interpolate-size`, so a section opens and shuts at once there. WebKit 27.2 glides one open and shuts it at once ([design.md](../design.md#engine-workarounds)).
- Under reduced motion the height changes at once.

## The look

A `<details>` takes one look in one of two forms, with one chevron that the stylesheet draws pointing down and turns by the form. A summary holds its words, and a count or a chip where it needs one, never a chevron of its own. The chevron turns as the section opens and turns back as it shuts.

- Inline: any `<details>` outside an accordion, with no class. The summary reads in the accent with the chevron before its words, pointing the way the words run, and turning down while it is open. The summary is as tall as the minimum press area, its words centred in it, so sections stacked one under another never share a press area, and its content starts 8px under it, indented to where the summary's words start, past the chevron. It suits one aside under a line of content, such as "What changed" under a timeline's event, "Show details" in a status block or a "Server" section of small figures.
- Boxed: the sections of an accordion, below, for a set of sections a person scans, such as seasons. A lone boxed section is an accordion of one, such as a conversation's reservations and followers folded above it.

```html
<p>Grabbed Arid's BD release.</p>
<details>
  <summary>What changed</summary>
  <p>Replaced the web release by Arid's BD remux.</p>
</details>
```

## Accordion

`.cp-accordion` draws sections in one outlined box with no fill, divided by lines, the chevron at the end of each summary. A summary holds its title, then an optional count and chip: the count is a quiet `.cp-badge` whose number carries its words for a screen reader in a `.cp-visually-hidden` span, such as "episodes". In a narrow box the count and the chip move under the title whole, so neither the title nor the chip breaks. The element after the summary is the section's content.

A section with its own menu is a `.cp-accordion-section` holding the `<details>` and a small quiet button that opens a [menu](../overlays/menu.md). The button sits beside the summary before the chevron, outside it, so opening the menu never opens or shuts the section, and the summary keeps the button's room free so a long title wraps short of it. One menu can serve every section's button.

```html
<div class="cp-accordion">
  <div class="cp-accordion-section">
    <details name="seasons" open>
      <summary>Season 1<span class="cp-badge" data-variant="quiet">28<span class="cp-visually-hidden"> episodes</span></span><span class="cp-chip" data-tone="success">On the best</span></summary>
      <div>28 episodes, BD remux, dual audio.</div>
    </details>
    <button class="cp-button" data-variant="quiet" data-size="sm" type="button" popovertarget="season-menu" aria-label="Season 1 actions"><span class="cp-icon" data-cp-icon="ellipsis" aria-hidden="true"></span></button>
  </div>
  <details name="seasons"><summary>Season 2</summary>…</details>
</div>
```
