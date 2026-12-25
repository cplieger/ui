# App conventions

What is the same in every app on `@cplieger/ui`, so a person finds the same screen at the same address. The [pages](../pages/README.md) bring all of it.

## Screen paths

| Screen | Address |
| --- | --- |
| The app's own settings, one address for each section | `/settings/app/<section>` |
| What is wrong now | `/settings/problems` |
| People, and one of them | `/settings/people`, `/settings/people/:id` |
| Keys, and one of them | `/settings/keys`, `/settings/keys/:id` |
| How people sign in | `/settings/sign-in` |
| Copies | `/settings/copies` |
| Background jobs | `/settings/jobs` |
| Changes to settings | `/settings/changes` |
| The security log | `/settings/log` |
| The first start of a new app | `/settings/start` |
| The person's account | `/account` |
| Messages | `/account/messages` |

`/settings` opens the first of them the person may see: the app's own sections come first, then the others in the order above. An app's own screens take every other address.

A person's own name, passkeys, keys and sign-ins are on `/account`, never in the settings.

## Theme storage

The theme choice is stored under one key that ui names, `cp-theme`, in `localStorage`, so each browser keeps one choice for each origin, and apps served from one origin share it. No app chooses the key or stores the theme anywhere else. [theme](core/theme.md) reads and writes it.

## Shell colours

An app keeps its colour in one file, `web/src/app.css`, and runs `cp-shell-colours` from a script of its own, so a change of it rewrites the colours the browser's bar takes ([The shell colours outside CSS](design-colour.md#the-shell-colours-outside-css)):

```json
"scripts": { "colours": "cp-shell-colours src/app.css theme-color.gen.json" }
```

The app commits `web/theme-color.gen.json` and decodes it into webbundle's `ThemeColor` in its bundle program. Its CI runs `cp-shell-colours --check src/app.css theme-color.gen.json`, so a changed colour without the file fails the build.
