# needs

`@cplieger/ui/needs`

What waits for a person: a key that is refused, a disk that is nearly full, a review somebody asks for. It gives the number for the menu, the list, and muting, over the calls of [storewire's `needsapi`](https://github.com/cplieger/go/blob/dev/storewire/docs/needs.md). It makes the calls with a function the app gives it, so this package depends on nothing of storewire.

The subpath imports `@cplieger/reactive/dom`, so install [`@cplieger/reactive`](https://github.com/cplieger/reactive) 3.0.0-dev.21 or later, an optional peer of ui, beside ui.

```ts
import { mountNeeds, whatWaits } from "@cplieger/ui/needs";

const needs = whatWaits({
  send: async ({ method, path, body, signal, passive }) => {
    const answer = await fetch(`/api/needs${path}`, {
      method,
      signal,
      headers: {
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...(passive && { "Wire-Passive": "?1" }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    return { status: answer.status, body: await answer.json().catch(() => undefined) };
  },
  on: (moved, signal) => lists.watch("needs", moved, signal),
  signal: signedIn.signal,
});

needs.count(({ waiting, fresh }) => menu.show(waiting, fresh > 0), signedIn.signal);

mountNeeds(document.getElementById("needs"), {
  needs,
  may: { mute: rights.has("operate") },
  entries: {
    key_refused: ({ id }) => ({ text: `${nameOf(id)} refuses the API key.`, href: `/settings/${id}` }),
    disk_low: ({ facts }) => ({ text: "The disk is nearly full.", line: free(facts) }),
  },
  signal: page.signal,
});
```

## What waits

`whatWaits(options)` keeps it for the person who is signed in, as long as `signal` says.

- `send` sends one call. The path follows the address of the list, such as `/api/needs`. It resolves with the status and the parsed body, also when the server refuses, and rejects when no answer came. A call with `passive` is one that nobody asked for, such as the reading of a timer: send it with the header `Wire-Passive: ?1`, so that an open page does not keep a sign-in alive.
- `on(moved, signal)` is told what to call when something moved, as live lists tell it. Without it the number and the list are read every minute while the page is in view, and when it comes back into view.
- `words` replaces every word it says by itself, as `NeedsWords` names them.

It returns:

- `count(hear, signal)` tells `{ waiting, fresh }`, how many wait and how many of them came up after the person's last look, now and each time that is another number. What is muted is not counted. When the server refuses the number, such as after a right was taken away, it is 0.
- `mutes({ may, muted, tell })` gives what a list of the app's own offers for muting, as below.
- `mutedLine(need)` says who has muted something and until when, or `undefined` for what is not muted.
- `seen(at)` says that the person has opened the whole list, and resolves with whether the server knows it now. The page calls it by itself.
- `refresh()` reads the number and the open lists again, such as after an act of your app that ends what waits.
- `moved(hear, signal)` calls `hear` when something moved, and after each mute. When `hear` returns a promise, the mute ends with it, so its button is busy until the list shows what came of it.

## The list

`mountNeeds(host, options)` draws the list into `host`, with a switch between what waits and what is muted.

- `entries` has a function for each code of your app. It gets the row as the server sent it, with your own fields, and gives `text`, a sentence, `href`, where it is put right, and `line`, more about it, as a [thing](../data/list.md#things). An entry whose code has none shows the code, and the page reports it to the console once.
- `may.mute` is whether this person may mute. The server checks it all the same.

The order is the server's: the problems first, then what somebody has to decide, then the warnings, the oldest first in each. Each row says which of the three it is, or the server's own word for one that this version does not know, and since when, with "or earlier" where the server says `since_at_least`, because the app had only just started when it first saw it. What is new to the person is marked until the page is closed, also after the server knows that they have seen it.

## Muting

"Mute until something new happens", "Mute for a day" and "Mute for a week" stand in the menu of a row and in the bar for several rows, and "Unmute" for what is muted. A mute holds for everybody and changes no alert. A day is counted by the server's clock. An entry that has ended meanwhile, or where something new has happened, is not muted, and a [toast](../feedback/toast.md) says so.

## A list of your own

An app with hundreds of entries and filters of its own draws them with [list](../data/list.md) and takes only the muting from here:

```ts
const { acts, many } = needs.mutes({ may: rights.has("operate"), muted: false, tell: (text) => toast({ title: text }) });
list(host, {
  key: ({ code, id }) => `${code} ${id}`,
  row: { title: (one) => one.title, line: (one) => needs.mutedLine(one) },
  acts,
  many,
  /* … */
});
```

- **Its rows** need the fields of `needsapi.Need`. One that shows `since` says "or earlier" after it where `since_at_least` is true. Its answer needs `at`, `total` and `counts` by `new`. The number in the menu asks your list for `limit=1&counts=true`.
- **Read it anew** in `needs.moved(refresh, signal)`, where `refresh` returns a promise that ends once the list shows what came. Without that a muted row stays, and one that has changed is refused at each try.
- **Seen:** call `needs.seen(at)` with the `at` of the first answer, once each time somebody opens the whole list, and never for a filter or a second page. When it resolves with `false`, call it again with the same `at` after the next reading.
- **What is new** has `new: true` in its row. After `seen` the later answers have that only for what came up since, so keep the marks yourself until the page is closed, by `code`, `id` and `mark` together. Do not mark a row that is muted.
- **A list of what is muted** takes `muted: true`, and then several rows can be unmuted at once.
