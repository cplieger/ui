# App frame

The frame of a screen: `.cp-app` lays out a header, an optional rail, the work area and a status line. It needs no script. [design.md](../design.md#space-and-layout) gives what each region holds and the width tiers.

## Markup

```html
<div class="cp-app">
  <a class="cp-skip" href="#main">Skip to content</a>
  <header class="cp-header">
    <a class="cp-wordmark" href="/"><span class="cp-mark" aria-hidden="true">R</span>Reel</a>
    <nav class="cp-nav" aria-label="Main">
      <a class="cp-nav-item" href="/library" aria-current="page"><span class="cp-nav-label">Library</span></a>
      <a class="cp-nav-item" href="/activity"><span class="cp-nav-label">Activity</span></a>
    </nav>
  </header>
  <aside class="cp-rail" aria-label="Filters">…the screen's filters…</aside>
  <main class="cp-main" id="main" tabindex="-1">…the work…</main>
  <footer class="cp-status"><span>Synced 2 minutes ago</span></footer>
</div>
```

- `.cp-header`: the mark, the destinations and the global controls, on the shell's colour. Under 40rem its `.cp-nav` becomes the bottom bar.
- `.cp-rail`: the screen's filters, from 60rem up.
- `.cp-main`: the work, at a 90rem measure; `data-width="full"` takes the window.
- `.cp-status`: one line of facts about the whole screen, each a `<span>`.

## The safe areas

A page whose viewport meta carries `viewport-fit=cover`, as webbundle writes it, draws under a phone's notch and home indicator. The frame keeps its content clear of them through three tokens on `:root`, the only place that reads the platform's `env()` insets:

| Token | The inset |
| --- | --- |
| `--cp-safe-left` | `safe-area-inset-left`, the notch in landscape |
| `--cp-safe-right` | `safe-area-inset-right` |
| `--cp-safe-bottom` | `safe-area-inset-bottom`, the home indicator |

The insets are physical sides: `--cp-safe-left` is the left edge in a right-to-left page too. Each is `0px` on a browser with no inset, so the frame draws there as it would without them.

- A region whose padding is a gutter takes the larger of the gutter and the inset, with `max()`: the header, main, the status line, the rail on the side it meets the window and at its foot, and a [gate](../design-account.md#the-gate-page) page on both sides and at its foot. Its background still runs to the window's edge, under the notch.
- An element fixed at a distance from an edge adds the inset to that distance: the skip link, the toast stack and the bottom bar.
- A modal sheet pads the side and the foot it meets; under 40rem every modal dialog pads both sides and its foot.
- The status line's foot clears `--cp-safe-bottom`, except over the bottom bar, whose height already holds it.
- What rests on the window's foot clears the bottom bar, or with none `--cp-safe-bottom`: the [settings](settings.md) save bar sits 12px above the larger of the two, and a docked [list and detail](list-detail.md) detail or [context panel](context-panel.md) is at most the window's height less it.
- The page's `scroll-padding-block-end` is `--cp-safe-bottom`, or the bar's height while the bar shows, so a control Tab reaches stops clear of the home indicator, and a [held list](../data/held-list.md)'s end line and a [feed](../data/feed.md)'s foot pinned on the page rest above it.

An app's own element fixed to the left, right or bottom of the window spends the same tokens for those sides, never `env()`:

```css
.app-dock {
  position: fixed;
  right: calc(var(--cp-space-4) + var(--cp-safe-right));
  bottom: calc(var(--cp-space-4) + var(--cp-safe-bottom));
}
```
