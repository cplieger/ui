# theme

`@cplieger/ui/theme`

A stored theme choice of `light`, `dark` or `system`. The choice is a plain string under the `localStorage` key `cp-theme`, which ui names, so each browser keeps its own choice for the origin and no app chooses a key ([App conventions](../app-conventions.md#theme-storage)). In `system` it follows the OS preference live through `matchMedia`, and every tab follows a choice made in another. The [surfaces guide](../guide/surfaces.md) says when to use it.

## Usage

```ts
import { createTheme } from "@cplieger/ui/theme";

const theme = createTheme();
theme.set("dark");
theme.cycle(); // light -> dark -> system -> light
theme.resolved(); // "light" | "dark" (system resolved to a concrete value)
theme.dispose();
```

Before first paint, an external blocking `<script src>` in `<head>` applies the stored choice. The module imports nothing, so that script loads only this file:

```ts
import { applyTheme } from "@cplieger/ui/theme";

applyTheme();
```

Where the page allows an inline script, `themeInitSnippet` gives the same as a string:

```html
<script>
  /* server-render this: themeInitSnippet() */
</script>
```

## API

- `createTheme(opts?)` returns a `ThemeController` with `get()`, `set(choice)`, `resolved()`, `cycle()`, `getSystem()` and `dispose()`. Each time it applies the theme (when it starts, on `set` and `cycle`, on an OS change under `system` and on a choice from another tab), it repaints the [theme-color metas](#the-theme-color-metas) before `onChange` runs.
- `ThemeOptions` = `{ storage?; attribute?; onChange?; onSystemChange?; signal? }`. Aborting `signal` does what `dispose()` does, and a controller made under an aborted `signal` applies and follows nothing: its `set()` and `cycle()` change only the choice `get()` reads. A page has one live controller: a second `createTheme` disposes the first, whose `set()` and `cycle()` still apply and call its `onChange`. `attribute` defaults to `data-theme` and is set on `<html>` with the resolved value. `onSystemChange(system)` runs on every OS change, whatever the choice, so a label such as "System (now dark)" stays true.
- `applyTheme({ storage?, attribute? }?)` resolves the stored choice once, writes the attribute, repaints the [theme-color metas](#the-theme-color-metas) and returns the value, leaving no listener. A storage error or an unknown value resolves as `system`, and a missing `matchMedia` as `light`. It and `createTheme` resolve the same stored value the same way.
- `themeInitSnippet({ attribute? }?)` returns a self-contained script as a string. Inline it in a blocking `<head>` script so the right theme paints before stylesheets load, a place where a real import cannot run. It repaints the [theme-color metas](#the-theme-color-metas) as `applyTheme` does. The script it returns never throws. A key string in place of the options throws a `TypeError` when the snippet is made.
- Options that carry `storageKey`, which earlier releases took, make `createTheme`, `applyTheme` and `themeInitSnippet` throw a `TypeError`, "The storageKey option was removed, and ui stores the theme under cp-theme". [Upgrading](../migrating.md#the-theme-is-stored-under-uis-own-key) says how to move a choice stored under an old key.

### The `storage` option

`storage` replaces `cp-theme` for a test or a demo that must not keep the choice. `ThemeStorage` is `{ get(): string | null; set(value: string): void }`. Only the default storage follows a choice made in another tab, through the `storage` event, which fires only in the other tabs of the origin. The controller then re-reads and applies the choice, and writes nothing back, so two tabs never echo each other. Resolving the choice, following the OS in `system` and setting the attribute work the same way with either. A `get` or `set` that throws, because storage is blocked, leaves the choice in memory.

## The theme-color metas

webbundle writes two `<meta name="theme-color">` elements into the head of every page it builds, one with `media="(prefers-color-scheme: light)"` and one with `media="(prefers-color-scheme: dark)"`, each carrying that theme's header colour, which the app computes from its seeds with [`cp-shell-colours`](../design-colour.md#the-shell-colours-outside-css). The browser paints its own bar, a phone's status bar or an installed app's title bar, in the colour of the meta whose media matches the OS. `applyTheme`, every apply of a controller and the snippet repaint these metas so the bar shows the theme the page shows:

| Choice | Light meta's `content` | Dark meta's `content` |
| --- | --- | --- |
| `light` | the light colour | the light colour |
| `dark` | the dark colour | the dark colour |
| `system` | the light colour | the dark colour, so the media picks and the bar follows an OS change at once |

Before the first repaint, each meta's `content` is copied into `data-cp-colour`, and every repaint reads that record. A second `applyTheme`, a controller after the prepaint script, or a later document of the page therefore starts from the build's colours, and a `content` changed after the first repaint is put back on the next.

- The prepaint script must come after webbundle's head block. webbundle writes the block right after `<meta charset>`, so a prepaint script anywhere after `<meta charset>` follows it. Loaded before the metas, it repaints nothing until the controller first applies.
- A page without exactly the two metas, such as a test page, the gallery or a page built another way, is left alone: a missing meta, a third `theme-color` meta or a `media` that differs by one character means no meta is written.
- Under `prefers-contrast: more` the header takes darker lightnesses, while webbundle's head block carries one colour per theme, so the bar shows the normal-contrast colour beside a darker header. This is a known limit: `theme-color` paints the browser's own chrome, which WCAG 2.2's contrast criteria do not cover, and the header beside it meets contrast.

## Notes

- The snippet reads `localStorage` directly, because it runs before any module loads.
- The snippet falls back to the OS preference, `prefers-color-scheme`, when storage is unavailable or the value is missing, `"system"` or unknown, and to `light` when the engine has no `matchMedia`. That matches `createTheme`'s default at runtime, so a dark-mode user does not see a flash of the light theme.
- The `attribute` is escaped for an inline `<script>`, so a value containing `</script>` or other HTML-breaking characters is safe.
