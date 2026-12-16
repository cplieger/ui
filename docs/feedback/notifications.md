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
delivery.addEventListener("click", (event) => {
  const press = ++presses;
  if (delivery.checked) {
    void askNotifications(event).then((answer) => {
      if (press === presses) {
        delivery.checked = answer === "granted";
        hint.textContent = HINTS[answer];
      }
    });
  }
});
```

Call it on the press that turns this device's browser notifications on, such as the switch under Notifications in Settings, or on an offer beside work the person will wait on. Pass the press's own `click` event, and call it first and synchronously in that event's listener, before any `await`. Firefox and Safari show the prompt only while the press's activation lasts. A `<button>` inside a form needs `type="button"`, so the press does not also submit the form.

`askNotifications(press)` prompts only when `press` is a trusted `click` still being dispatched and the person's activation is live (`navigator.userActivation.isActive`). One click makes at most one request, whatever its listeners call. A call with no event does not compile.

Anything else answers the permission as it stands, with no prompt: an event a script dispatched, another type of event, or a click used after its dispatch ended, from a timer or a later task. So does a click whose activation an earlier listener already used up, by opening a popup for example.

A call after an `await` of a promise that was already settled still runs while the click is being dispatched, so it may still ask. The call belongs first all the same.

| Option | Default | What it does |
| --- | --- | --- |
| `signal` | none | Under a signal already aborted, nothing is asked. |

## The answers

`askNotifications(press)` and `askOnNextClick()` resolve with one of five answers, and the app writes its own words for each, such as the line under the switch:

| Answer | When |
| --- | --- |
| `"granted"` | The browser lets this page show notifications. |
| `"denied"` | The person or the browser refused, now or earlier. It is never asked again, so the words say where to allow it: the browser's site settings. |
| `"default"` | The permission is still undecided: the prompt closed with no answer, the browser declined to show it, or the call returned without asking. That covers a call outside a press, a signal that aborted, and a deferred ask this device already spent. A later press may ask again. |
| `"unsupported"` | The browser has no `Notification` API that can ask, such as Safari on iOS outside an app added to the Home Screen. |
| `"insecure"` | The page is not a secure context, or its origin is not `https:`. `http://localhost` and a sandboxed frame with an opaque origin answer this too, though a browser treats localhost as secure. |

An insecure page answers `"insecure"` before anything else is read, a browser with no API `"unsupported"`, and a page that already holds an answer, granted or denied, gets it back with no prompt. A `requestPermission()` that throws or rejects answers the permission as it stands, and an answer the browser does not document reads as `"denied"`.

## The deferred ask

marotte and web-terminal, the two apps exempt from asking only on a press, ask on the person's next click with [`askOnNextClick()`](notifications-next-click.md) from `@cplieger/ui/notifications-next-click`. Both functions share one request: while the browser's prompt is open, a call of either that would ask settles with that prompt's answer.

## The lint rule

[`@cplieger/ui/ask-on-press`](../eslint/eslint.md), on in `configs.recommended`, reports each value import of `@cplieger/ui/notifications-next-click`, in the forms [its row](../eslint/eslint.md) lists, so a deferred ask fails an app's lint wherever the preset runs. An exempt app that runs the preset turns this one rule off in its ESLint config, with a comment naming the exemption.
