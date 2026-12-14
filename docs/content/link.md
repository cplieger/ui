# link

`@cplieger/ui/link`

The verdict on a link a person did not write, such as an agent's answer, a server's answer or a terminal's link escape, before it becomes an `href` or a `src`. It takes no DOM and runs in a worker. [markdown](markdown.md) runs it on every destination, and code that renders no markdown imports it alone.

```ts
import { gate } from "@cplieger/ui/link";

const live = gate(url);
if (live !== null) {
  anchor.href = live.url.href;
}

const inProse = gate(destination, { base: new URL(document.baseURI), mailto: true });
```

## API

`gate(raw, options)` returns a `Gated`, or `null` when it refuses `raw`.

| Option | Default | What it does |
| --- | --- | --- |
| `base` | none | What a relative destination resolves against. Without it, a relative destination is refused. |
| `mailto` | `false` | Admits `mailto:` beside `http:` and `https:`. |

| Field | What it holds |
| --- | --- |
| `url` | The URL the gate checked. Write `url.href` into the attribute, so the browser follows what was checked. |
| `relative` | The destination named no scheme and no host, and was resolved against `base`. |
| `text` | The destination as written, without surrounding whitespace and C0 controls. |

- It admits `http:` and `https:`, and `mailto:` with `mailto: true`. An absolute `http:` URL needs no option.
- It reads `//host/x` as `https:`, with or without `base`.
- It trims surrounding whitespace and C0 controls first, so a scheme hidden behind them is read and refused. The trim takes Unicode whitespace too, such as U+00A0, U+FEFF and U+3000, which is wider than the URL Standard's strip of C0 controls and space.

## What it refuses

- A scheme other than those, such as `javascript:`, `data:`, `file:` or `blob:`.
- A string that holds, after the trim, a C0 control, a C1 control, a bidi control (U+061C, U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069) or a backslash anywhere. The URL parser deletes a tab or newline and reads a backslash as a slash, so `https://git<TAB>hub.com/` would open github.com and `\\evil.example` evil.example. The other controls hide or reorder what the reader sees.
- A URL with user info, an `@` in its authority (after the scheme and its slashes, up to the first `/`, `?` or `#`), such as `https://github.com@evil.example/`, which reads as github.com and opens evil.example. An empty user info, as in `https://@evil.example/`, `https://:@evil.example/` or `//@evil.example/`, is refused too. An `@` in the path, query or fragment, as in `https://example.com/a@b` or `https://example.com/?u=a@b`, is not user info and passes.
- A relative destination with no `base`, one with a `.` or `..` segment written plainly or percent-encoded, since resolving would hide it, and one that `base` resolves to a scheme other than `http:` or `https:`.
- An empty string, and one the URL parser cannot read, such as `https://e.example:99999/`.
