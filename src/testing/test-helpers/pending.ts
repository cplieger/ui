/** Classes a reference page in `docs/system/` uses before the stylesheet
 *  draws them, by page, each with the module that will. Only shrinks: the
 *  page test fails once a listed class is gone from its page, so the entry
 *  goes when its module lands. */
export const PENDING: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "parts.html": {
    parts: "layout/grid: a grid with a wider minimum column",
    wide: "layout/grid: an item across the whole row",
    "feed-frame": "data/feed: a bounded feed box with its foot pinned inside",
    "sheet-frame": "overlays/dialog: a sheet drawn in place, not opened",
  },
};
