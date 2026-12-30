# needs

`@cplieger/ui/needs`

What waits for a person: a key that is refused, a disk that is nearly full, a review somebody asks for. It gives the number for the menu, the list, and muting, over the calls of [storewire's `needsapi`](https://github.com/cplieger/go/blob/dev/storewire/docs/needs.md). It makes the calls with a function the app gives it, so this package depends on nothing of storewire.

The subpath imports `@cplieger/reactive/dom`, so install [`@cplieger/reactive`](https://github.com/cplieger/reactive) 3.0.0-dev.21 or later, an optional peer of ui, beside ui.

```ts
import { mountNeeds, whatWaits } from "@cplieger/ui/needs";

const needs = whatWaits({
  send: async ({ method, path, body, signal }) => {
    const answer = await fetch(`/api/needs${path}`, {
      method,
      signal,
      ...(body !== undefined && {
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
      }),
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

- `send` sends one call. The path follows the address of the list, such as `/api/needs`. It resolves with the status and the parsed body, also when the server refuses, and rejects when no answer came.
- `on(moved, signal)` is told what to call when something moved, as live lists tell it. Without it the number and the list are read every minute while the page is in view, and when it comes back into view.
- `words` replaces every word it says by itself, as `NeedsWords` names them.

It returns:

- `count(hear, signal)` tells `{ waiting, fresh }`, how many wait and how many of them came up after the person's last look, now and each time that is another number. What is muted is not counted.
- `mutes({ may, muted, tell })` gives what a list of the app's own offers for muting, as below.
- `mutedLine(need)` says who has muted something and until when, or `undefined` for what is not muted.
- `seen(at)` says that the person has opened the whole list. The page calls it by itself.

## The list

`mountNeeds(host, options)` draws the list into `host`, with a switch between what waits and what is muted.

- `entries` has a function for each code of your app. It gets the row as the server sent it, with your own fields, and gives `text`, a sentence, `href`, where it is put right, and `line`, more about it, as a [thing](../data/list.md#things). An entry whose code has none shows the code, and the page reports it to the console once.
- `may.mute` is whether this person may mute. The server checks it all the same.

The order is the server's: what is broken first, then what somebody has to decide, then what has stood still for long. What is new to the person is marked until the page is closed, also after the server knows that they have seen it.

## Muting

"Mute until something new happens", "Mute for a day" and "Mute for a week" stand in the menu of a row and in the bar for several rows, and "Unmute" for what is muted. A mute holds for everybody and changes no alert. A day is counted by the server's clock. When something new has happened to an entry meanwhile, the server leaves it in the list, and the page says so.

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

A list that shows what is muted takes `muted: true`, and then several rows can be unmuted at once. Its rows need the fields of `needsapi.Need`, and its answer `at`, `total` and `counts` by `new`, for the number in the menu. Call `needs.seen(at)` with the `at` of the first answer, once each time somebody opens the whole list, and never for a filter or a second page. Keep the marks of that answer until the page is closed, since every later one says that nothing is new.
