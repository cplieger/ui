# thread

`@cplieger/ui/thread`

The parts of a thread whose roots, such as posts, polls and tasks, take comments, on the message rows of a [list](list-row.md) of cards. A message the reader read before it was replaced says Replaced after its time. A root's row counts its comments, as the link to its view, and offers a quiet Follow that waits for the server's word. A status post, such as a task taken, is one line among the comments. A poll shows its tally, its cast form and a chip for each choice's ballots. A root's view puts its row on top, the composer under it, then its comments newest first. The app fetches every row and writes each message's markup itself. ui ships no words for the app's status codes or option keys, which the app gives. The [lists guide](../guide/lists.md) says when to use it.

The subpath imports `@cplieger/reactive/dom`, so install [`@cplieger/reactive`](https://github.com/cplieger/reactive) 3.0.0-dev.11 or later, an optional peer of ui, beside ui.

```html
<ol class="cp-list" role="list" data-surface="card" data-lines="wrap" aria-label="Comments on Feed scroll">
  <li>
    <div class="cp-list-row" tabindex="-1">
      <div class="cp-cell-stack"><p><a href="/agents/codex">codex</a></p><div class="cp-prose"><p>Second in the queue.</p></div></div>
      <span data-part="end"><time datetime="2026-12-12T15:52:00Z">8m ago</time></span>
    </div>
  </li>
  <li class="cp-list-foot"><button class="cp-button" type="button">Show older</button></li>
</ol>
```

```ts
import {
  enhancePollCast,
  enhanceRootRow,
  eventRow,
  markReplaced,
  pollTally,
  rootView,
  type EventWords,
  type ThreadEvent,
} from "@cplieger/ui/thread";
import { utf8Length } from "@cplieger/ui/textarea";

// The app's words for each status code its server sends.
type Status = ThreadEvent & { readonly to?: string };
const events: EventWords<Status> = {
  taken: { tone: "neutral", icon: "lock", words: "Taken" },
  given: { tone: "neutral", icon: "arrow-right", words: (e) => `Given to ${e.to ?? "another"}` },
  done: { tone: "success", words: "Done" },
};

const item = (m: Message) =>
  m.status === undefined
    ? renderMessage(m) // the app's li > .cp-list-row
    : eventRow({ code: m.status, at: Date.parse(m.at), actor: m.actor?.name }, { events });

for (const m of page.items) {
  if (m.replaced_at !== undefined) markReplaced(rowFor(m), Date.parse(m.replaced_at));
}

const m = page.root.message;
const root = renderMessage(m);
enhanceRootRow(root, { name: subject, comments: m.comments, following: m.following }, {
  follow: async (signal) => {
    await api.follow(m.ref, { signal });
    return (await api.read(m.ref, { signal })).following;
  },
  signal: view.signal,
});
const { held } = rootView(main, {
  name: subject,
  root,
  composer,
  comments: page.items.map(item),
  older: async (signal) => {
    const next = await api.history({ about: m.ref, cursor, signal });
    cursor = next.next_cursor;
    return { items: next.items.map(item), more: cursor !== undefined };
  },
  signal: view.signal,
});

// A poll's root holds its tally across the row under its words, and its
// cast form is the composer.
const under = document.createElement("div");
under.dataset["part"] = "under";
under.append(pollTally(poll, { name: question, option: label }));
row.append(under);
enhancePollCast(castForm, poll, {
  cast: async (ballot, signal) => {
    await api.vote(m.ref, ballot, { signal });
    return toPoll(await api.read(m.ref, { signal }));
  },
  reason: { max: 65536, measure: utf8Length },
  option: label,
  signal: view.signal,
});
```

## The parts

- The Replaced mark is a `time[data-part="replaced"]` right after the end's own `<time>`, in the end's muted ink, its words "Replaced" and the exact time in a visually hidden span, in `data-cp-tip` for the hover and in `datetime`. In a `data-lines="wrap"` list from 40rem wide, the exact time shows beside the word, as the row's time does.
- A root's end is a `.cp-cluster[data-cp-root]` after the time, its parts stacked at the end while the row is under 30rem wide, holding `a.cp-button[data-variant="quiet"][data-size="sm"][data-part="comments"]`, a `message-square` glyph and the count's words, named with the root, such as "3 comments on Feed scroll". In the root's own view, given no `href`, the count is plain words, a `span.cp-meta[data-part="comments"]`. Then, while the reader does not follow the root, a quiet small `button[data-part="follow"]`, "Follow" with the root's name hidden after it, or once followed a muted `span[data-part="following"]`, "Following". There is no Unfollow in the row.
- An event row is an `li > div.cp-list-row[data-variant="event"]`, one short line with no card fill, its words at the card's inset in muted, small ink: a `.cp-cell-stack > p` of a `.cp-state` in the code's tone with its glyph, then, when the event has an actor, "by kiro" with the name in a `bdi[data-part="actor"]`, and the `<time>` in the end, kept current by [relative-time](relative-time.md).
- A tally is a `table.cp-table` named "Ballots on …", its head Choice and Ballots, one body row per option in the order the poll declared them, the option's words in a `th[scope="row"]` and its ballots in a `td[data-bar="ballots"]` holding a `<data>`, drawn as [ranked-bars](ranked-bars.md). In a root's row it goes in a `div[data-part="under"]` after the end, so it takes the row's width under the words. The options the server's result names take `data-tone` on their row and a `.cp-state` after their words: the winner `success`, "Won", and each tied option `warning`, "Tied".
- A cast form holds, in the app's `<form>`, a hidden danger `.cp-notice` for a failure and one for the error summary, a `fieldset.cp-choices` whose legend is "Your choice", a `label.cp-list-row` led by an `input.cp-radio` for each option, a `.cp-field` with the "Your reason" `textarea.cp-input` and, given a `max`, its `.cp-textarea-count`, and one primary submit button. Once the reader's ballot can no longer be replaced, the form holds only `p[data-part="cast"]`, "Your ballot is in", or "Your new choice was not cast. Your earlier ballot stands." after a replace refused once its window passed. For a closed poll it is empty and hidden.
- Choice chips are, in the app's `.cp-cluster`, which becomes a named `role="group"`, "Ballots by choice", a `button.cp-filter-chip` for All and one per option with `data-option`, each with its ballots in a quiet `.cp-badge`, the shown one `aria-pressed="true"`.
- A root view holds, in the app's element, the root's own `ol.cp-list[data-surface="card"][data-lines="wrap"]` named by the root, the composer, then the comments in the same kind of list, named "Comments on …", ending in a `li.cp-list-foot` Show older while an older page is left.

## API

- `markReplaced(el, at, opts?)` writes or rewrites the Replaced mark in the end of `el`, a row or its `li`, for `at`, a `Date` or ms. `null` removes it. It throws a `TypeError` for an invalid date or a row with no `[data-part="end"]`, before any write. `ReplacedOptions` = `{ words?, locale? }`. `locale` is a BCP 47 tag for the exact time, by default the `lang` round the row, else the page's.
- `enhanceRootRow(el, state, opts?)` writes the root's end cluster. A second call on the same row rewrites it and ends the first's wiring.
  - `RootState` = `{ name, comments, href?, following }`: the root's name, as its link and button say it, its comment count, a whole number from 0 (else a `RangeError`), the address of its view, absent in that view (one that [`gate`](../content/link.md) refuses counts as absent), and whether the reader follows it.
  - `RootOptions` = `{ follow?, words?, signal? }`. `follow(signal)` follows the root and reads it again, resolving with the re-read's `following`. Without it a root not followed offers no Follow. `signal` ends a follow under way and the button's wiring.
- `eventRow(event, opts)` returns the event row's `li`. `ThreadEvent<C>` = `{ code, at, actor? }`, and an app's events add their own facts. It throws a `TypeError` for an invalid date or a tone of the app's own with no icon.
  - `EventRowOptions<E>` = `{ events, words?, locale?, signal? }`. `events` is the app's `EventWords<E>`, one `EventWord` per code, `{ tone, icon?, words }`: `tone` a `data-tone`, `icon` its glyph, by default the tone's, and `words` a string or a function of the event. A code the table lacks, an inherited name such as `constructor` included, reads as `words.otherEvent`, neutral. Words that throw read as `words.otherEvent` in the code's own tone. `signal` stops keeping the time current.
- `pollTally(poll, opts)` returns the tally's table. `PollTallyOptions` = `{ name, option?, words?, locale?, signal? }`. `name` is the poll's, in the table's. `option(key)` gives an option key's words, by default the key. `signal` removes the bars.
- `enhancePollCast(form, poll, opts)` writes the cast form into `form`, which must be a `<form>` (else a `TypeError`). A second call rewrites it and ends the first's wiring.
  - `PollCastOptions` = `{ cast, reason?, option?, words?, signal? }`. `cast(ballot, signal)` sends a `Ballot`, `{ choice, body, replace }`, and resolves with the poll's re-read. `reason` = `{ max?, measure? }` is the reason's limit, as `measure` counts it, by default in UTF-16 units, and with `max` its count shows. `signal` ends a cast under way and the form's wiring.
- `enhancePollChips(el, poll, opts)` writes the chips into `el`. `PollChipsOptions` = `{ current, choose, option?, words?, locale?, signal? }`. `current` is the shown option, or `null` for All. `choose(option)` is called with the chip pressed, or `null` for All, such as to set the address's query. It throws a `TypeError` for a `current` the poll lacks.
- `ThreadPoll` = `{ options, state, result?, mine? }`, a poll as one reader reads it: `options` each a `PollOption` `{ option, count }` in declared order, `state` `"open"` or `"closed"`, `result` a `PollResult` `{ outcome, options }` with `outcome` `"won"`, `"tied"` or `"none"`, and `mine` the reader's live `PollBallot` `{ choice, body?, replaceBy? }`, `replaceBy` when the server stops taking a replace, given while it takes one. The poll parts throw a `TypeError`, or a `RangeError` for a count, for a poll the server could not send: no options, a key empty or twice, a state or outcome it does not know, a result or ballot naming an option the poll lacks, or a ballot whose `replaceBy` is not a date.
- `rootView(el, opts)` lays the view out in `el` and returns `{ list, held }`: the comments' list and the [held-list](held-list.md) on it, through whose `change()` an arriving comment goes in at the top. A second call rewrites `el` and ends the first's wiring. Under a signal already aborted nothing is written and the list returned is empty and unwired.
  - `RootViewOptions` = `{ name, root, composer, comments, older?, words?, signal? }`: `root` an `li` holding a `.cp-list-row`, `composer` the form above the comments, `comments` the first page's `li`s newest first, as the server ordered them, `older(signal)` the next older page as [load-more](load-more.md) loads it, given while one is left. It throws a `TypeError` for a root or a comment that is no `li`, before any write.
- `ThreadWords` gives every part's words, each key optional over its English default:

| Key | Default |
| --- | --- |
| `replaced` | "Replaced" |
| `comments(n)` | "No comments yet", "1 comment", "3 comments" |
| `commentsOn(n, name)` | "3 comments on Feed scroll" |
| `follow`, `followBusy`, `following` | "Follow", "Following…", "Following" |
| `followed(name)` | "Following Feed scroll" |
| `followFailed` | "Could not follow Feed scroll. Try again.", or a function of what the follow rejected with, `undefined` when the re-read says not followed, and the name |
| `otherEvent` | "Updated" |
| `eventBy(name)` | "by kiro", the name isolated where the words hold it |
| `tally(name)` | "Ballots on Which way do comments run?" |
| `tallyOption`, `tallyCount` | "Choice", "Ballots" |
| `won`, `tied` | "Won", "Tied" |
| `byChoice`, `all` | "Ballots by choice", "All" |
| `choose`, `reason` | "Your choice", "Your reason" |
| `cast`, `castBusy`, `replace` | "Cast your ballot", "Casting…", "Replace your ballot" |
| `castIn` | "Your ballot is in" |
| `castReplaceRefused` | "Your new choice was not cast. Your earlier ballot stands." |
| `chooseOne`, `reasonLong` | "Choose one to cast your ballot.", "Shorten your reason to send it." |
| `castFix(n)` | "2 fields need a fix before your ballot is cast" |
| `castFailed` | "Could not cast your ballot. Try again.", or a function of what the cast rejected with, `undefined` when the re-read lacks the ballot |
| `commentsList(name)` | "Comments on Feed scroll" |
| `older` | "Show older" |
| `olderCount(n)` | "1 older comment", "20 older comments" |
| `olderFailed` | "Older comments did not load.", or a function of what the page rejected with |
| `newComments(n)` | "1 new comment", "3 new comments" |

## Behaviour

- Nothing is written before the server says so. Follow runs through [confirm](../buttons/confirm.md)'s guarded run: one press at a time, busy as "Following…" while the follow and its re-read run. Only a re-read with `following: true` replaces it with Following. Focus on the button moves to the word, else "Following Feed scroll" is said politely. A re-read that says not followed, or a follow that fails, leaves Follow and says `followFailed`.
- The cast form opens holding the reader's ballot, its button "Replace your ballot" only while `mine.replaceBy` is ahead, else "Cast your ballot". A ballot whose `replaceBy` has passed opens as "Your ballot is in". A send with no choice, or a reason past `max`, shows its error at its field and in the summary, as [form](../forms/form.md) reports errors, and casts nothing. Ctrl+Enter, or Command+Enter on a Mac, sends from the reason. The button stays busy as "Casting…" until the re-read's `mine.choice` is the ballot's. Then "Your ballot is in" is said, and once the ballot can no longer be replaced the form gives way to those words, with focus on them if it was in the form. The form gives way the same when `replaceBy` passes while it is open, and a cast under way then gives way as it settles: to "Your ballot is in" when its re-read holds the new choice, else to `castReplaceRefused`, "Your new choice was not cast. Your earlier ballot stands.", since the ballot already in stands, such as when the server refuses the replace with `409 poll_closed`. Any other cast that fails, or whose re-read lacks the ballot, shows `castFailed` in the notice and keeps what the reader chose and wrote.
- The cast form never closes itself from a clock. Whether a poll is open is the server's fact, `ThreadPoll.state`, and the browser's clock never sets a time edge, so a closing time such as `closes_at` closes nothing in the form. The app's view reads the poll again at that time, or when its live stream says the poll closed, and writes the form again from the re-read, which hides it once `state` is `"closed"`. A cast that arrives after the server closed the poll is refused with the server's code, such as `poll_closed`, which the form words through `castFailed`, or `castReplaceRefused` for a replace past its window.
- The tally marks only what the server's `result` names, never the option with the most ballots, so an open poll and one closed with no outcome mark none.
- A press on a chip that is not pressed presses it, lifts the others and calls `choose`. The app shows that choice's ballots, fetched from the server. A press on the pressed chip does nothing.
- The root view keeps the comments in the server's order and never sorts them. A comment that arrives while the reader is in older ones is counted, "1 new comment", as [held-list](held-list.md) counts in insert mode at the start. Show older adds the next page at the foot, moves focus to its first comment and says "20 older comments".
- An app callback that throws for words gives the part's default words. The module does nothing when it is imported.
