# tools

`@cplieger/ui/tools`

The page of an app that installs command-line tools with [toolbelt](https://github.com/cplieger/toolbelt): what is installed, updates, a switch for each tool, removal, a search over the public list and Debian's packages, which also shows what cannot be installed here and why when a person wants it, and the job that runs with its output. It makes the calls of toolbelt's `httpapi` with a function the app gives it, so this package depends on nothing of toolbelt.

The subpath imports `@cplieger/reactive/dom`, so install [`@cplieger/reactive`](https://github.com/cplieger/reactive) 3.0.0-dev.21 or later, an optional peer of ui, beside ui.

```ts
import { mountTools, tools } from "@cplieger/ui/tools";

const kept = tools({
  app: "My app",
  send: async ({ method, path, body, signal, passive }) => {
    const answer = await fetch(`/api/tools${path}`, {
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
  notify: ({ text }) => toast({ title: text }),
  signal: signedIn.signal,
});

mountTools(document.getElementById("tools"), { tools: kept, signal: page.signal });
```

Installing a tool runs code on the server, and a search can run `apt-get update`. Show this page only to people who may do that, and check it on the server too.

## The tools

`tools(options)` keeps the tools of one server current. It lives longer than the page, as long as the sign-in, so a page that opens again shows what runs.

- `app` is the app's name, for words such as "My app needs these".
- `send` sends one call and resolves with the status and the parsed body, also when the server refuses. A body that is empty or no JSON is `undefined`. It rejects when no answer came. It must not repeat a call. A call with `passive` is one that nobody asked for, such as the reading of a timer: send it with the header `Wire-Passive: ?1`, so that an open page does not keep a sign-in alive.
- `on(hear, signal)` passes on the server's events, when the app has a stream: `{ kind: "job", job }` for toolbelt's `Config.OnJobChanged`, `{ kind: "output", id, lines }` for `Config.OnJobOutput`, and `{ kind: "connected" }` each time the stream opens. An app that only hears that something changed, as live lists do, passes `{ kind: "moved" }`: the jobs, the output of the one that runs and the tools are read then. Without `on`, the tools are read every two seconds while a job is under way and every 30 seconds otherwise, as long as a page is open.
- `confirm(question)` asks a yes or no. Default: [ask](../overlays/ask.md). A question has a `title`, a `text`, the word for `yes` and whether it is a `danger`.
- `notify(note)` tells the person something, such as why a tool was not installed. A note has a `text` and may have an `act` with a `label` and `run`.
- `connectGitHub()` opens the place where a person connects an account. With it, a notice about GitHub's limit offers that where an account helps.
- `signal` ends everything, for example with the sign-in. What was read is dropped. Jobs on the server go on.

It returns what an app can use outside the page too:

- `ensure(name, lines?)` installs one tool from anywhere in the app, such as Git before its first use, and resolves `{ ok: true }` when it is there or `{ ok: false, why }`. `lines` is given all lines of the output so far, each time there are more.
- `onInventory(hear, signal)` hears every reading of the tools, `undefined` for one that failed.
- `refresh()` reads again now.
- `rows()`, `bar()`, `search()`, `days()`, `watch()` and the others are what the page draws, as data, for an app that shows a part of it somewhere else.

## The page

`mountTools(host, options)` draws the page into `host`. A second call on the same host replaces the first.

- `tools` are the tools it shows.
- `servers: true` shows the language servers alone, with a button that shows all.
- `openList()` opens the list of tools as a file, in an app that has an editor. Without it the button is not there.
- `within` and `onChange` are for a page that is a section of the [settings](../layout/settings.md), which gives it `within` and `waits`.
- `signal` ends the page.

## Behaviour

- A call whose answer was lost is never repeated. The tools are read again and the person is told. So no update runs twice, and nobody's newer choice is overwritten.
- Removing or switching off a tool that others need asks first and names them. The server is given those names. When it knows of another one by then, the person is asked again.
- A job never goes back. An older answer that arrives late does not bring an ended job to life.
- An update of one tool takes its newest version. When that one would still wait, the person is asked first.
- A reading that fails is tried again by itself, except when the server says that it has no tools. Then a button does it.
- The programs that the page cannot change, such as Debian's packages, stand folded at its end.

## Tests

- Unit: `state.node.test.ts` for the order of answers, events and presses, `rows.node.test.ts` for what a row says, `shown.node.test.ts` for each field that is read, and `page.test.ts` for the page in a browser.
- toolbelt's repository runs this module against the real engine.
