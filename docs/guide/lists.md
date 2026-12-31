# Lists

Which element holds a set of things, and how it behaves. A list is a column of rows that each open or name one thing, values compared down a column belong in a table, and a conversation is a list of cards. [list](../data/list.md) draws a list or a table by itself, and follows every rule of this page. For markup of your own, each element's page holds its markup and API: [list-row](../data/list-row.md), [table](../data/table.md), [keyed-list](../data/keyed-list.md), [held-list](../data/held-list.md), [load-more](../data/load-more.md), [reorder](../data/reorder.md), [thread](../data/thread.md) and [active-filters](../data/active-filters.md). The [inventory](inventory.md#lists-and-tables) lists their classes.

## A list that draws itself

[list](../data/list.md) takes items and says how each is shown. It draws the rows or the table, the groups, the acts, the boxes with their bar, the first loading, a failure and the empty state, and it holds news back while a person reads. Use it for every list whose rows come from an API. Write the markup below where a page is not drawn by script, or where a row needs a shape that list does not have.

## The list

A list is a column of rows that each open or name one thing, such as conversations, people or files. Values compared down a column belong in a table.

```html
<ul class="cp-list" role="list" aria-label="Conversations">
  <li>
    <a class="cp-list-row" href="#c-feed" data-unread>
      <span class="cp-cell-stack">
        <span class="cp-truncate cp-mono" data-cut="start" dir="ltr" data-cp-tip="/workspace/ui/src/data/feed">/workspace/ui/src/data/feed</span>
        <small class="cp-truncate">@codex: The queue moves to you once the scroll fix merges.</small>
      </span>
      <span data-part="end">
        <time datetime="2026-11-11T09:40:00Z">09:40</time>
        <span class="cp-cluster">
          <span class="cp-meta"><span class="cp-icon" data-cp-icon="users" aria-hidden="true"></span>5<span class="cp-visually-hidden"> participants</span></span>
          <span class="cp-badge" data-variant="quiet">2<span class="cp-visually-hidden"> unread</span></span>
        </span>
      </span>
    </a>
  </li>
</ul>
```

1. A row is one target. When the whole row opens one thing, the row is the link (`a.cp-list-row`) or a button. Otherwise it is a `<div>` that holds at most a title link and, at its end, one worded action, a small plain button whose accessible name adds the row, such as "Download Frieren.S01E04.en.ass", or one ⋯ button that opens the row's menu of actions, named and tipped "More for Frieren". A row with one decision to press at once, such as Merge, and lesser ones holds that one as its `data-part="primary"` before the ⋯. Under 18rem of the list it goes and the ⋯ menu offers it first ([menu](../overlays/menu.md#a-rows-primary-beside-its-menu)).
2. The title and the line under it stay on one line each, cut with an ellipsis at the row's edge. Machine text, such as a path, is `.cp-mono`, and a path or name whose end tells it apart is cut at its start, `data-cut="start"`, so "…/tracker/web" keeps its leaf. A time is a `<time>` through [relative-time](../data/relative-time.md), which keeps its words current and gives the exact time on hover and to a screen reader.
3. An unread row carries `data-unread`, which sets its title in the heading weight, beside a quiet badge whose number has the word "unread" for a screen reader, so colour is never the only sign. The open row carries `aria-current="page"`, or `"true"` when the list sits inside the open view.
4. A list of many rows that the person moves through, such as conversations, is one Tab stop: [roving-focus](../core/roving-focus.md) moves between its rows with Up and Down, and Home and End go to its ends. A short set of links, such as a rail's filters, keeps each in Tab order.
5. While the list loads, it carries `aria-busy="true"` and holds skeleton rows (`data-skeleton`) in the rows' shape, each item `aria-hidden="true"`, as `skeletonListRow` and `skeletonRow` make them. Empty, it is a `.cp-empty` that names what belongs there and offers the action that fills it, such as "No conversations in the last 72 hours." with New message.
6. Rows that arrive while the person is in the list never push the rows they are reading. [held-list](../data/held-list.md) holds them behind a `.cp-list-pending` line above the list that says how many wait, and its Show puts them in and moves focus to the first. A list in insert mode, by default one whose new rows go at its end, lets them in at once: at the edge the reader is on they show, and away from it the reader's row stays still and the unseen rows are counted on the same line until the reader scrolls to them, its Show going to the newest. A row's own fields change at once through `patch()`, and a row the person acted on keeps its outcome and its place through a keyed list's pin.
7. A row the app could not refresh, in a list or a table, carries `data-kept`, muted, with a `clock`, the time it is from and the reason in place of its second line, such as "As of 03:00: Sonarr walk partial". `markKept()` in [list-row](../data/list-row.md) writes both, and a step track in the row goes grey with it. A count or a chart built from a read that was not whole takes the same clock line, worded from its read: the [frame](../data/frame.md#read-state) page covers a `.cp-figure`, and a chart writes its own.
8. A list whose rows change while it is read is keyed by [keyed-list](../data/keyed-list.md): each row keeps its element through a live update, a reorder moves the other rows around the focused one, the open row keeps `aria-current` wherever it moves, and the row at the top of the view stays where it was. A move says nothing of its own: the event that caused it is said once, such as the feed's "New message from @codex". A list too long to draw, such as a library of tens of thousands, is a `.cp-list[data-virtual]` or a table body that holds only the rows in view and the focused one, a page not loaded yet in skeleton rows. When a filter narrows it, the count of matches, "5 of 640 titles", is said once typing stops.
9. A list that pages ends in a `.cp-list-foot` with one button, such as "Show older", which [load-more](../data/load-more.md) drives: it adds the next page before the foot, moves focus to the first row it added and says how many came, and the foot goes once no page is left. A conversation's older messages come the same way, from the foot below its oldest message. "New since your last visit" is one `.cp-since` line in a list where the new rows start.
10. A list the person puts in order uses [reorder](../data/reorder.md): every item has Move up and Move down, so a drag is never the only way, the others slide aside and the new place is said.

## Tables

Rows are never interactive. A row's actions are buttons in its last cell, and a destination is a link in the title cell, beside its picture in a `.cp-title-cell`. The row that holds keyboard focus takes the fill a pointer gives a row, so a person tabbing through its actions sees which row they act on.

**Row actions.** A row's action button has a visible word, such as "Grab", and an accessible name that starts with that word and adds the row, such as "Grab Delicious in Dungeon". A row with one action gives it the whole actions column, so a column of actions lines up. More actions go in one `.cp-menu` that every row's ⋯ button opens, and an action that runs confirms in its own cell, with no toast. A row with one decision to press at once and several lesser ones marks that one `data-part="primary"` before its ⋯, a button, a link or a `.cp-split`. Under 30rem of the table's panel it goes, and the ⋯ menu offers it first ([menu](../overlays/menu.md#a-rows-primary-beside-its-menu)).

**Sorting.** A sortable column's header is a `.cp-sort` button named by the column's words, such as "Size". The current sort is in the URL and in `aria-sort` on its `<th>`. [table](../data/table.md)'s `enhanceSort` moves `aria-sort` and announces the new order.

**Selection.** A table whose rows take a bulk action has a first column, `data-col="select"`, of `.cp-checkbox` boxes:

1. Each row's checkbox has a name that includes its title, such as "Select Mushishi", inside a `<label>` that fills its cell.
2. The header's checkbox selects the rows on this page, and its name says so, such as "Select all 25 entries on this page". It is mixed (`indeterminate`) while some of them are selected. [checkbox](../forms/checkbox.md)'s `enhanceSelectAll` does both.
3. A selected row takes the selected fill. Space toggles the focused checkbox. Escape clears the selection while focus is in the table or the batch bar, unless an open menu takes it.
4. With one row or more selected, a `.cp-batchbar` above the table, a `<section>` named by `aria-label`, shows the count, a Clear button and the bulk actions, which name their count, such as "Grab 2". Once the whole page is selected and more rows match, it also offers "Select all 412 entries", which selects every row the filters show on every page. With none selected, the bar is gone.
5. Selection survives sorting and paging. A filter change that hides selected rows keeps them selected and says so in the count, such as "2 selected, 1 hidden by filters".
6. Announce each change to the count through `@cplieger/ui/announce`, politely. [table](../data/table.md)'s `enhanceBatchBar` runs the bar, its count, Escape and these announcements.
7. A bulk action that changes or removes data asks first or offers an Undo, as a single action does. Its confirmation names the count.

**A batched action.** Work on more items than one press should send, such as indexing 248 documents, goes in batches. The button names what its next press does, such as "Start the first 100", "Start the next 100" or "Start the remaining 48", and after the last batch it is disabled and says what started, such as "All 248 started" or "246 of 248 started". A `.cp-batch-report` under it sums up each press, such as "Started 200 of 248. 48 remain.", then lists each item that did not go as compared facts, its reason a failed `.cp-state`. The summary is said politely. Focus stays on the button while batches remain, then moves to the report, since a disabled button cannot hold it. [batch-report](../feedback/batch-report.md) runs it.

**A row that explains itself.** When people need to know why a row is where it is, such as a ranked release, a chevron button in a first `data-col="expand"` column opens a detail row under it, named for what it explains, such as "Why Arid's release ranks first". The detail glides open as every disclosure does. Its content is often a `.cp-facts` list with `data-variant="compare"`, each fact a `.cp-state` word, such as Same or Differs, and a note. The detail starts in line with the row's first data column. A row action whose result matters after it ends, such as Download, sits in a `.cp-outcome` that turns into a link to the result, or the error above Retry, at one width, and focus moves to it. [table](../data/table.md)'s `enhanceRowDetail` runs the detail, and [outcome](../feedback/outcome.md) the action.

**Filters.** While a filter is on, the filters in force sit above the table as a `.cp-active-filters` row, one chip each with its Remove, then Clear filters, and the result count reads "140 of 412". Removing one moves focus to the next chip, or to Clear filters while one is left, and the new count is announced once the person stops removing. [active-filters](../data/active-filters.md) runs the row.

**Pages.** A list longer than one page has a `.cp-pager` under its table, inside the panel:

1. [list](../data/list.md) draws it with `turn`, its two ways as buttons. It shows the range and the total, such as "1 to 25 of 412", then Previous and Next as links. At the first or the last page that link has no `href`, with `role="link"` and `aria-disabled="true"`: without its `href` a link is a plain element, so only the role keeps it a link that a screen reader says is unavailable.
2. The page and the page size are in the URL. Offer a page size choice only when people need it.
3. After a page change, focus moves to the heading that names the table, which carries `tabindex="-1"`, or the first row's title link, and the scroll returns to the top of the table.
4. When the last page empties, such as after a delete, the list moves to the new last page.

## Messages

A conversation is a [list](../data/list-row.md) of cards, newest first, its sentences wrapped: `ol.cp-list[data-surface="card"][data-lines="wrap"]`, held by [held-list](../data/held-list.md) in insert mode at its start, with older messages at its foot through [load-more](../data/load-more.md).

1. The conversation opens at its top, the newest message. While the person is at the top, a message that arrives goes in there and the messages below slide down. Once they have scrolled into older messages, nothing that arrives moves them: a line stuck to the scroller's top counts the arrivals, "3 new messages", and says its words politely. Its Show takes them back to the newest and moves focus to it, and the count drops as they scroll back up through the new ones by hand.
2. Each message is a card: a row whose text column holds the author's link, an optional subject, and the body as the markdown renderer's `.cp-prose`, which keeps its author's paragraphs, code blocks and tables. Its time sits in the row's end. The author is named without "@": "@" marks only whom a message addresses, inside its text.
3. The person's own messages are `data-own`: the card on the accent's wash in place of its fill, with "You" as the author. No bubbles, and no coloured edge.
4. A day's heading item stands before that day's newest message, so today's is the list's first item. `li.cp-since` sits below the oldest unread message, so the unread block is the top of the list, and its words are the app's, such as "Unread above".
5. The composer is a form above the list, like any other: Send stays enabled, so a press with an empty field says what is missing, and Ctrl+Enter, or Command+Enter on a Mac, sends while Enter breaks the line. A sent message goes in at the top with "Sending…" as a `.cp-state` in its end, and the app calls `show()` so the person sees it while the caret stays in the composer. It reads as sent only once the server has answered and the re-read brings it back. A send that fails turns the state to "Not sent" with Retry as the row's action, and keeps the text in the composer.
6. A read receipt after the time says, as a glyph, whether no one, some or everyone has read the message: one check, two checks, or two checks in the accent. Named "Read by 3 of 5", it opens who has read the message and who has not yet at a press or a mouse's rest, with its own loading and error states ([list-row](../data/list-row.md)).
7. What surrounds the conversation, such as its reservations and followers, is one shut section of an [accordion](../navigation/disclosure.md) above it, its summary the counts in words: "1 reservation, 4 followers". Each list in it is a tight `.cp-stack`, whose lines sit the tier's hit height apart.
8. A conversation the person can read but not write in, such as one between two others, a locked thread or one they have no right to post in, says in the composer's place who writes there, "Only alpha and bravo write here.", over one button per way to write, such as "Message alpha".
9. Everything one person or agent has said or been told is the same list with no composer and never written in: each message's origin is a link pill in its tone, to its conversation, and Show older is its last item.
10. A message the reader read before its author replaced it says "Replaced" after its time, muted, with the exact time on hover. The reader is not shown the old text ([thread](../data/thread.md)).
11. A thread whose roots take comments, such as posts, polls and tasks, lists each root as a message whose end holds, after the time, its comment count as the link to the root's view, then a quiet small Follow while the reader does not follow it. Follow writes nothing until the server's re-read says followed, staying busy until then. Then a muted "Following" takes its place. The row has no Unfollow.
12. A root's view is one layout for every kind of root: the root's row on top, its count plain words there, the composer under it, then its comments newest first in the server's order, with Show older at their foot. Only the root's body and the composer differ by kind: a post's prose and a plain composer, a poll's tally and its cast form, a task's title, state and polls and a plain composer.
13. A status post, such as a task taken or a poll closed, is one line among the comments with no card: its state in its tone, who did it, and when, worded by the app from its status code. A status the server posts itself names no one.
14. A poll's tally is a table of its options in the order the poll declared them, each count a bar. Only the server's result marks a winner, in the success tone, or a tie, in the warning tone. The client never works it out from the counts. The cast form is a set of radio rows, a reason and one button, "Replace your ballot" only while the server still takes a replace, and the ballot shows only once the server's re-read holds it. A row of filter chips, All and one per choice with its count, shows one choice's ballots, the choice in the address's query.
