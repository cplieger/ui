# worker

`@cplieger/ui/worker`

What a service worker calls for its pages' toasts. A click on a toast's browser notification shown through the page's service-worker registration reaches the worker, not the page, so the worker hands it back to the page that raised the toast. The module imports nothing but the two names it shares with the page, and names only types the DOM and WebWorker libs both declare, so it type-checks in a worker compiled with `lib: ["ESNext", "WebWorker"]`. The app shell cache and the update prompt are not built yet.

## Usage

```ts
// sw.ts
import { toastClicked } from "@cplieger/ui/worker";

declare const self: ServiceWorkerGlobalScope;

self.addEventListener("notificationclick", (event) => {
  if (toastClicked(event)) {
    return;
  }
  // The worker's own notifications, such as its push notifications.
});
```

## API

- `toastClicked(event)` takes a `notificationclick` event, or any `{ notification: { data, close() }, waitUntil(promise) }`, and returns a boolean at once.
- For a notification a [toast](../feedback/toast.md) showed, which carries the `cp-toast` marker in its `data`, it closes the notification and returns true. Inside `waitUntil`, it posts the click to every window client, controlled or not, and the page that raised the toast answers, runs the toast's `open` and closes the toast. The worker then focuses that page's window.
- It waits at most one second for the answer. When the page that raised the toast is gone, it opens and focuses nothing.
- For any other notification it does nothing and returns false, and the handler goes on with its own.
- The page listens for the click from its first toast shown through the registration, never at import.
