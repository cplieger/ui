# setup

`@cplieger/ui/setup`

The first start of an app, one wizard for all of them: the first account, then the sections of the settings that the app needs, one after another. Each step is the same form that stands in the settings later, with the same test, and is saved for good when it is done. So a reload, a second tab or another day loses nothing.

The subpath imports `@cplieger/reactive/dom` and `@cplieger/access`, so install both beside ui, as [account](account.md) does.

Load it only when it is needed, so nobody downloads it after the first day:

```ts
const state = await client.auth.state();
if (state.ok && state.data.setup_required) {
  const { firstStart } = await import("@cplieger/ui/setup");
  const NEEDED = "Without Sonarr or Radarr there is nothing to track.";
  firstStart(document.getElementById("panel"), {
    app: "Release tracker",
    account: { client: auth, token: { command: "docker exec tracker tracker admin setup-token" } },
    sections,
    steps: ["address", "sonarr", "radarr"],
    why: { sonarr: NEEDED, radarr: NEEDED },
    read: (signal) => client.settings.sections({ signal }),
    end: {
      text: "The first check runs now. It takes about ten minutes.",
      run: () => location.assign("/"),
    },
    signal: page.signal,
  });
}
```

The element is the panel of a [gate page](../guide/screens.md#the-gate-page) with `data-variant="steps"`.

## Which steps a person sees

- **Right after the account,** every section named in `steps` that nobody has saved yet, and one whose password has to be typed again.
- **On another day,** leave `account` out. Then only what the app cannot do without is asked for. Open the wizard while `missing` in the answer of `settings.sections` has something in it, and not otherwise.
- **"Skip for now"** stands at every step that the app can do without. `missing` names groups, and one of each group is enough: of Sonarr and Radarr the first can be skipped, and the last one that is left cannot. Nothing is stored for a step that was skipped. A person finds it in the settings.
- **Somebody who may not change settings** gets `may: false` and reads "The app is not set up yet. Ask its owner."

A step needs no page. An agent or a script makes the account and saves the same sections with the same calls, and `missing` says what is left.

## Options

`firstStart(host, options)` fills `host`. A second call on the same host replaces the first.

- `app` is the app's name.
- `account` has the options of [`mountSetup`](account.md), which makes the first account.
- `sections` are those of the [settings page](../layout/settings.md), so each is written once. One with `open` is a step of your own, such as a list of servers: it has a button "Go on", which reads again whether the app can. Tell its `waits` how many changes are not saved yet, so the wizard asks before it goes on.
- `steps` are the names of those to ask for, in their order. Each has to be among `sections`.
- `why` says for a step why the app cannot do without it. It stands under its heading while it is missing.
- `read(signal)` is `settings.sections` of your client. It is read after each step, and again when the window comes back to the front.
- `end` is the last page: `text`, a sentence on what happens now, or a function of what `read` gave, and `run`, the way into the app. It is shown only once the app lacks nothing.
- `may`, `words` and `signal` are as on every page.
