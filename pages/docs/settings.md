# Settings

This page covers your app's own settings: how the sections of its API become forms, and what `app.json` can add. It is for whoever adds a setting to an app.

A section needs no page. When your API has the calls of [storewire's `settingsapi`](https://github.com/cplieger/go/blob/dev/storewire/docs/settings.md), each section stands in the settings by itself, between "General" and "People". The form reads the section, checks what is typed, and saves it whole. It says when somebody else was faster, and it keeps what was typed.

```json
"settings": {
  "sonarr": { "group": "connections" },
  "mail": {
    "fields": [
      "on",
      { "group": "server", "when": { "field": "/on", "is": true }, "fields": ["host", "port", "password"] },
      { "name": "wait_ms", "unit": "s" }
    ]
  }
}
```

`settings` in `app.json` holds the sections by their names in the API, in the order they stand. All of it is optional. A section you do not name comes after the others.

| Field | What it is | Default |
| --- | --- | --- |
| `group` | the heading the section stands under, with those beside it that have the same | none |
| `fields` | the fields of the section and their headings, in their order | all, in the order of the API document |

- A section is a pair of calls, `settings.<name>.get` and `settings.<name>.save`. The save takes a `value` and `If-Match`. Another call with such a name is no section.
- The section `general` stands in "General", below the theme.
- The names `people`, `security` and `about` belong to ui.
- `fields` has to name every field. The checker says which one is missing.
- A section that the person may not read is not there. The server names the others in `settings.sections`.
- A person who may read a section but not save it sees it closed, with a sentence that says so.
- The section `backups` stands under [Data](#data), with the backups themselves, and `reach`, in an app without accounts, under [Security](#the-sign-in).
- A section has a button "Test" where your API has `settings.<name>.test`: a call that takes the same body as the save and saves nothing. It tries what stands in the form, with the stored secret where none is typed. What it refuses stands at its field, by the path the save would give it, such as `value.address`. The page says "It works." beside the button. Where the answer holds a text `help`, it says that in its place, with what stands in `said` behind it. A test that takes `to` as well, for a mail, asks the person for the address first.
- A way to a section is `{ "page": "settings", "with": { "section": { "is": "mail" }, "item": { "is": "port" } } }`. `item` is a field in it, and can be left out.

## How a field is drawn

The API document says it, by the type of the field:

| In the API | What a person sees |
| --- | --- |
| a text | a line. The limit of its length holds, and one that needs at least one byte is required |
| a text with the format `uri` or `email` | a line with the right keyboard on a phone. An address without `://` gets `http://` in front when the person leaves the field, or `https://` when it is not one of a home network |
| a text whose name ends with `time_zone` | a choice of all time zones |
| true or false | a box to tick |
| a text with fixed values | a choice |
| a number | a line with a plus and a minus. A name that ends with `_days`, `_hours`, `_minutes`, `_seconds` or `_percent` puts the unit behind it |
| a number whose name ends with `_ms` or `_bytes` | a length of time or a size, as people write it: "90 s", "1.5 GB" |
| a number whose name begins with `milli_` | whole things and parts of them, such as 1.5 processors |
| a list of texts | several texts, in their order unless the API calls the list a set |
| a set of fixed values | several choices |
| a list of objects | rows with fields of their own. A field `id` tells them apart, is sent with each and is not shown |
| an object | its fields, named by their path: `limits.memory_bytes` |
| what stands under `secrets` in the save | a secret. The page shows whether there is one, and never what it is |

Everything else is a fault that the checker names: an object that can be left out or whose keys are not known, one of several shapes, a list of numbers, a point in time.

Where a value may be `null`, the field can stay empty. A `null` that nobody touched is sent as `null`.

In a list of objects, a new row is sent with an empty `id`, and your app gives it one when it saves. So `id` has to be a text that may be empty.

## What a field can add

A field is its name, or an object with these fields:

| Field | What it is | For |
| --- | --- | --- |
| `name` | the name of the field, or its path | all, required |
| `when` | a [condition](values.md#conditions). The field is shown only while it holds | all |
| `from` | a `call` with the choices, [as in a question](acts.md#fields-to-fill-in) | a text, a set of texts |
| `lines` | how many lines it has. A secret with it takes a whole file, such as a key | a text, a secret |
| `as` | `code`, for a text in fixed width | a text |
| `unit` | the unit beside it, and of a number that has none: `s`, `min`, `h`, `d`, `MB`, `GB` and their likes | a length of time, a size |
| `fields` | the fields of one row, without headings | a list of objects |

- A `when` reads the values as they stand in the form, by their path: `/on`, `/limits/keep_days`. In a row, it reads the row.
- A field that is hidden keeps its value, and it is sent.
- A field that each row needs cannot have a `when`. The API would refuse a new row for a field that nobody sees.

Fields under one heading are an object with `group` and `fields`. It can have a `when` for all of them. With `"folded": true` it is closed until somebody opens it or an error stands in it.

## Data

Where your API has backups or the history of its settings, the settings have a section "Data". You write nothing for it.

| Part | Where it comes from |
| --- | --- |
| the backups: make one, bring one back, bring back its settings only, the folder | the calls of [storewire's `backupapi`](https://github.com/cplieger/go/blob/dev/storewire/docs/backups.md) |
| when they are made and how many are kept | the section `backups` |
| who has changed which settings, and when | `settings.changes` |

- What a person may not do is not there. The checker takes the right of each call from the API document.
- A backup counts your own things, and names what it does not hold. Give both words under `backups`, by the names your app has given them: `"backups": { "notes": "notes", "drafts": "unsent drafts" }`. A name without a word is shown as it is, and the checker cannot tell you, since the API does not list them. What the shared libraries leave out, such as sign-ins and passwords, has its words.
- After a backup came back, the page lists each section where a password is missing, with the way there.
- The way to it is the section `data`. A [condition](app.md#what-is-wrong-in-the-app) that says that a backup is late, has failed or has no folder leads there by itself.
- There is no file to save or to upload. Who moves to another server puts a backup into its folder there and brings back the settings only.

## What the app does by itself

Where your API has [`settings.confirm`](https://github.com/cplieger/go/blob/dev/storewire/docs/settings.md), the settings have a section "What it does by itself". It lists each setting by which your app deletes, trusts, shares or starts something, with its value and the way to it. You write nothing for it: the server names them as `effects` in `settings.sections`.

- While the app waits for a yes, the section says what it leaves alone until then, and has the button "These are right". The yes is about the values the person saw. When one of them has changed since, the page shows them anew and nothing is said.
- Where it deletes, the section says how much goes a day after the yes, and from when the oldest is. Write `Losses` in your section for it. After the yes it says until when nothing is deleted.
- Each effect stands there, since one yes is for all of them. What has no form in the page is named, and its value is not shown.
- The condition `settings_unconfirmed` stands above every page meanwhile and leads there. Its sentence comes with the package, and `conditions` in `app.json` can say another way.
- Who may not read and save every section reads that the owner has to look.
- The last page of the first start says no yes for the person, since they have not seen these settings there.

## The sign-in

Where your API has the calls of [access's `accesswire/signin`](https://github.com/cplieger/access/blob/dev/docs/signin-settings.md), the section "Security" begins with a form for each of them: "Address", "What people need to sign in", "Login service", "Mail server" and "How long somebody stays signed in". An app for one person has them too. You write nothing for it: the names, the explanations and the sentence of each refusal come with the package.

- Somebody who opens the app by another address than its own is offered "Make it the app's address". It fills in the form, and the old address stays one of the other names. A number at home, `http` and a name without a dot are offered nothing, since no passkey works there.
- A new address begins among the other names, since the app answers to no name it does not know. The page says so where somebody types it at the wrong place.
- A save says first how many passkeys stop working, and how many people have no way in after it. When the page has not said that yet, the first press shows it and the second one saves.
- The section `reach` of [storewire's `reachapi`](https://github.com/cplieger/go/blob/dev/storewire/docs/reach.md) stands below the address: the proxies your app trusts, a certificate that another program renews, and the names for monitoring. Its calls are `signin.reach.get` and `.save`, since it lies beside the accounts. In an app without accounts it is the section `settings.reach`, and stands there alone.
- A [condition](app.md#what-is-wrong-in-the-app) about a proxy, a certificate file, an address or the second factor leads to its field there by itself.
- A section of your own whose calls begin with `signin.`, such as `signin.guests.save`, stands below these. Its words are yours: `pages.signin.guests` and `fields.signin.guests.save.<name>`.

## The first start

A new app asks for the first account, and then for what it cannot do without. `first_start` in `app.json` says which sections that is:

```json
"first_start": {
  "steps": ["general", "sonarr", "radarr"],
  "command": "docker exec films films admin setup-token",
  "mount": "-v /mnt/nas/backups:/backups/nas"
}
```

| Field | What it is | Default |
| --- | --- | --- |
| `steps` | the sections it asks for, one after another. The list can be empty | required |
| `command` | the command on the server that prints the setup code | a sentence that says that such a command exists |
| `mount` | how a folder with backups gets into the container | none |

- A step can be skipped while your app can do without it. The server says what is missing, in `missing` of `settings.sections`. Of several sections in one group, one is enough.
- Where your API can bring a backup back before there is an account, the first page asks for the setup code and offers a backup. Such an app needs `first_start`.
- When your app comes to lack something it cannot do without, the steps for it stand in front of it the next time somebody opens it. Who may not change these settings reads whom to ask.
- What no step can set keeps nobody out. Name it as a [condition](app.md#what-is-wrong-in-the-app).
- Nothing is kept of a step but its settings. Who closes the window is asked again for what your app cannot do without. The rest stands in the settings.

## Their words

`<call>` is the save, such as `settings.mail.save`.

| Word for | Key |
| --- | --- |
| a section, and the heading of a `group` of sections | `pages.settings.<name>` |
| a field | `fields.<call>.<name>` |
| what explains a field, behind the small "i" | `help.<call>.<name>`, if you want one |
| a heading between the fields | `groups.<call>.<group>`, and `groups.<call>.<group>.help` if you want one |
| one row of a list, such as "Site" | `one.<call>.<name>` |
| the button for another row, such as "Add a site" | `add.<call>.<name>` |
| what the app refuses, and what it warns of | `errors.<code>` |
| a warning with its numbers, where the check gives `count` and `oldest_at` | `errors.<code>_count`, such as "This deletes {count} runs, the oldest from {oldest_at}." The package has both for `save_deletes` |
| what happens now, on the last page of the first start | `first_start.end` |
| why the app needs a section | `first_start.why.<name>`, if you want one |

The package has the words for "General", the time zone in it, and a section `log` with the field `level`. An app that has a setting of this kind gives it the same name.
