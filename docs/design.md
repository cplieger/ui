# Design language

This page covers the foundations of the design language that `@cplieger/ui/css/system` implements, for type, layout, touch, shape and motion. [Colour](design-colour.md) covers its colours and the [inventory](guide/inventory.md) its elements and classes. One guide per group says which element does which job, such as [layouts](guide/layouts.md), [forms](guide/forms.md), [status](guide/status.md) for loading and notifications, and [overlays](guide/overlays.md), and the inventory links each group's guide. Read this page and the guides before you build a screen with the stylesheet. [Principles](principles.md) covers how the parts are built, and [Accessibility](accessibility.md) the bar every part is built and reviewed against.

[App conventions](app-conventions.md) names the screen paths, settings categories, theme key, words and jobs screen every app shares.

The language is for screens someone works in, such as libraries, queues, settings and logs, so the layout, the navigation and the controls stay the ones people already know.

![A library screen in the dark theme: a header whose status says a full check is working, a filter sidebar with counts, a bar of actions for two selected rows, a notice and a table of entries with coloured verdict chips](images/system-library-dark.png)

## What an app chooses

The stylesheet fixes the controls, the navigation, the type, the spacing, the radii, the control sizes and the motion. An app chooses the rest:

1. Its colour seeds, a hue and a chroma each for its accent, its neutrals and, if it differs, its brand.
2. Which [series colour](design-colour.md#series-colours) each category in its data takes, such as one slot per verdict with `data-series`, and its own tones for states the built-in ones do not name.
3. Which [elements](guide/inventory.md) show its information, such as a bar with the share of each verdict or a track with the steps of a job. These carry most of an app's identity, so give each one a job in the task. A shape the library does not have is [added here](principles.md#apps-describe-the-library-draws), so every app can use it.
4. Its words, so labels, buttons and messages use the app's own vocabulary.

An app that has a look of its own and takes only a part of a page from here, such as its settings, gives that part its colours, type, corners and sizes by the names of [the look of an app](foundations/look.md).

## Set up

1. Import `@cplieger/ui/css/system`. Its `@font-face` rules point at `../fonts/` and its drawn glyphs at `../icons/`, so a bundler that follows `url()`, such as esbuild or Vite, copies those files with the CSS.
2. Put `class="cp"` on `<html>`. Without it the file defines custom properties and fonts and styles only the `.cp-*` classes your markup uses, so an app can adopt it one subtree at a time. A `.cp` subtree takes the page's `color-scheme`, so set `color-scheme` on a page that themes itself, or `data-theme` on the subtree to pin it. Only `.cp` on `<html>` follows the system by default. Inside `.cp`, the `hidden` attribute always hides, even on a class that sets `display`.
3. Set your seeds in your own unlayered `:root`, after the import. The steps are computed on `:root`, so a seed set on another element changes nothing there. To colour one region differently, give it a tone.
4. Set `data-theme="light"` or `data-theme="dark"` on `<html>` before first paint from an external blocking script. `@cplieger/ui/theme` writes this attribute. With no attribute, the page follows the operating system.
5. Call `installPress()` from [`@cplieger/ui/press`](core/press.md) at startup, so a press shows under a finger too, and `installRadioFocus()` from [`@cplieger/ui/radio-focus`](core/radio-focus.md), so Safari keeps the focus ring on a radio the arrow keys reach.
6. Set `lang` on `<html>`, and `dir` when the interface language reads right to left.

```css
:root {
  --cp-accent-h: 255;
  --cp-accent-c: 0.137;
  --cp-neutral-h: 255;
}
```

The pre-paint script of step 4 is an external blocking `<script src>` in `<head>`:

```ts
import { applyTheme } from "@cplieger/ui/theme";

applyTheme();
```

The module imports nothing, so the script carries that one file and nothing else. A bundler that bounds what a script may reach holds it there with an allow list of the one subpath: `Allow: ["@cplieger/ui/theme"]`.

A JSR install reads the stylesheet, fonts and icons from the package files `css/`, `fonts/`, `icons/svg/` and `icons/marks/`.

## Browser floor

ui needs Chrome or Edge 147, Firefox 151 or Safari 26.4, or later. Each is the first version of its engine that ships every capability in the table, by [MDN's compatibility data](https://github.com/mdn/browser-compat-data). Below it, controls lose their sizes, popovers their place or the theme its colours.

| Capability | What needs it | Chrome and Edge | Firefox | Safari |
| --- | --- | --- | --- | --- |
| `contrast-color()` | the text and icons on every solid fill | 147 | 146 | 26 |
| `@scope` | the mark's light and dark drawings, and a list foot's press fill that ties its hover | 118 | 146 | 26.4 |
| Container style queries on custom properties | every size, hit area and hover rule, keyed on `--cp-pointer` | 111 | 151 | 18 |
| Anchor positioning | the place of every popover, menu, tooltip and select panel | 125 | 147 | 26 |
| Invoker commands (`commandfor`) | the openers of menu, popconfirm, panel and anchor | 135 | 144 | 26.2 |
| `light-dark()` | both themes from one declaration | 123 | 120 | 17.5 |
| Relative `oklch()` | the shadows, the backdrop, the done fill and the focus rings drawn from a step | 122 | 128 | 18 |
| `color-mix()` | step 10 of each colour, and the washes and the disabled ink | 111 | 113 | 16.2 |
| Container size queries | the layouts that follow their region's width | 105 | 110 | 16 |

Everything else ui uses, such as `<dialog>`, `popover`, `:has()`, `@starting-style` and `@property`, shipped earlier in all three.

Three capabilities ship later in Firefox, and an engine without them still works:

- `text-box`, in Chrome 133, Firefox 154 and Safari 18.2. Without it, a two-line row, a timeline entry and a badge lay out untrimmed, still usable but taller (a list row under 1px, a title cell without a cover up to 19px), with glyph press areas under 24px and a timeline glyph off its cap band.
- `field-sizing: content`, in Chrome 123, Firefox 152 and Safari 26.2. Without it, [textarea](forms/textarea.md) grows the field from its script.
- `interpolate-size: allow-keywords`, in Chrome 129 and WebKit 27.2, not yet in Firefox (159). Without it, a [disclosure](navigation/disclosure.md), a [table](data/table.md)'s detail row and its batch bar open and shut at once.

The oldest browser on the maintainer's devices is Safari 26.5, on iPadOS 26.5, as of September 2026. A native feature newer than the floor is adopted only after it is checked there.

### Engine workarounds

Each place ui fills an engine's gap is listed here with the condition that removes it. When the floor moves, each row is checked against its condition, and a workaround the engines now cover is deleted with its row.

| Gap | Engine | Where | It goes when |
| --- | --- | --- | --- |
| A stylesheet's font load fires no `loadingdone` ([FontFaceSet.cpp](https://github.com/WebKit/WebKit/blob/a415d9ca9d2394db7ee277be71f8b29b02252f8f/Source/WebCore/css/FontFaceSet.cpp#L262-L282)), so a refit waits on `loading` and `ready` | WebKit 27.2 | `src/core/lifetime`'s `afterFontLoads` (for [overflow](buttons/overflow.md)), [chart](data/chart.md) | `lifetime.test.ts` "sees loadingdone for a face a stylesheet starts", expected to fail in WebKit, passes there |
| The page's `FontFaceSet` wrapper can be collected and made again once no script holds it ([FontFaceSet.idl](https://github.com/WebKit/WebKit/blob/a415d9ca9d2394db7ee277be71f8b29b02252f8f/Source/WebCore/css/FontFaceSet.idl#L33-L36) asks for no reachability through its document), so `afterFontLoads` pins it | WebKit 27.2 | `src/core/lifetime` | `lifetime.test.ts` "runs for a load after a collection" passes in WebKit, over many runs, with the pin removed |
| No `closedby`, so [dialog](overlays/dialog.md) closes a `closedby="any"` dialog on a press outside | Safari before 27.3 | [dialog](overlays/dialog.md) | The floor reaches Safari 27.3 |
| A style query's declarations drop from a restyled child of a `display: contents` parent ([WebKit bug 301871](https://bugs.webkit.org/show_bug.cgi?id=301871), fixed in 313677@main), so the select panel's form draws a box | Safari 26.4 | [select panel](overlays/select-panel.md) | The floor reaches the first Safari with 313677@main. `stated-tier.tier.test.ts` then drops its `display` check |
| An IME's `compositionend` comes before its Enter's `keydown`, with `isComposing` already false ([WebKit bug 165004](https://bugs.webkit.org/show_bug.cgi?id=165004), the fix in [311717](https://bugs.webkit.org/show_bug.cgi?id=311717) reverted in 317127, and no WebKit bug tracking the order yet), so `keyCode` 229 also marks the IME's key | Safari 26.4 | `src/core/ime`'s `isImeKey`, for [combobox](forms/combobox.md) (and the select panel and palette on it), [tokens](forms/tokens.md), [textarea](forms/textarea.md), [press](core/press.md), [shortcuts](overlays/shortcuts.md) and [account](screens/account.md)'s rename | The floor reaches a Safari that orders `compositionend` after the confirming `keydown` by default. No test drives an engine's input method, so typing with a Japanese input method in that Safari shows it |
| A `padding-block` transition starts none, so `table.css` lists `padding-block-start` and `padding-block-end` for the detail row's and the batch bar's glide | WebKit 27.2 | [table](data/table.md) | `table.test.ts` "glides a detail open from nothing" passes in WebKit with `padding-block` in the transition |
| An arrow key's move between radios matches no `:focus-visible` ([RadioInputType.cpp](https://github.com/WebKit/WebKit/blob/a415d9ca9d2394db7ee277be71f8b29b02252f8f/Source/WebCore/html/RadioInputType.cpp#L161): `handleKeydownEvent` calls `setFocusedElement` with default options), so [radio focus](core/radio-focus.md) marks the ring | WebKit 27.2 | [radio focus](core/radio-focus.md) | `radio-focus.test.ts` "leaves the radio the arrow keys reach ringed in every engine" passes in WebKit without `installRadioFocus()` |
| `new Notification()` throws a `TypeError` on Android, which shows a page's notification only from a service worker ([MDN browser-compat-data](https://github.com/mdn/browser-compat-data/blob/main/api/Notification.json), `api.Notification.Notification`), so a toast for a person who is away shows through the registration the page has, a worker controlling it or not, and falls back as the surface table says when it has none | Chrome and Samsung Internet on Android | [toast](feedback/toast.md) | That entry no longer says the constructor throws. `toast.surface.test.ts` "away, with a constructor that throws", "shows through a registration no worker controls, on a constructor that throws" and "falls back where the constructor throws and the page has no registration" then go with the catch |
| An iOS Home Screen app's `new Notification()` shows nothing and throws nothing, firing `error` instead ([Notification.cpp](https://github.com/WebKit/WebKit/blob/edfcd213ac1cae7fdcfabe2d431ba3398fb35bba/Source/WebCore/Modules/notifications/Notification.cpp#L247-L268)), so a toast skips the constructor where `navigator.standalone` is true and shows through the registration the page has, falling back as the surface table says when it has none | Safari on iOS 16.4 to 26.5 | [toast](feedback/toast.md) | A Home Screen app shows a constructed notification. `toast.surface.test.ts` "skips the constructor on an iOS Home Screen page" and "shows through a registration no worker controls, on an iOS Home Screen page" then go with the check |
| A notification shown with a listed one's `tag` does not replace it ([WebKit bug 258922](https://bugs.webkit.org/show_bug.cgi?id=258922)), so a toast shown again through the registration closes its own listed notifications with a lower `rev` | Safari from 16.4 | [toast](feedback/toast.md) | The floor reaches a Safari that replaces by `tag`. `toast.surface.test.ts` "keeps one notification per toast where the browser ignores tag" then keeps only its toast without a subject, whose close stays |

Five gaps have no fill and are recorded so nobody adds one blind:

- Safari focuses no button on a click ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/button#clicking_and_focus)), the platform's convention rather than a bug, so [menu](overlays/menu.md), [popconfirm](overlays/popconfirm.md), the select panel and [overflow](buttons/overflow.md) give focus back to their opener themselves, and iOS Safari applies `:active` to a tap only under a `touchstart` listener, so [press](core/press.md) draws the press. Both stay.
- WebKit 27.2 posts a live region's change when a [relative time](data/relative-time.md) inside it is rewritten, though the time is `aria-live="off"`, since its text-change walk passes over an `off` element to the region above ([AXObjectCache.cpp](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/accessibility/AXObjectCache.cpp)). No test can see what a reader speaks, so this flow is on the [screen reader pass list](accessibility.md#screen-reader-checks), checked by ear with VoiceOver and Safari when the floor moves.
- WebKit 27.2 drops a height's transition from `auto` when `content-visibility` turns `hidden` in the same change, so a [disclosure](navigation/disclosure.md) glides open there and shuts at once, as in Firefox. The snap stays, since a script glide for one engine would bring back the code the CSS glide removed. `disclosure.test.ts` expects it, and fails once WebKit glides a section shut.
- Safari ignores `tag` on a constructed notification too ([WebKit bug 258922](https://bugs.webkit.org/show_bug.cgi?id=258922)), so a repeat on a [toast's](feedback/toast.md) subject through the constructor stacks a second banner there. It stays, since Chromium keys a notification by its tag: closing the replaced one after posting would close the repeat, and closing it before posting would show the repeat as a new banner rather than a quiet replacement.

## Colour

[Colour](design-colour.md) covers the seeds an app sets, the 12 steps and their roles, light and dark, contrast, tones, harmony colours and series colours.

## Type

- Text is Hanken Grotesk. Machine text, such as file names, release names, hashes and offsets, is Atkinson Hyperlegible Mono, a face drawn so that similar letters such as I, l and 1 stay distinct, through `.cp-mono` or `<code>`.
- The fonts cover Latin scripts. Other scripts, such as a Japanese title, use the system's fonts.
- Mono is for machine text only. Labels, numbers and headings stay in the text face.
- There are four sizes: 13px for what stands beside (`--cp-text-xs`), 14px to read (`--cp-text-sm`), 17px for the title of a thing (`--cp-text-lg`) and 24px for the title of a page (`--cp-text-xl`). No sans text is smaller than 13px. Machine text in `.cp-mono` is set at 0.92em of the text around it, because its letters run about 30% wider than the sans at the same x-height.
- Headings are `h1` 24px, `h2` 17px, `h3` (`--cp-text-md`) and `h4` 14px, at one weight (650) and one colour, balanced over their lines. A setup step's `h1`, under its steps on a gate page, is 17px. A [figure's](guide/inventory.md#charts-and-figures) number is 24px.
- Prose lines stop at 68 characters.
- Every figure has the same width, so numbers line up in a column and a count does not move what stands beside it.
- Labels, table heads and captions are sentence case at normal letter spacing, never tracked capitals.

## Space and layout

Spacing steps on a 4px grid, from `--cp-space-1` (4px) to `--cp-space-16` (64px). Space is tight inside a group, wide between groups, and larger above a heading than below it.

`.cp-app` lays out a screen: `.cp-header` for the mark, the destinations and the global controls, `.cp-rail` for filters, `.cp-main` for the work and `.cp-status` for one line of facts about the whole screen, each a `<span>`. A part with `data-state="late"`, for work that has not run when it should have, takes the warning ink and a clock. Main's content keeps a measure of 90rem, centred on a wider window, and `data-width="full"` on `.cp-main` lets a screen that needs the window, such as a wide table, take it. Under 40rem the header's `.cp-nav` becomes a bar fixed at the window's foot, each destination an icon over its word, and the frame leaves room for it. A `.cp-skip` link, the first element of the page, takes a keyboard past the header to `.cp-main`, which carries an `id` and `tabindex="-1"`. The frame keeps clear of a phone's notch and home indicator through the safe-area tokens of [App frame](layout/app-frame.md#the-safe-areas).

The width tiers follow the space in the window, not the device:

| Tier | Window width | Layout | Usually |
| --- | --- | --- | --- |
| Compact | under 40rem | one column, only the mark of the wordmark with the header's toolbar beside it, on a second row when it does not fit, and the destinations in a bar at the window's foot | a phone, or a narrow split window |
| Medium | 40rem to 60rem | no rail, and destinations show their icons without their words | a tablet held upright |
| Expanded | 60rem and up | header, rail, work area and status line | a tablet held sideways, a laptop or a desktop |

Below 60rem, the rail's filters move into a sheet behind a Filters button, as [Dialogs and sheets](guide/overlays.md#dialogs-and-sheets) describes.

Inside a region, an element follows its own box. A heading row's toolbar takes a line of its own once the row is under 40rem wide, in a narrow detail panel as on a phone. A table column carries its priority. In a container under 64rem, `data-priority="low"` columns leave. Under 44rem, `data-priority="mid"` columns leave too. The selection box, the title, the state and the row's action never leave. A table wider than its panel scrolls inside `.cp-panel[data-flush]`. Nothing else is wider than the window at 320px, and nothing is clipped: a word with no break point breaks at the edge of its box, a code block's long line scrolls inside the block, and a button's or chip's words wrap once they would leave their box.

## Touch and mouse

Width and input are separate, since a tablet can have a trackpad and a laptop a touchscreen. The stylesheet sizes controls for a pointer tier. Unless the app states the tier, it is a mouse's while [press](core/press.md#a-mouse-on-a-tablet) sees one in use, as on an iPad with a trackpad, and else the device's primary pointer, the [`pointer`](https://drafts.csswg.org/mediaqueries-4/#pointer) media feature:

| Tier | Controls | Table rows | Hit area |
| --- | --- | --- | --- |
| `fine` or none, such as a mouse, a trackpad or a keyboard | 34px, 26px small | 36px | 24px at least |
| `coarse`, such as a finger | 44px, small too | 48px | 44px at least |

The hit area binds every control, the header's account button and wordmark among them. A link inside a line of text, such as an author's name at the head of an entry, a value in a facts list or a chip's words, is an inline target: it keeps its line's height, which the inline exception of [WCAG 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) allows.

The media feature reports only the primary pointer, as [Media Queries 4](https://drafts.csswg.org/mediaqueries-4/#pointer) defines it. An iPad with a trackpad still reports a finger, and Chromium can miss an attached mouse altogether ([crbug 398065927](https://issues.chromium.org/issues/398065927)), so press sets `data-cp-mouse` on `<html>` once a mouse moves there and takes it away after a tap. A touchscreen laptop whose primary pointer is its trackpad keeps the mouse sizes when tapped.

An app that lets the person choose, such as a touch mode setting, states the tier on `<html>`: `data-pointer="coarse"` gives the finger's sizes and `data-pointer="fine"` the mouse's, whatever the primary pointer, and taking the attribute away returns to the mouse in use or the media feature. The app owns the attribute: it writes it, in its pre-paint script when the choice is stored. ui never writes or stores it, and reads it in one place, the script helper that sizes a [sparkle](core/sparkle.md) for the tier. Any other value states nothing.

Target size and pointer kind are two axes, since the coarse tier also means no hover. `data-targets="larger"` on `<html>` gives the coarse tier's sizes, its control and row heights, hit areas, checkbox, radio and switch sizes and a popup option's height, with any pointer, while hover fills, context-zone selection and an input's text size keep following the pointer. A person's stored choice of larger targets writes it, beside `data-contrast`. ui never writes it, and any other value states nothing.

The tier sets six properties on `:root`. `--cp-pointer` is the pointer kind, `fine` or `coarse`. `--cp-targets` is the tier whose sizes apply, `coarse` under a finger or `data-targets="larger"`. The other four are the sizes `--cp-control-h`, `--cp-control-h-sm`, `--cp-hit-min` and `--cp-row-h`. At the fine tier it also stops the page's overscroll. Every size, hit area and hover rule in the stylesheet follows the tier, so an app reads the six properties and never sets them, on the root or on a subtree. For other sizes under a mouse it sets [`--cp-look-control`](foundations/look.md). A later `:root` value of its own would outrank the tier's on every tier, and a subtree's `--cp-pointer` changes the tier ui's rules see there. An app's own CSS that differs by tier keys on `@container style(--cp-targets: coarse)` for a size and `@container style(--cp-pointer: fine)` for a hover, which any element inside `<html>` can query and which follows a stated tier as ui's rules do, and not on the media feature, which does not. Safari 26.4 can drop such a rule from an element whose parent is `display: contents` when the element restyles ([WebKit bug 301871](https://bugs.webkit.org/show_bug.cgi?id=301871)), so a rule keyed on the tier sits under a parent that draws a box.

Hover styles apply under `@media (any-hover: hover)` while the tier is `fine`, so at the `coarse` tier a tapped control keeps no hover fill. At the `fine` tier a control under a mouse takes it, and on a touchscreen that also reports a hover pointer a tapped control can keep it. Pressed and focus styles apply on every tier. One layer, `press.css`, draws both for every pressable control: under a mouse it lays a wash of the control's own ink over whatever the control paints, as a background layer, and a solid fill steps along its tone instead ([colour](design-colour.md), washes). The wash is a background image, which does not fade, so a hover shows at once. A press scales the control to 97%, except an icon-only button, which takes the deeper wash instead, since a scaled 18px icon blurs on a 1x screen. A checkbox or radio pressed through its label scales to 88% and springs back. At the `coarse` tier an input stays at 16px so iOS does not zoom.

A press is drawn from `:active` and from the `data-cp-pressed` that [press](core/press.md) sets, since iOS Safari gives a tapped control no `:active`. Controls take `touch-action: manipulation`, so a fast second tap never zooms the page.

## Shape and depth

- Radii are 9px for controls, 14px for surfaces, 12px for what opens, 6px for a chip and 3px for a small piece such as a bar. A child inside a padded parent takes the parent's radius minus the padding, so nested corners stay concentric.
- A bar that measures in a line, a meter, a progress bar, a step track's steps, a ranked bar or a loading row's bar, is one drawing: 8px tall (`--cp-bar-h`) with 3px corners (`--cp-radius-bar`) on the neutral fill, its value square inside it. The share bar, which a pointer reads part by part, keeps a figure's 24px with the same corners and fill.
- An in-flow surface separates from its neighbour by a fill step or one line, never both. Panels, figure tiles, accordions, a list-detail's detail, boxed lists and scroll regions stand on the page in the raised colour with no line, and inside another surface they are one line with no fill. Both are in `panel.css`.
- A wide soft shadow under a thin line (`--cp-shadow-overlay`) marks an overlay a gesture opened, such as a menu, a dialog or a toast. A small one (`--cp-shadow-knob`) lies under a piece that slides on its track, such as a knob. Nothing else has one.
- No surface, row or notice carries a coloured leading edge. A state is a tinted fill, a glyph and a word.

## Motion

Motion shows what changed.

| Token | Value | Use |
| --- | --- | --- |
| `--cp-dur-micro` | 140ms | colour and fill changes |
| `--cp-dur-press` | 60ms | a press going down and coming back |
| `--cp-dur-short` | 160ms | small movements, a popover opening |
| `--cp-dur-medium` | 220ms | what slides, such as a caret or a message |
| `--cp-dur-long` | 300ms | a surface that opens, a view transition between screens |
| `--cp-dur-close` | 200ms | a surface that closes |
| `--cp-dur-exit` | 120ms | anything small that leaves |
| `--cp-dur-draw` | 360ms | a mark that is drawn, such as a tick |
| `--cp-dur-place` | 420ms | a row on its way to another place |
| `--cp-dur-slow` | 560ms | a bar that fills, a colour that goes back to rest |
| `--cp-dur-glow` | 1600ms | a chip or a row that lights up once |
| `--cp-dur-grace` | 300ms | the wait before something the pointer left closes, such as a tip, kept under reduced motion |
| `--cp-dur-spring` | 420ms | a spring, such as a switch's thumb, a checkbox's turn or a radio's dot |

- Entrances ease out (`--cp-ease-out`), exits ease in (`--cp-ease-in`) and are shorter. A move between two places eases out too.
- `--cp-ease-spring` is a spring sampled into `linear()` that overshoots about 13%, for something that travels or settles, such as a sliding pill or a dialog. A spring never plays on an undo path, which eases out instead. `--cp-ease-bounce` overshoots about 27%, for a mark that pops in, such as a radio's dot.
- Movement animates `transform` and `opacity`, and a width only where an element makes room for new content, such as a confirm button gliding to its new words or a filter chip's check sliding in. Colour, fill and border changes take `--cp-dur-micro`, except a control's own state, whose colour follows its motion: a switch's track and the fill of a checkbox, a radio or a filter chip take `--cp-dur-short`. A done fill, on a confirm button or Copy, flashes in within 160ms and fades back over 600ms. A `.cp-progress` fill glides to each step over 480ms, except in Firefox, which moves a native progress bar's fill at once. Done fades it to the success solid over 500ms once the last step has arrived, and its check pops in on `--cp-ease-bounce`. A chip whose state changes while the person watches shows its tone's solid at 110% and fades back to its wash from the first fifth of 900ms, through `flashChip` from [chip](feedback/chip.md). List the properties, never `transition: all`.
- Nothing animates on load, on scroll, or on an action repeated all day, such as typing or switching tabs: a tab's panel appears at once, and only the pill under the selected tab slides. A detail or dialog a page loads with already open appears without its entrance, as [List and detail](layout/list-detail.md) shows. There are two exceptions. An empty state's floating glyph (`.cp-float`) rises and settles once as the empty state appears, over 4.8 seconds, to draw the eye to the state's one action, then rests. A boot screen's status line (`.cp-gate`'s `p[role="status"]` after its `.cp-loader`) waits 1.5 seconds, so a quick load shows only the shape, then fades in and rises 0.25rem over 400ms. It stands still under reduced motion.
- A `.cp-dialog` fades in and settles from 96% on `--cp-ease-spring` over `--cp-dur-medium`, rising from the bottom edge in the compact tier, and fades out over `--cp-dur-short`. A docked detail slides in from the inline end over `--cp-dur-medium`. A sheet slides in from the inline end over `--cp-dur-long` and out over `--cp-dur-close`. A popover grows out of its button over `--cp-dur-short` and shrinks back over `--cp-dur-exit`, and a tip fades in and out over `--cp-dur-exit`. A dialog's backdrop darkens with the dialog, over `--cp-dur-medium`, and lifts over `--cp-dur-short`. A row the person adds to a list, such as a rule or a pair of fields, fades in and settles 4px over 200ms. The items of a list the person reorders slide aside over `--cp-dur-medium` on `--cp-ease-move`, and the one a drag lifted follows the pointer.
- In a live list or table body, the rows that stay glide from their old places to their new ones over `--cp-dur-place` on `--cp-ease-out`, one curve for a held list, a keyed list, a sort and a reorder's neighbours. A row that arrives takes `data-cp-added`, fades in and settles 4px down. A row that goes takes `data-cp-leaving`, fades out over `--cp-dur-exit`, and the rows after it close up. Nothing glides on the first paint, while the list is `aria-busy="true"`, or in a grid of tiles. Under reduced motion the rows land at once and the fades stay.
- A route change cross-fades through `@cplieger/ui/view-transition`. Inside `.cp`, the stylesheet gives it `--cp-dur-long`. A theme change from a theme toggle grows the new look in a circle from the button over 480ms instead, through `viewTransition(fn, { from })`, and cross-fades under reduced motion.
- Under `prefers-reduced-motion: reduce`, presses do not scale, a flashing chip keeps its colour and does not grow, the skeleton, `spinner-arc` and an empty state's floating glyph stand still, a `.cp-loader` and a refreshing region's line pulse twice instead of moving, on the one `cp-busy-pulse`, then rest, a `.cp-progress` fill jumps to each step and its check only fades in, medium, long and spring durations drop to `--cp-dur-short`, both springs ease out, a dialog, a docked detail, an added row or a leaving toast only fades, a roll's lines cross-fade in place, and reordered items move at once. Motion played in script takes these same tokens and swaps, so it fades where CSS motion fades. A loop that runs longer than 5 seconds has a pause control.
- A busy indicator stops moving within 5 seconds and rests on the frame it started from, while `aria-busy` and its words keep saying the work runs: `spinner-arc` turns six times in 4.8 seconds (`--cp-spin`), and a skeleton fades out and back once, in 3.2 seconds.
- A pulsing or beating mark is for something that is live right now, such as a running check. A static state stays still.

## Components

The [inventory](guide/inventory.md) lists every element and class the library ships, by group, and what each is for.

## Icons

Icons come from `@cplieger/ui/icons`, which holds Lucide's drawings plus a few of its own (filled pin, heart, funnel and tag, and `spinner-arc`), all drawn with a 2.25-unit stroke on a 24-unit grid and painted in the text colour. At the 18px `ui` size that stroke is 1.7px, which a 1x screen still draws solid, so an icon holds the weight of a medium label beside it. Sizes are `inline` (1em), `sm` (14px), `ui` (18px), `lg` (24px) and `hero` (48px), the tokens `--cp-icon-sm`, `--cp-icon-ui`, `--cp-icon-lg` and `--cp-icon-hero`, and every glyph the stylesheet draws, a `.cp-icon` or a chevron, check or clock it paints itself, takes one of them: `sm` beside small text, such as a chip's, a state's or a breadcrumb's. Only a cover's glyph is sized as a share of its box. An icon is decorative. The control that holds it carries the name, and every icon-only control, links and tabs included, has an accessible name and a tooltip with the same words. A drawing whose name ends in `-left` or `-right` faces the other way in a right-to-left context.

## Reference screens

The pages in `docs/system/` render the screens on these pages, on the [settings page](guide/layouts.md#settings) and on the [account screens](guide/screens.md) from the shipped stylesheet, with no script. After a change to the stylesheet, the pages, the fonts or the icons, run `npm run system:screens` to capture them again into `docs/images/`, and a test fails until you do.

![A subtitle item page in the light theme: a terracotta header, breadcrumbs, tabs, a neutral notice and a table of episodes with subtitle states and skeleton rows](images/system-item-light.png)

![The library screen on a phone in the dark theme: the mark, the status saying Working and the header's controls on one row, a full-width toolbar, a table of title, verdict and action, and the destinations in a bar at the foot, each an icon over its word](images/system-library-phone.png)

![The item page on a tablet held upright, with touch-sized controls and no sidebar](images/system-item-tablet.png)

![Buttons including a busy one, fields with errors, chips, notices including an error summary, tabs, a progress bar, a skeleton, an empty state, a filter sheet, list rows and a conversation in the dark theme](images/system-parts-dark.png)
