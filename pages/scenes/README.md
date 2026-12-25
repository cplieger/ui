# The scenes

What people do with the pages, played on real programs in Chromium, Firefox and WebKit. Each scene has a server and windows of its own, so they run beside each other.

| Set | Played on | Shows |
| --- | --- | --- |
| `own.ts` | an app with screens of its own and a pretended sign-in | lists, items, forms, charts, captions, messages |
| `sign-in.ts` | an app with every library plugged in | joining, signing in, a second step, what is lost and found again |
| `ready.ts` | the same app | people, keys, settings, the first start, copies, jobs, problems, the log |

```sh
npx vitest --run --project scenes                      # Chromium
CPLIEGER_BROWSERS=firefox npx vitest --run --project scenes -t "messages"
SCENE_PICTURES=/tmp/pictures npx vitest --run --project scenes -t "account"
```

They need Go: `setup.ts` builds the program in [`../trial`](../trial), writes the page code of its two apps, and builds their pages. On GitHub the test run builds the program itself, as `cplieger.sseFixture` in `package.json` asks.

A scene says what is wrong in words, `ok(is, "one press, one call")`, and waits for what a page shows, `until("the bell rings", ...)`, never for a time. `check(page, "name")` looks at the whole page: nothing wider than the window, nothing the accessibility checker finds.

On GitHub a scene that fails is played once more. The log then still holds `A scene failed:` with what each window showed and asked for. Such a scene has a fault somewhere, in the page or in itself, until somebody has found it.
