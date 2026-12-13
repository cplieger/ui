import { q } from "./css.js";

/** One row of each popup, the first reached as its own keys would reach it. */
export function popupRows(build: (markup: string) => HTMLElement): HTMLElement[] {
  const el = build(
    '<div class="cp-menu" role="menu"><button class="cp-list-row" role="menuitem" type="button">Edit<kbd>E</kbd></button><button class="cp-list-row" role="menuitem" type="button">Report<span class="cp-badge" data-variant="quiet">suggested</span></button><button class="cp-list-row" role="menuitem" type="button" data-tone="danger">Remove</button></div>' +
      '<ul class="cp-listbox" role="listbox"><li class="cp-list-row" role="option" aria-selected="true">French<small>fr</small></li><li class="cp-list-row" role="option" aria-selected="false">German<small>de</small></li></ul>' +
      '<div class="cp-select-panel"><ul role="listbox"><li class="cp-list-row" role="option" aria-selected="false" data-cp-active><span class="cp-checkbox" aria-hidden="true"></span>Watch next</li><li class="cp-list-row" role="option" aria-selected="true"><span class="cp-checkbox" aria-hidden="true"></span>Rewatch</li></ul></div>' +
      '<div class="cp-palette"><ul role="listbox"><li class="cp-list-row" role="option" aria-selected="true"><span class="cp-icon" data-cp-icon="settings" aria-hidden="true"></span><span>Open settings</span><kbd>,</kbd></li><li class="cp-list-row" role="option" aria-selected="false"><span>Search</span></li></ul></div>',
  );
  q(el, '[role="menuitem"]').focus();
  return [
    ...el.querySelectorAll<HTMLElement>(
      ".cp-menu > :first-child, .cp-listbox > :first-child, .cp-select-panel li:first-child, .cp-palette li:first-child",
    ),
  ];
}

/** Every popup list as a page writes it, open: a menu with a label, a
 *  separator and a radio group; both shapes of a combobox's listbox, one
 *  with a filtered-out option; a select panel; a palette. */
export function popupLists(build: (markup: string) => HTMLElement) {
  const el = build(
    '<div class="cp-popover cp-menu" popover="manual" role="menu" aria-label="Actions"><div class="cp-list-heading" aria-hidden="true">Season</div>' +
      '<button class="cp-list-row" role="menuitem" type="button">Search for a release<kbd>S</kbd></button><button class="cp-list-row" role="menuitem" type="button">Refresh this season</button>' +
      '<hr><button class="cp-list-row" role="menuitem" type="button" data-tone="danger">Remove from the library…</button>' +
      '<div role="group" aria-label="Sort"><button class="cp-list-row" role="menuitemradio" type="button" aria-checked="true">Title</button><button class="cp-list-row" role="menuitemradio" type="button" aria-checked="false">Size</button></div></div>' +
      '<ul class="cp-popover cp-listbox" popover="manual" role="listbox" aria-label="Languages"><li class="cp-list-row" role="option" aria-selected="true">French<small>fr</small></li><li class="cp-list-row" role="option" hidden>German</li><li class="cp-list-row" role="option">Italian</li></ul>' +
      '<div class="cp-popover cp-listbox" popover="manual"><ul role="listbox" aria-label="Entries"><li class="cp-list-row" role="option">Frieren</li><li class="cp-list-row" role="option">Mushishi</li></ul><p class="cp-empty" hidden></p></div>' +
      '<div class="cp-popover cp-select-panel" data-variant="panel" popover="manual"><form><ul role="listbox" aria-label="Lists"><li class="cp-list-row" role="option" aria-selected="true">Watch next</li><li class="cp-list-row" role="option" aria-selected="false">Rewatch</li></ul></form></div>' +
      '<div class="cp-palette"><ul role="listbox" aria-label="Actions"><li class="cp-list-row" role="option" aria-selected="true"><span>Go to the library</span></li><li class="cp-list-row" role="option"><span>Open settings</span></li></ul></div>',
  );
  // Side by side, since the top layer would otherwise stack them.
  for (const [i, p] of el.querySelectorAll<HTMLElement>("[popover]").entries()) {
    p.style.transition = "none";
    p.style.insetBlockStart = "0";
    p.style.insetInlineStart = `${String(i * 300)}px`;
    p.showPopover();
  }
  const menu = q(el, ".cp-menu");
  const rows = (s: string) => [...el.querySelectorAll<HTMLElement>(`${s} [role="option"]`)];
  const [french, , italian] = rows("ul.cp-listbox");
  const [label, search, refresh, hr, remove, group] = [...menu.children] as HTMLElement[];
  const [title, size] = [...group!.children] as HTMLElement[];
  const ends = (s: string) => {
    const all = rows(s);
    return [all[0], all.at(-1)] as [HTMLElement, HTMLElement];
  };
  return {
    menu,
    listbox: q(el, "ul.cp-listbox"),
    // [what, box, first row, last row, the box's edge plus padding]: a
    // popover's 1px line and --cp-space-1, the palette list's
    // --cp-space-1, and none in a select panel's list.
    padding: [
      ["menu", menu, label, group, 5],
      ["combobox listbox", q(el, "ul.cp-listbox"), french, italian, 5],
      ["combobox popup", q(el, "div.cp-listbox"), ...ends("div.cp-listbox"), 5],
      [
        "select panel list",
        q(el, '.cp-select-panel [role="listbox"]'),
        ...ends(".cp-select-panel"),
        0,
      ],
      ["palette list", q(el, '.cp-palette [role="listbox"]'), ...ends(".cp-palette"), 4],
    ] as [string, HTMLElement, HTMLElement, HTMLElement, number][],
    // [what, upper, lower] for every pair of rows that sit one over the other.
    neighbours: [
      ["menu label, item", label, search],
      ["menu items", search, refresh],
      ["menu item, group", remove, group],
      ["menu radio items", title, size],
      ["combobox options around a hidden one", french, italian],
      ["combobox popup options", ...rows("div.cp-listbox")],
      ["select panel options", ...rows(".cp-select-panel")],
      ["palette options", ...rows(".cp-palette")],
    ] as [string, HTMLElement, HTMLElement][],
    separator: [refresh, hr, remove] as [HTMLElement, HTMLElement, HTMLElement],
    rows: [
      search,
      refresh,
      remove,
      title,
      size,
      french,
      italian,
      ...rows("div.cp-listbox"),
      ...rows(".cp-select-panel"),
      ...rows(".cp-palette"),
    ] as HTMLElement[],
  };
}
