# backups

`@cplieger/ui/backups`

The page of an app's backups, over the calls of [storewire's `backupapi`](https://github.com/cplieger/go/blob/dev/storewire/docs/backups.md): when the last good one was made and what is wrong, one made now, one brought back, what an update has replaced, and the folder they go to. It makes the calls with a function the app gives it, so this package depends on nothing of storewire.

The subpath imports `@cplieger/reactive/dom`, so install [`@cplieger/reactive`](https://github.com/cplieger/reactive) 3.0.0-dev.21 or later, an optional peer of ui, beside ui.

```ts
import { sendConfirmed } from "@cplieger/ui/account";
import { mountBackups } from "@cplieger/ui/backups";

const send = async ({ method, path, body, signal, passive }) => {
  const answer = await fetch(`/api/backups${path}`, {
    method,
    signal,
    headers: {
      ...(body !== undefined && { "Content-Type": "application/json" }),
      ...(passive && { "Wire-Passive": "?1" }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return { status: answer.status, body: await answer.json().catch(() => undefined) };
};

mountBackups(document.getElementById("backups"), {
  send: sendConfirmed(send, { client, reason: "This needs a recent sign-in." }),
  may: { make: rights.has("backup"), restore: rights.has("restore") },
  words: { notes: "notes", sessions: "sign-ins", "connections.token": "passwords of connections" },
  settings: "/settings/backups",
  accounts: "accounts",
  again: async () => toFillIn(await client.settings.sections()),
  signal: page.signal,
});
```

Bringing a backup back erases and replaces everything the app has stored. The page says so before it asks, and what stays. Show it only to people who may do that, and check it on the server too: `backupapi` refuses to start without such a check.

## Options

`mountBackups(host, options)` draws the page into `host`. A second call on the same host replaces the first.

- `send` sends one call and resolves with the status and the parsed body, also when the server refuses. A body that is empty or no JSON is `undefined`. It rejects when no answer came. It must not repeat a call. A call with `passive` is one that nobody asked for, such as the reading of a timer: send it with the header `Wire-Passive: ?1`, so that an open page does not keep a sign-in alive. `backupapi` asks for a recent sign-in before a restore, a deletion and another folder, and [`sendConfirmed`](account.md) lets the person confirm that.
- `may` = `{ make, restore, settings }` is what this person may do. What they may not do is not on the page. `settings` adds "Bring back the settings only" to each backup, over `backups.settings`: set it when your app has that call and the person may restore and bring in a file of settings.
- `settled()` runs once the settings of a backup are back alone, so that the page around it reads them anew.
- `words` are your names for what the backups count (`Config.Counts`) and for what no backup holds. A name without a word stands as it is.
- `on(moved, signal)` is told what to call when something moved, as live lists tell it. Without it the page reads after its own acts, and every two seconds while a backup is made or one comes back.
- `settings` is the address of the settings with the hour and how many are kept. Beside it stands the time zone of the hour, when the server names it.
- `accounts` is the name of the file of your store that holds the accounts of access's `accessdb`. The question before a restore then says what becomes of people, rights and passwords.
- `again()` gives what a person has to type in after a restore, such as passwords for connections, as `{ label, href }` each. The page asks for it once, when a backup is back.
- `ready()` runs once the app is back with other data, or when the sign-in has ended while one came back. Default: the page is loaded again.
- `level` is `3` when the page stands under a heading of the second level. Default: `2`.
- `signal` ends the page.

## The settings only

"Bring back the settings only" takes the settings out of a backup and leaves the data. Where a setting says for how long something is kept, a shorter time makes the app delete what is older, and the page says so before it asks. It is for somebody who has changed many of them, or who moves to another server. The app goes on running, and the page says when it is done, which can take minutes. Whoever leaves the page meanwhile is told when they come back in the same tab. A backup holds no passwords, so `again()` is asked for those to type in.

## While one comes back

The app starts again, so for a time it answers nothing. The page says that it waits, asks every two seconds, and never calls that a failure. After two minutes without an answer it says where to look.

The page sends a restore once and never again by itself, because it erases everything. It gives each one a name of its own and keeps it for the tab, also over a reload. When the answer is lost, the state of the backups says by that name whether the app has it. If it never arrived, the page says so after half a minute, and nothing has changed. By the name the page also tells its own restore from that of somebody else, which it shows as well.
