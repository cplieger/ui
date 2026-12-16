# notifications-next-click

`@cplieger/ui/notifications-next-click`

Asks the browser's permission to show notifications on the person's next click, for marotte and web-terminal only. These are the two apps exempt from asking only on a press. Every other app asks from the press with [`askNotifications(event)`](notifications.md), and the [`ask-on-press`](../eslint/eslint.md) lint rule reports the references to this subpath that it lists.

```ts
import { askOnNextClick } from "@cplieger/ui/notifications-next-click";

// The app's life: its abort ends the wait.
void askOnNextClick({ signal }).then((answer) => {
  if (answer === "granted") {
    showDeliveryOn();
  }
});
```

`askOnNextClick()` resolves with the [answers](notifications.md#the-answers) `askNotifications` gives. It asks on the person's next click after a toast whose `surface` is `"browser-or-nothing"` or `"browser-only"` showed nowhere in this tab for want of the grant.

- **Which toasts count.** A `"browser-or-page"` toast that showed in the page instead does not count, since the person sees it on return. A raise that updated its subject's open toast in the page does not count either. The tab remembers such a toast in `sessionStorage` under `cp-notifications-wanted`, so the mark survives a reload of this tab. Another tab waits for a toast of its own, except one opened from this tab with an opener, which starts with a copy of its mark. Where `sessionStorage` refuses the mark, the page keeps it in memory until it unloads. A mark already in a store that cannot be read does not count.
- **Which clicks count.** One capture-phase click listener on `document` serves every waiting call while one waits, so a click a listener stops before it reaches the document does not count. Nor does a click a script dispatched or one with no live user activation.
- **Once per device.** The first ask is remembered in `localStorage` under `cp-notifications-asked`. A store that cannot be read or written leaves the device unspent, so a later click may ask again.

A call first answers at once with `"insecure"` or `"unsupported"` where the page cannot ask, with the permission when it is granted or denied, and with `"default"` when this device's ask is spent and no prompt is open. While a prompt is open, from either function, the call joins it. Otherwise it waits.

Each click that counts then does the first of these that applies, for every waiting call, joined ones included:

1. The page can no longer ask, or the permission is granted or denied, in this tab, another one or the site settings: each call resolves with that answer, and no new prompt shows.
2. This device's ask is spent: each call joins the open prompt, or resolves with `"default"` when none is open.
3. A toast wanted the grant: the click makes one request, unless a prompt is open or this click already made one, and each call resolves with that prompt's answer.
4. Otherwise the calls go on waiting, and a joined call still gets its prompt's answer.

A permission found decided, a device found spent and a prompt that decides the permission each clear the tab's mark.

| Option | Default | What it does |
| --- | --- | --- |
| `signal` | none | Its abort ends this call's wait, which then resolves with the permission as it stands. Under a signal already aborted, nothing waits. |
