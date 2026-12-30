# Text

How words, numbers and text from outside the app show on screen. [format](../core/format.md) writes dates, numbers, sizes and durations in the page's language, [relative-time](../data/relative-time.md) keeps a time's words current, [markdown](../content/markdown.md) renders text someone else wrote and [highlight](../content/highlight.md) colours code. The [inventory](inventory.md#text) lists the text classes.

## Language and direction

The interface may ship in one language and still show titles, names and file names in any script.

- Set `lang` on `<html>`, and `lang` on an element whose text is known to be in another language, such as a Japanese title.
- Wrap text from outside the app, such as a title or a release name, in `<bdi>` or give its element `dir="auto"`, so a right-to-left name cannot reorder the text around it.
- Write dates, times, numbers, sizes and durations with [format](../core/format.md), which writes them through `Intl` in the page's language.
- The stylesheet uses logical properties throughout, so it mirrors under `dir="rtl"`. Write app CSS with `inline` and `block` properties the same way. Icons that point along the text mirror on their own.
- Test a screen with long words and with a right-to-left title in a table cell, and test one whole screen under `dir="rtl"` at compact and expanded widths, with its sheet open.

## Words on screen

- Sentence case everywhere, buttons included.
- A button is a verb and its object, such as "Save changes" or "Find subtitles". An action keeps its name through the flow, so "Publish" leads to "Published".
- A menu item that asks for more input, and a label for work in progress, end with an ellipsis, such as "Rename…" and "Saving…".
- Numbers are numerals with a non-breaking space before their unit, such as 31.4 GB and 3 of 8.
- Errors name the problem and the way out. Empty states name what belongs there.
- Help text is a last resort. A clear label and a sensible default come first.
- No sentence on a page explains the page. A control explains itself by its tooltip, and a text, a figure or a heading by an [info glyph](../overlays/tooltip.md) beside it. What one has to know before pressing stays in sight, such as "This cannot be undone."
- Never invent a number, a quote or a logo on a screen. An absent fact stays absent.
