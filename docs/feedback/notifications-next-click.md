# notifications-next-click

`@cplieger/ui/notifications-next-click`

Asks the browser's permission to show notifications on the person's next click, for marotte and web-terminal only. These are the two apps exempt from asking only on a press. Every other app asks from the press with [`askNotifications(event)`](notifications.md), and the [`ask-on-press`](../eslint/eslint.md) lint rule reports each value import of this subpath, in the forms it lists.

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

- **Which toasts count.** A `"browser-or-page"` toast that showed in the page instead does not count, since the person sees it on return. A raise that updated its subject's open toast in the page does not count either. The tab remembers such a toast in `sessionStorage` under `cp-notifications-wanted`, so the mark survives a reload of this tab. Another tab waits for a toast of its own, except one opened from this tab with an opener, which starts with a copy of its mark.
- **Which clicks count.** One capture-phase click listener on `document` serves every waiting call, while at least one waits. It passes by a click a script dispatched, a click with no live user activation, and every click before such a toast. The first click that counts makes at most one request, and every waiting call settles with it.
- **Once per device.** The first ask is remembered in `localStorage` under `cp-notifications-asked`. A later call, in this tab or another, resolves with the permission as it stands. A store that cannot be read or written leaves the device unspent, so a later click may ask again.
- **Meanwhile.** A permission granted or denied before the click, in another tab or the site settings, is answered at the next trusted, activated click with no prompt, whether or not a toast wanted the grant. While a prompt is open, from either function, a new call settles with that prompt's answer, and a joined prompt that decides the permission clears the tab's mark.

| Option | Default | What it does |
| --- | --- | --- |
| `signal` | none | Its abort ends this call's wait, which then resolves with the permission as it stands. Under a signal already aborted, nothing waits. |
