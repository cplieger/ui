# pages

`@cplieger/pages` builds the web interface of an app from JSON files that describe its pages. A checker holds these files against the app's OpenAPI document and its generated TypeScript client, and names everything that does not fit. A Vite plug-in then builds the app, drawn with [`@cplieger/ui`](https://github.com/cplieger/ui), so a normal page needs no HTML, CSS or browser script of yours.

## Install

```sh
npm i -D @cplieger/pages@dev @cplieger/ui@dev @cplieger/access@dev @cplieger/httpwire@dev @cplieger/reactive@dev vite@8
```

All but the first are its peers, so name them yourself. This package and `@cplieger/ui` come out together under one version: take the same one of both.

## One small app from nothing

This app shows a list of books with a search line, and a page for each book. It has nine files in one folder.

Your API comes first. `openapi.json` describes two calls. Each has an `operationId`, by which the pages name it.

`openapi.json`

```json
{
  "openapi": "3.1.0",
  "info": { "title": "shelf", "version": "1.0" },
  "paths": {
    "/api/books": {
      "get": {
        "operationId": "books.list",
        "parameters": [{ "name": "q", "in": "query", "schema": { "type": "string" } }],
        "responses": {
          "200": {
            "content": {
              "application/json": { "schema": { "$ref": "#/components/schemas/BookList" } }
            }
          }
        }
      }
    },
    "/api/books/{id}": {
      "get": {
        "operationId": "books.get",
        "parameters": [
          { "name": "id", "in": "path", "required": true, "schema": { "type": "string" } }
        ],
        "responses": {
          "200": {
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/Book" } } }
          }
        }
      }
    }
  },
  "components": {
    "schemas": {
      "BookState": { "type": "string", "enum": ["unread", "read"] },
      "Book": {
        "type": "object",
        "required": ["id", "title", "author", "state", "added_at"],
        "properties": {
          "id": { "type": "string" },
          "title": { "type": "string" },
          "author": { "type": "string" },
          "state": { "$ref": "#/components/schemas/BookState" },
          "added_at": { "type": "string", "format": "date-time" }
        }
      },
      "BookList": {
        "type": "object",
        "required": ["items", "total"],
        "properties": {
          "items": { "type": "array", "items": { "$ref": "#/components/schemas/Book" } },
          "total": { "type": "integer" }
        }
      }
    }
  }
}
```

In a Go app, [wiregen](https://pkg.go.dev/github.com/cplieger/go/wiregen/v3) writes both that document and the client below. Here the client is written by hand, so that you can try the app without a Go server. [The API behind the pages](docs/api.md) says what the pages need of both.

`web/api/client.gen.ts`

```ts
const booksListCodes = [] as const;
const booksGetCodes = ["not_found"] as const;

export const WIRE_VERSION = "1.0";

const get = (
  name: string,
  route: string,
  codes: readonly string[],
  pathOf: (args: Readonly<Record<string, unknown>>) => string,
) => ({
  request: (args: Readonly<Record<string, unknown>>) => ({
    method: "GET",
    wire: WIRE_VERSION,
    operation: name,
    route: `GET ${route}`,
    path: pathOf(args),
    answers: { 200: { body: "json" } },
    codes,
    noEffect: [],
    preLookup: [],
  }),
  decode: (value: unknown) => value,
});

export const booksListEndpoint = get("books.list", "/api/books", booksListCodes, ({ q }) =>
  q === undefined ? "/api/books" : `/api/books?q=${encodeURIComponent(String(q))}`,
);
export const booksGetEndpoint = get(
  "books.get",
  "/api/books/{id}",
  booksGetCodes,
  ({ id }) => `/api/books/${encodeURIComponent(String(id))}`,
);
```

The app itself is four files. `app.json` holds its name and its menu.

`web/app.json`

```json
{
  "format": 1,
  "name": "Shelf",
  "menu": [{ "page": "books", "icon": "book-open" }],
  "looks": {
    "BookState": {
      "unread": { "tone": "accent" },
      "read": { "tone": "success" }
    }
  }
}
```

A page says what it reads under `data`, what it shows under `pieces`, and where that stands under `zones`. A text such as `"/title"` is a field of the answer or of the row.

`web/pages/books.json`

```json
{
  "page": "books",
  "at": "/books",
  "title": { "words": "books.title" },
  "data": { "books": { "call": "books.list", "address": ["q"] } },
  "pieces": {
    "filters": { "piece": "filters", "data": "books" },
    "list": {
      "piece": "list",
      "as": "table",
      "data": "books",
      "key": "/id",
      "columns": [{ "title": "/title", "line": "/author" }, "/state", "/added_at"],
      "go": { "page": "book", "with": { "id": "/id" } },
      "empty": { "words": "books.empty" }
    }
  },
  "zones": { "zone": "aside", "side": "filters", "main": "list" }
}
```

`web/pages/book.json`

```json
{
  "page": "book",
  "at": "/books/:id",
  "title": { "field": "/title", "of": "book", "else": { "words": "book.title" } },
  "data": { "book": { "call": "books.get", "with": { "id": { "path": "id" } } } },
  "pieces": {
    "head": { "piece": "head", "data": "book", "back": { "page": "books" }, "state": "/state" },
    "facts": { "piece": "facts", "data": "book", "items": ["/author", "/added_at"] }
  },
  "zones": { "zone": "stack", "of": ["head", "facts"] }
}
```

Every word stands in one file, by its key.

`web/words/en.json`

```json
{
  "pages": {
    "books": { "title": "Books", "empty": "No book matches." },
    "book": { "title": "Book" }
  },
  "values": { "BookState": { "unread": "To read", "read": "Read" } },
  "fields": {
    "books.list": { "q": "Search titles" },
    "Book": { "title": "Title", "author": "Author", "state": "State", "added_at": "Added" }
  }
}
```

Three files are left: the package, Vite's configuration and a server to try the app with.

`package.json`

```json
{
  "name": "shelf",
  "private": true,
  "type": "module"
}
```

`vite.config.js`

```js
import { pages } from "@cplieger/pages/vite";

export default {
  plugins: [pages()],
  server: { proxy: { "/api": "http://127.0.0.1:8080" } },
};
```

`server.js`

```js
import { createServer } from "node:http";

const books = [
  { id: "1", title: "Middlemarch", author: "George Eliot", state: "read", added_at: "2026-03-02T18:00:00Z" },
  { id: "2", title: "The Waves", author: "Virginia Woolf", state: "unread", added_at: "2026-11-20T09:30:00Z" },
];

createServer((request, response) => {
  const { pathname, searchParams } = new URL(request.url, "http://127.0.0.1");
  const asked = (searchParams.get("q") ?? "").toLowerCase();
  const items = books.filter(({ title }) => title.toLowerCase().includes(asked));
  const book = books.find(({ id }) => pathname === `/api/books/${id}`);
  const answer =
    pathname === "/api/books"
      ? { items, total: items.length }
      : (book ?? {
          code: "not_found",
          message: "no such book",
          remediation: "ask for another one",
          request_id: "1",
        });
  response.writeHead("code" in answer ? 404 : 200, {
    "Content-Type": "application/json",
    "Wire-Version": "1.0",
  });
  response.end(JSON.stringify(answer));
}).listen(8080, "127.0.0.1");
```

Run the install command in this folder, then start both programs, each in a terminal of its own:

```sh
node server.js
npx vite
```

Open the address that Vite prints. You should see the two books.

## Check the pages

```sh
npx cplieger-pages check web --api openapi.json --client web/api/client.gen.ts
```

The command prints one line for each fault, then their number. It ends with exit code 1 when there is a fault, so a CI job stops on it. With `--plan <file>` it also writes what the browser draws from, once there is no fault.

A line names the file in `web/`, the place in it and what is wrong. If the title column of `books.json` had `"line": "/autor"`, the command would print this:

```text
pages/books.json /pieces/list/columns/0/line/0: /autor: there is no "autor"; there is id, title, author, state, added_at
1 fault
```

A line with `(note)` stops nothing and is not counted.

The build and the dev server run the same check. They alone look at the logo, the icons and the colours, since these need Vite.

A few things a page may say are not drawn by this version. The command names each as a fault, with `this cannot be drawn yet`. [Not drawn yet](docs/pages.md#not-drawn-yet) lists them.

## Build and develop

`npx vite build` checks the app, then writes it to `dist/`, or to the folder in Vite's `build.outDir`. Each build first deletes `index.html`, `bundle.json`, `assets/` and `licenses/` in that folder. If anything else is there, other than a `.gitignore`, the build stops and deletes nothing.

The folder holds `index.html`, `assets/`, `licenses/` and `bundle.json`, which lists every file with its checksum and the address of every page. In a Go app, [`httpserver.SPA`](https://pkg.go.dev/github.com/cplieger/go/httpserver) serves such a folder. Another server has to answer the address of each page with `index.html`. An app with [a home that is a program](docs/app.md#a-home-that-is-a-program) has `home.html` too, which is the answer for `/`.

`npx vite` starts the dev server. A change in the web folder, the API document or the client reloads the page. A fault stands over the page and in the terminal until it is repaired. Vite's `server.proxy` sends the calls to your own server, as in the example.

`pages()` takes three options, each a path from Vite's root:

| Option | What it is | Default |
| --- | --- | --- |
| `web` | the folder with `app.json`, `pages/` and `words/` | `web` |
| `api` | the OpenAPI document | `openapi.json` |
| `client` | the generated client | `api/client.gen.ts` in the web folder |

The bundle holds only files of your app and of `@cplieger/*` packages. A client that imports any other package stops the build. The built app needs Chrome 150, Firefox 153, Safari 27.3 or a later version.

## Documentation

| Page | What it covers |
| --- | --- |
| [The app file](docs/app.md) | the name, menu, logo, icons, colours and looks of an app, and a home that is a program |
| [Settings](docs/settings.md) | your app's own settings, drawn from the types of its API |
| [Pages](docs/pages.md) | a page, its address, what it reads and where its pieces stand |
| [Pieces](docs/pieces.md) | `list`, `facts`, `figures`, `filters`, `head` and `text` with all their fields |
| [Values](docs/values.md) | how a value is shown, where it comes from, and conditions |
| [Acts](docs/acts.md) | buttons, questions, acts on several rows and fields changed in rows |
| [Words](docs/words.md) | the words file, its keys, names to fill in and plurals |
| [The API behind the pages](docs/api.md) | what the pages need of your API document, your client and your answers |

## License

Apache-2.0. See [LICENSE](LICENSE).
