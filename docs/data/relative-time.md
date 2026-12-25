# relative-time

`@cplieger/ui/relative-time`

A `<time>` that says how long ago its moment was, or how far ahead it is, in the locale's fewest words, such as "3m ago", and keeps itself current. The exact time stays beside the words: a screen reader hears it, and a mouse sees it on hover through the [tooltip](../overlays/tooltip.md). The [text guide](../guide/text.md) says when to use it.

```html
<time datetime="2026-11-11T14:02:00Z">14:02</time>
```

```ts
import { enhanceRelativeTime } from "@cplieger/ui/relative-time";

enhanceRelativeTime(time, { signal: page.signal }); // "4m ago"
enhanceRelativeTime(inSentence, { style: "long", signal: page.signal }); // "4 minutes ago"
```

## API

- `enhanceRelativeTime(time, opts?)` reads the time's `datetime` and replaces its content with the words, then a visually hidden span holding the exact time, and sets `data-cp-tip` to the same exact time. It throws a `TypeError` when `datetime` does not parse.
- `RelativeTimeOptions` = `{ style?, locale?, signal? }`. `signal` stops keeping the time current, and its words stay as they last read. A second call on the same time replaces the first.
- `style` is `"narrow"` by default, "3m ago", "5h ago", "2d ago", so a time in a row or a list's end takes little width. A time read inside a sentence, such as "Last full check at 14:02, 6 minutes ago.", passes `"long"`. `"short"` sits between them. The names are `Intl.RelativeTimeFormat`'s.
- `locale` is a BCP 47 language tag. By default it is the `lang` of the time or its nearest ancestor, so a time writes in the language of the text around it. With no `lang` on the time or any ancestor, as for a time not yet in the page, it takes the page's `lang`. An empty `lang`, or one that is not a tag, means the browser's language.
- The words without a `<time>` are `relative(at, { now, style, locale })` from [format](../core/format.md).

## The words

| Age | `long` | `narrow` |
| --- | --- | --- |
| under a minute, either way | now | now |
| 4 minutes 29 seconds ago | 4 minutes ago | 4m ago |
| 25 minutes ahead | in 25 minutes | in 25m |
| 00:10 today, read at 23:50 | 24 hours ago | 24h ago |
| 18:00 the day before, read at 20:00 | 1 day ago | 1d ago |
| 3 weeks ago | 3 weeks ago | 3w ago |

- The words come from `Intl.RelativeTimeFormat`, so every locale reads its own. A no-break space binds the number to its unit, so "4 minutes" never breaks across a line. Every style always gives a number, "1 day ago" and never "yesterday", because a rounded count is not a claim about the calendar.
- Minutes and hours count the time passed. Days count dates in the page's time zone: a time reads in days once it is 23 and a half hours or more away and on another date. So a time from earlier today stays in hours, at most "24 hours ago", or 25 on the day the clock goes back, and a Monday morning read late on Sunday is "6 days ago". Weeks, months of 30 days and years of 365 days count those days.
- The unit is the largest that fits, each count rounded to the nearest whole one. The age is first counted in whole seconds, a half second rounding toward the future, so 23 hours 29 minutes 59.5 seconds ahead on the same date reads "in 24 hours", and the same age ago reads "23 hours ago". A unit takes over half a smaller unit before the smaller count would reach it. So a time 59 and a half minutes old reads "1 hour ago", never "60 minutes ago", one 7 dates back reads "1 week ago", and one 345 dates back "1 year ago", never "12 months ago".
- The words are [format](../core/format.md)'s `relative`, and the exact time is its `date(at, "datetime")`, the medium date and the short time joined by no-break spaces, in the same locale.
- The time carries `aria-live="off"`, which asks that its own rewrites not be said again when it sits inside a live region, such as a banner's "Last seen 40 minutes ago". The time is still read whole when its region changes. WebKit does not honour it: it still announces the region at each rewrite, as the [accessibility bar](../accessibility.md#where-ui-falls-short) records.

## Keeping current

- Every time `enhanceRelativeTime` keeps current shares one timer, set to the next moment any of their words change. A time reading "3 hours ago" next wakes the page half an hour later, one counted in days at the midnight its count changes, and a feed of fifty times sets one timer, not fifty.
- A page coming back into view brings every time up to date at once, since a hidden page's timers run late.
- A time out of the page is kept current too, so one put back reads the present. A time the page drops is collected with its element.
- The module does nothing when it is imported.
