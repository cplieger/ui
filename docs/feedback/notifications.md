# notifications

`@cplieger/ui/notifications`

Asks the browser's permission to show notifications, the grant a [toast](toast.md#away-from-the-page) needs to reach a person who is away from the page. It asks only from a press, never at start, on load or from a timer, and never again after a refusal. The [status guide](../guide/status.md#notifications) says when a toast shows outside the page.

```ts
import { askNotifications } from "@cplieger/ui/notifications";

const HINTS = {
  granted: "Toasts reach this browser while you are away.",
  denied: "This browser blocks notifications from this app. Allow them in its site settings.",
  default: "The browser gave no answer. Turn this on to ask again.",
  unsupported: "This browser cannot show notifications.",
  insecure: "Notifications need a secure page: open this app over HTTPS.",
};

// delivery is the switch's input, hint the line under its label. An answer
// comes back only to the latest press, so an Off in the meantime stays off.
let presses = 0;
delivery.addEventListener("click", () => {
  const press = ++presses;
  if (delivery.checked) {
    void askNotifications().then((answer) => {
      if (press === presses) {
        delivery.checked = answer === "granted";
        hint.textContent = HINTS[answer];
      }
    });
  }
});
```

Call it on the press that turns this device's browser notifications on, such as the Settings → Notifications switch, or on an offer beside work the person will wait on. The call comes first in that `click` handler, before any `await`, since Firefox and Safari show the prompt only while the press's activation lasts. A call once the person's activation has run out, such as at start, on load or from a timer, asks nothing and answers the permission as it stands.

| Option | Default | What it does |
| --- | --- | --- |
| `when` | `"now"` | `"now"` asks at once. `"next-click"` waits for the person's next click, as [The deferred ask](#the-deferred-ask) says. |
| `signal` | none | Its abort stops a `"next-click"` wait, which then resolves with the permission as it stands. Under a signal already aborted, nothing is asked or installed. |

## The answers

`askNotifications()` resolves with one of five answers, and the app writes its own words for each, such as the line under the switch:

| Answer | When |
| --- | --- |
| `"granted"` | The browser shows this page's notifications. |
| `"denied"` | The person or the browser refused, now or earlier. It is never asked again, so the words say where to allow it: the browser's site settings. |
| `"default"` | The prompt closed with no answer, or the browser declined to show it. A later press may ask again. |
| `"unsupported"` | The browser has no `Notification` API that can ask, such as Safari on iOS outside an app added to the Home Screen. |
| `"insecure"` | The page's origin is not `https:`. `http://localhost` and a sandboxed frame answer this too, though a browser treats localhost as secure. |

An insecure page answers `"insecure"` before anything else is read, a browser with no API `"unsupported"`, and a page that already holds an answer, granted or denied, gets it back with no prompt. A `requestPermission()` that throws or rejects answers the permission as it stands, and an answer the browser does not document reads as `"denied"`.

## The deferred ask

`"next-click"` is for marotte and web-terminal, the two apps exempt from asking only on a press. It asks on the person's next click after a toast whose `surface` is `"browser-or-nothing"` or `"browser-only"` showed nowhere in this page for want of the grant. A `"browser-or-page"` toast that showed in the page instead does not wait for it, since the person sees it on return, and nor does a raise that updated its subject's open toast in the page. A new page, a reload included, waits for such a toast of its own.

- It asks once per device: the first ask is remembered in `localStorage` under `cp-notifications-asked`, and a later call resolves with the permission as it stands. Every wait the same click finds settles with that one ask, and a wait in another tab finds it spent at its click. A store that cannot be read or written leaves the ask unspent, so a later wait may ask again.
- One capture-phase click listener per wait on `document` waits for the click, added only once such a toast showed nowhere. A click a script dispatched, or one with no user activation, is passed by and the listener stays. A permission granted or denied meanwhile, in another tab or the site settings, is answered at the click with no prompt.
- The listener goes with its click or the signal's abort.

## The lint rule

[`@cplieger/ui/ask-on-press`](../eslint/eslint.md), on in `configs.recommended`, reports an `askNotifications` call whose `when` is not left out or the literal `"now"`, in the import forms [its row](../eslint/eslint.md) lists, so a deferred ask written plainly fails an app's lint wherever the preset runs. An exempt app that runs the preset turns this one rule off in its ESLint config, with a comment naming the exemption.
