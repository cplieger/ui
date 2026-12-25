# markdown

`@cplieger/ui/markdown`

Markdown that a person did not write, such as an agent's answer or a message body, rendered as the design language's prose. Code blocks are coloured by [highlight](highlight.md) and carry Copy, and wide tables scroll in their own box. No text can produce HTML or script, a navigation to a scheme outside `http:`, `https:` and `mailto:`, or an image fetch the app did not ask for. The [text guide](../guide/text.md) says when to use it.

The subpath imports `@cplieger/reactive/dom`, so install [`@cplieger/reactive`](https://github.com/cplieger/reactive) 3.0.0-dev.11 or later, an optional peer of ui, beside ui.

```html
<div class="cp-prose" id="answer"></div>
```

```ts
import { createMarkdownStream, renderMarkdown } from "@cplieger/ui/markdown";

renderMarkdown(answer, message.body, { headingLevel: 4, signal: view.signal });

const stream = createMarkdownStream(answer, { base: document.baseURI, signal: view.signal });
events.addEventListener("delta", (e) => stream.write(e.data));
events.addEventListener("done", () => stream.end());
```

- `renderMarkdown` and a stream render after what the host holds. To render again, empty the host first.
- Load the stylesheet, `@cplieger/ui/css/system`, with the `fonts/` and `icons/` folders beside it as the package ships them: it styles the prose, draws the code block's `copy` and `check` icon spans from the [icon list](../foundations/icons.md), and colours the code. Without it the code block shows its Copy button with two empty icons.
- Put `.cp-prose` on the host. The renderer sets no class inside it beyond the code block's, the table region's and the table's, so the stylesheet styles every element from outside. Its blocks sit at least one em apart, so two paragraphs are 2.5 times the text size apart, top to top.
- The markup carries no `style` attribute, so it renders under a `style-src 'self'` policy.

## Options

| Option | Default | What it does |
| --- | --- | --- |
| `base` | none | What a relative destination resolves against. Without it, a relative destination is refused. Pass `document.baseURI` to keep the page's own links. |
| `urls` | none | `(url, raw, kind)` runs after the gate for every `href` and `src`, `kind` being `"href"` or `"src"`. Return `false` to refuse. It cannot admit what the gate refused. |
| `withhold` | `payloadShaped` | Which links that leave the page's origin render without `href`, as [Withheld links](#withheld-links) describes. `false` turns it off. |
| `images` | `"link"` | `"link"` renders an image as a link to its source. `"load"` renders an `img`. |
| `hooks` | none | The app's own elements, as [Hooks](#hooks) describes. |
| `maxBytes` | 1 MiB | The text read, in UTF-8 bytes, across every write of a stream. Past it the text is cut at a code point, and one line at the cut says so, naming the limit in binary units in the host's language: "The text stops here, after its first 1.0 MiB." |
| `signal` | none | Aborting it ends the watch on each code block's `pre` and table region, which then carry no tab stop. In a stream it also drops its queue, runs no further hook and ignores a later write. |
| `highlight` | on | `false` leaves code blocks uncoloured. |
| `headingLevel` | `1` | The element `#` renders as, 1 to 6. Deeper headings shift by the same amount and stop at `h6`, so text inside a page's own `h3` can start at `h4`. |

A `headingLevel` or `maxBytes` out of range throws a `RangeError`, and a `base` that is not a URL a `TypeError`.

## What renders

| Markdown | Element |
| --- | --- |
| paragraph, heading, blockquote, rule, line break | `p`, `h1` to `h6`, `blockquote`, `hr`, `br` |
| emphasis, strong, strike, inline code | `em`, `strong`, `del`, `code` |
| list, task | `ul`, or `ol` with `start`. Once its numbers reach 10, an `ol` also gets `data-cp-digits`, the digit count of its widest number, which `.cp-prose` widens the marker gutter by. A hand-written `ol` can carry it too. A task's box is a disabled `input type="checkbox"` named "Task item", and a list holding one gets `role="list"`, since a task item draws no marker and WebKit reads a list with no markers as a group |
| table | `div.cp-table-scroll > table.cp-table`, the one [table](../data/table.md), its region the host's direct child. Each cell's alignment is in `data-align="start"`, `"center"` or `"end"`. Every body row has the header's cell count, padded with empty cells or cut. A column whose every filled body cell is a number, such as `1,024`, `−3.5` or `12%`, carries `data-col="num"` on each of its cells, its header included, and loses it on every cell once a row, streamed later included, holds words there; so a `---:` column of sentences stays a wrapping column. A cell of running text carries `data-cp-wrap`, which keeps it at a readable width once the table is wider than its box and scrolls, and a short cell, under 24 characters such as a size or a date, carries `data-cp-line`, which keeps it on one line. Every cell sits in the middle of its row's height |
| link, bare URL, email | `a` |
| image | `a`, or `img` in `"load"` mode |
| equation | `code` with `data-math="inline"` or `"block"`, the TeX as its text |
| fenced or indented code | the code block, where a fence is three or more backticks or tildes |

Raw HTML in the text is shown as text, with two exceptions: `<br>`, `<br/>` and `<br />` are a line break, and an HTML comment is dropped with everything in it. Inline, `<!--` up to the first `-->` in its paragraph is dropped, as CommonMark 0.31.2 defines a comment, and with no `-->` there it is text. The paragraph ends where CommonMark ends it, at a blank line or at a line that opens a block, such as a heading, a quote, a fence, a rule or a list item; a heading or a table cell ends the comment with its line or its cell, where an escaped pipe or one in a code span stays in the cell. An email autolink such as `<!--x@y.example>` is a link, not the start of a comment. A line opening with `<!--` drops through the `-->`, and the rest of that line, its indent included, is read as a new line, unlike a CommonMark HTML block, which keeps the rest of that line; the line after it continues its blockquote or list item only with that container's marker or indent. With no `-->`, it drops to the end of its blockquote or list item, or of the text when it has none. Inside one of CommonMark's other HTML blocks, from a line opening with `<pre`, `<script`, `<style`, `<textarea`, `<?`, `<!` and a letter, `<![CDATA[`, or a block tag such as `<div>`, up to that block's end, a comment is text like the rest of the block. A comment's spelling is not a comment in code, where it is code, nor in a link destination or title, where it is part of the URL or the title; a code span that never closes is text, and a comment in it is dropped. A character reference is decoded once, HTML 4.01's named set, and never read again as markup.

### The code block

```html
<div class="cp-code" data-variant="block">
  <div data-part="bar">
    <span data-part="lang">Go</span>
    <div data-part="actions"><button class="cp-button cp-copy" type="button" data-variant="quiet" data-size="sm">…Copy</button></div>
  </div>
  <pre><code class="language-go">…</code></pre>
  <span class="cp-help" hidden></span>
</div>
```

- The block is built when the fence opens, and its text streams into `code`. It is coloured once, when the fence closes or at the end.
- An indented fence's indent is taken off each of its lines, so the code and what Copy copies are the code as written. A fence in a list item or a blockquote stays in it, across blank lines in the item.
- The fence's language is the first word of its info string, kept only if it matches `[A-Za-z0-9_+.#-]{1,32}`. The label is the language's name, such as "TypeScript" for `ts`, or the tag as written when the highlighter does not know it. A fence with no tag is coloured and labelled by [`detectLanguage`](highlight.md#detection), and stays plain when detection is unsure.
- Copy is [copy](../forms/copy.md) on the block's code. Its hint is inside the block, so a hook that replaces the block takes it too.
- Add an app's buttons to `[data-part="actions"]`, each a `.cp-button` with `data-variant="quiet"` and `data-size="sm"`, from the `code` hook.
- Long lines scroll instead of wrapping, since a wrapped command reads as two. While they overflow, the `pre` carries `role="region"`, `aria-label="Code"` and `tabindex="0"`, as the table region does.
- Written by hand with no bar, the block is its `pre` alone, as on a page that runs no script and so has no Copy: one click selects the whole code, so the platform's copy takes all of it. Give that `pre` `tabindex="0"`, since no script adds the tab stop when it overflows.

### The table region

A table sits in a `div.cp-table-scroll` that scrolls it inside its own box. While the table overflows, the region carries `role="region"`, `aria-label="Table"` and `tabindex="0"`, since Safari makes no scroller focusable on its own. All three come off when the table fits and focus is off the region. This is [table](../data/table.md#scroll-panel)'s `enhanceScrollRegion`, the watch every scroller in the library takes; a page that writes a `.cp-table-scroll` round its own table calls `enhanceScrollRegion(region)` from `@cplieger/ui/table` for the same stop.

## Safety

- Every `href` and `src` goes through the `gate` of [`@cplieger/ui/link`](link.md) before anything resolves it, with `mailto: true`, and with `base` when the caller passes one. [What it refuses](link.md#what-it-refuses) lists the rules.
- The element gets the URL the gate checked. A relative destination keeps its own text when the document's base resolves it to the same URL.
- A refused destination gets no `href` and no `src`, so the link's words are plain text. `.cp-prose` styles an `a` without `href` as body text, so it never looks live.
- Links get `rel="noopener noreferrer nofollow"`. Every `http:` or `https:` link opens in a new tab, unless it only moves within the page it is on, so a click never loses a live feed or an unsent draft. A fragment that `base` or a `<base>` element sends to another document opens a new tab too.
- No path in either subpath turns a string into markup, and a test fails on any.
- Parsing takes time in line with the text's length, whatever its shape.
- Send `X-DNS-Prefetch-Control: off` with a page that renders agent text, since a browser may resolve a link's host before any click.

### Withheld links

A link can carry data out in its address, and a person who clicks it sends that data. `withhold` judges each `http:` or `https:` link that leaves the page's origin. A relative, same-origin or `mailto:` link is never withheld. A matched link renders with no `href`, marked `data-cp-withheld`, and shows its destination after its words in a `[data-part="dest"]`, so the person can read it and copy it.

The default, `payloadShaped(url)`, is exported. It flags a query and fragment, or a user name and password, holding 200 characters, 21 percent escapes in a row, a base64 run of 40 characters or a credential such as an AWS key id, a GitHub token or a private key header. It flags a host over 100 characters, a host holding a credential, or a label of 32 letters and digits with a digit among them, the shape of data encoded into a DNS name. It does not read the path, where commit hashes and long names are ordinary. It is a heuristic: it catches the common shapes and promises nothing beyond them. Pass your own predicate for a stricter rule.

### Images

- In `"link"` mode an image is a link to its source, named by its alt text, or by the source's host and path when alt is empty.
- In `"load"` mode the gate, `urls`, `withhold` and the `image` hook decide before the `img` gets a `src`, so an image a hook replaces is never fetched. The `img` gets its `src` when the hook keeps it, returns it or returns a wrapper holding it. A kept `img` has `referrerpolicy="no-referrer"` and `loading="lazy"`. A source `urls` refuses as `"src"` renders the link form, its `href` checked again as `"href"`. A withheld source renders the withheld link form.
- A source the gate refuses renders its alt text, or "Image", as plain text.

## Hooks

```ts
renderMarkdown(answer, text, {
  hooks: {
    link: (n) => (isFilePath(n.raw) ? fileLink(n.raw) : undefined),
    code: (n, block) => {
      if (n.lang === "sh" && n.closed) {
        block.querySelector('[data-part="actions"]')?.append(runButton(n.text));
      }
    },
    math: (n, el) => mathElement(n.tex, n.display),
  },
});
```

| Hook | It gets | Then |
| --- | --- | --- |
| `link` | `{ url, raw, title, withheld }`, the `a` | `url` is the gated URL, or `null` when refused. `raw` is the destination as written, decoded once. |
| `image` | `{ url, raw, alt, title }`, the link form or the `img` without `src` | Return your own `img` for another `src`. |
| `code` | `{ lang, text, closed }`, the `.cp-code` | `lang` is the tag as written. `closed` is false for a fence the text never closed. |
| `math` | `{ tex, display }`, the `code[data-math]` | |
| `block` | each completed top-level block | Runs after that block's own hook, with what the hook left. |

- A hook returns nothing to keep the element, or a node that takes its place. To wrap, return a new element holding the one you got. What a hook returns is your code and goes in as it is.
- The element is attached to its parent when its hook runs. Inner hooks run before `block`. A hook may move or replace nodes itself and return nothing.
- `renderMarkdown` and a stream's `end()` close every open token and run its hooks, so the last block is decorated too.

## Streaming

`createMarkdownStream(host, options)` returns `{ write, flush, end }` and takes three more options:

| Option | Default | What it does |
| --- | --- | --- |
| `flushIntervalMs` | `200` | How long a write waits before it is parsed. `0` parses on write. |
| `text` | none | `(parent, node)` runs for each text node, attached as `parent`'s last child, inside code and math too, such as for a fade or a caret. What it returns takes the node's place. |
| `moved` | none | `(el)` runs before an inline token the text never closed gives its children back to its parent, so a fade or a caret on them can follow. |
| `onSlice` | none | `(host)` runs after each slice is parsed. |

- What is queued is parsed in slices of 4096 characters, one task each, so a large flush never holds a frame. `flush()` parses the first slice at once.
- Emitted content never changes, and a completed block is never rendered again.
- `end()` parses what is queued, closes every token and shows the truncation line if `maxBytes` cut the text. A second `end()` does nothing.
- A hook may call `write` or `end`. A write is queued after the text being parsed, and an `end` runs once that text is parsed. Inside `end()` too, what a hook writes as the last block closes is parsed before `end()` returns.
- A hook that throws ends its slice there, and the rest of that slice is dropped. The next write is parsed as usual.
- A hook that throws inside `end()` ends the stream with what was rendered, and the error reaches the caller of `end()`. Later writes and `end()` calls do nothing.

## In a worker

The parser and `createRecorder` take no DOM. A worker parses and posts each batch of operations, and the page replays them into one sink. The sink gates every operation it gets, so the safety rules hold whatever sends them.

```ts
// worker.ts
import { createParser, createRecorder } from "@cplieger/ui/markdown";
import type { Op } from "@cplieger/ui/markdown";

const ops: Op[] = [];
const parser = createParser(createRecorder(ops));
self.onmessage = (e: MessageEvent<string | null>) => {
  if (e.data === null) {
    parser.end();
  } else {
    parser.write(e.data);
  }
  self.postMessage({ ops: ops.splice(0), done: e.data === null });
};
```

```ts
// page.ts
import { createDomSink, replay } from "@cplieger/ui/markdown";
import type { Op } from "@cplieger/ui/markdown";

const sink = createDomSink(answer, { base: document.baseURI, signal: view.signal });
worker.onmessage = (e: MessageEvent<{ ops: Op[]; done: boolean }>) => {
  replay(e.data.ops, sink);
  if (e.data.done) {
    sink.end();
  }
};
worker.postMessage(chunk); // each chunk as it arrives, then null
```

- A link's `href` is read when the link closes, so a batch may end anywhere.
- `createDomSink` does not apply `maxBytes`: cut the text in the worker before it reaches the parser.
- `replay` skips an operation of any other shape.
