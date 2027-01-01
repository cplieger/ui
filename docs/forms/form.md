# form

`@cplieger/ui/form`

`form` draws a whole form from a list of fields: names, help, errors, the bar with what is not saved. What a person types stays theirs, whatever comes from the server meanwhile. The rest of this page is for a form whose markup is written by hand.

```ts
import { form } from "@cplieger/ui/form";

const machine = form(host, {
  name: "Machine",
  fields: [
    { name: "name", label: "Name", kind: "text", needed: true, help: "Jobs name it in runs-on." },
    { name: "limits.memory", label: "Memory", kind: "amount", of: "bytes", unit: "GiB", max: 64 * GiB },
    { name: "token", label: "Access token", kind: "secret" },
  ],
  save: async ({ values, clear, version }, signal) => {
    const answer = await api.save(id, values, { clear, version, signal });
    if (answer.refusals) return { refused: answer.refusals }; // [{ field: "name", text: "Another machine has this name." }]
    if (answer.conflict) return { newer: shownOf(await api.read(id)) };
    return { saved: shownOf(answer.machine) }; // { data, secrets, version }
  },
  signal: page.signal,
});
machine.show({ of: id, data, secrets: { token: "usable" }, version });
```

- `show` gives the form what is stored. `of` names the thing: another name begins the form anew, and the same one is news about it. `data` of a new thing holds the values it begins with; they are sent and count as no change. `secrets` says for each secret's path what the server has of it: `"not_set"`, `"usable"`, or `"again"` where a person has to type it again. `wrong` holds what is stored and not allowed any more, each as in `refused`.
- `save` gets the values of the fields that are shown, by the names of the API, `clear` with the paths of the secrets to remove, the `version` of the data that stands in the form, and `whole`, all that is stored in that version with `values` laid over it. `whole` is for a server that takes a thing whole: it holds what no field shows, `null` for what was emptied, and no secret. It resolves with one of these, where `saved` and `newer` hold the same data as `show` takes:
  - `{ saved }`: what is stored now. A new thing gives its `of` here, and the form goes on as that thing. Without an answer, what was sent counts as stored.
  - `{ refused }`: the reasons, each with the `field` it is about, if any.
  - `{ newer }`: somebody else was faster, and nothing was saved. With `unsure: true` it is not known, as after a lost answer. The form takes what they stored and sends the save again, laid over it. It stops where both changed the same field: the field says what stands elsewhere, and the button says "Save over it". A secret that is to be replaced stops it too, since nobody can tell whether theirs is another one.
- `answered` makes this answer out of what a generated client's call resolves with, as [below](#a-calls-result) says.
- The button is busy until the promise settles. When it rejects, the form says that it is not known whether it was saved, and the error goes to the page's `error` event.
- Without `submit`, a bar with "Save" and "Discard" comes with the first change. `submit: "Create"` gives a button that always stands under the form instead. With `danger: true` it is red, for what cannot be taken back.
- `closed: "You may look at this, and you may not change it."` shows the form to somebody who may not save it. The sentence stands above the fields, all of them are closed, and nothing is checked, tested or saved.
- `each: true` saves a yes or no, which is a switch then, and a choice as soon as it is made: what is stored, with that field alone. A second one waits for the first. One that is refused goes back and says why, and so does one that somebody else has changed meanwhile. A choice that brings a field that must be filled in waits for "Save" together with it.
- `fill(values)` puts values into the fields as if a person had typed them, such as those of a template.
- `point(name)` goes to a field and lights it up for a moment. It returns false for one that is not shown.
- `onChange(waiting)` is told how many changes wait, each time that is another number. `within(to)` says whether an address keeps the form on the page, so that a link there asks nothing.
- `leave()` asks before what was typed is lost, and resolves true to go on. A link, a dialog's close and a reload ask by themselves. The browser's Back asks where the app's router calls `leavePage`, as [Unsaved changes](#unsaved-changes) says.
- Another `of` while a save is on its way begins anew at once. What comes of that save then changes nothing here. What `show` brings with the same `of` waits until the save has settled.

## A call's result

`answered(call, options)` turns the result of `clientRequest` from `@cplieger/reactive/fetch`, or of a client that is generated over it, into what `save` resolves with:

```ts
import { answered, form } from "@cplieger/ui/form";

form(host, {
  name: "Mail",
  fields,
  save: ({ values, version }, signal, again) =>
    answered(api.mail.save({ body: values, ifMatch: version }, { signal, onAgain: again }), {
      stored: (mail) => ({ data: mail.value, version: mail.tag }),
      read: () => api.mail.get({ signal }),
      at: "value",
    }),
});
```

- `stored` says what the form shows of what is stored. `read` reads it again: where somebody else was faster, where nobody knows whether the save was done, and where its answer holds nothing. The form lays the person's changes over it. Where they stand there already, the save is done, and nothing is sent twice.
- Refused fields stand at the form's own. `at` names the members of the request that they stand in, such as `value`, which are taken off their paths. A missing field and one outside its range are said in the form's words, everything else in the server's. `texts` gives a sentence of your own for a code.
- When it is certain that nothing was done, the form says that the server did not answer and that nothing was saved.
- `again` is for a client that sends a save again by itself. The form says "No connection. Trying again…" until the answer is there.

## A section of the settings

`section` is a form over the three calls that [storewire's settings](https://github.com/cplieger/go/blob/dev/storewire/docs/settings.md) give each section of an app: read, save, and ask what a save would refuse. An app names the fields, and nothing else is to be written:

```ts
import { section } from "@cplieger/ui/form";

const mail = section(host, {
  name: "Mail",
  calls: { get: settingsMailGet, save: settingsMailSave, check: settingsMailSaveCheck },
  fields: [
    { name: "host", label: "Server", kind: "text", needed: true },
    { name: "port", label: "Port", kind: "number", min: 1, max: 65535 },
    { name: "password", label: "Password", kind: "secret" },
  ],
  texts: { mail_no_password: "A name needs a password." },
  signal: page.signal,
});
```

- It reads the section and shows it. When that fails, it says so and offers another try, and never shows defaults in its place.
- It saves the section whole, under its tag. What no field shows is sent as it was read, in the rows of a list too. Where somebody else has saved meanwhile, the form lays the changes over theirs.
- A field has the name that it has in the section's `value`, and a secret its own. A list whose rows hold a secret is no section and a `TypeError`: storewire gives such a list calls of its own. `texts` has a sentence for each code of the app's own rules, for a save as for a check. A code at one field can have its own, such as `"host.pattern"`.
- `calls.test`, where the app has such a call, gives the section a button "Test". It is sent what a save would send, tries it and saves nothing. The section says "It works.", or at a field what is wrong. With a text in `help`, the answer is that text in place of "It works.", and behind it what the other server said, from `said`. For another sentence, give `test` as a form takes it.
- What is stored and not allowed any more is said at its field. What a backup or a file says of the section stands above the form, with a button that fills it in and saves nothing.
- A page of several sections, with a search over them, is [settings](../layout/settings.md).
- `reload()` reads it again, as after somebody else has saved it. What is typed stays. `point(name)` goes to a field, `fill(values)` puts values into the fields as if a person had typed them, `onRead()` is told each time the section was read and is shown, and `onStored(value)` what is stored each time the section comes to know it. `leave()` is the form's.

## Steps

A form can ask for one thing after the other, such as an address, then a sign-in there, then a name. Each step has fields and a `test` that has to answer before the next one opens:

```ts
form(host, {
  name: "Connect a server",
  fields: [
    {
      step: "site", title: "Address",
      fields: [{ name: "url", label: "Address", kind: "text", format: "url", needed: true }],
      test: ({ values }, signal) => tested(api.forges.detect({ body: values }, { signal })),
    },
    {
      step: "proof", title: "Sign-in",
      fields: [{ name: "token", label: "Token", kind: "secret", needed: true }],
      test: ({ values }, signal) => tested(api.forges.check({ body: values }, { signal })),
      line: ({ proof }) => `Signed in as ${(proof as Check).account.login}`,
    },
    {
      step: "naming", title: "Name",
      fields: [{ name: "name", label: "Name", kind: "text", needed: true }],
      start: ({ site }) => ({ name: (site as Site).host }),
    },
  ],
  submit: "Connect",
  save: ({ values, answers }, signal) => connect(values, (answers.proof as Check).check_ticket, signal),
  signal: page.signal,
}).show({ data: {} });
```

- One step is open. Those before it are a line each, with what they have come to and "Change", and those to come are named. `line` says it in the words of the page. Without it the line holds the values, and never a secret.
- **"Next"** looks at the fields, then asks `test` about everything typed so far. `{ answer }` opens the next step, and `{ refused }` says what is wrong at its field, as after a save. A field of an earlier step opens that one. When a test throws, the form says that it could not be tested. A step without a `test` goes on once its fields are filled in.
- **An answer holds as long as the values it was asked about.** Whoever goes back and changes one has every test from there on asked again, and nothing typed behind it is lost. Whoever changes nothing, or types the old value again, goes on without a test. `signal` ends when a value changes meanwhile.
- **What a test has answered** stands under the name of its step: in `answers`, for `line`, `facts`, `start`, `test` and `save`, and beside the values that `when`, `closed` and choices that are read are given, such as `when: ({ site }) => (site as Site).kind === "gitea"` or `by: ["proof"]`. The fields of a step are asked for only once every step before it has answered, and `when` sees the values of its own step and those before it.
- `start` fills in the fields of a step that are empty. Another answer fills them in anew, unless a person has changed them. `facts` lists what was found, each as `{ label, value }`, above the fields of a step, which may have none.
- **Nothing is saved that was not tested.** What a save has stored counts as tested. Where somebody else has changed what a test was asked about, that step opens again and says why. A change that both have made stands at the line of its step.
- The last step has the button that saves, and no `test`. A refusal with `step` asks for the test of that step again, such as for a ticket that is over: `{ refused: [{ step: "proof", text: "Sign in again." }] }`. `answered` takes the codes that mean it: `steps: { connection_changed: "proof" }`.
- `tested(call, options)` turns the result of a call into what a `test` resolves with. It takes `at`, `texts` and `words` as `answered` does, and `answer`, which picks what the form gets of the data.

- `valueText(field, value)` is a value as the form of `field` says it, such as "90 days", for a page that shows a setting without its form.

**A test in a form without steps.** `test` puts a button "Test" under the fields, for a server whose address and key stand in the settings. It changes nothing and stops no save. With `testable: ({ on }) => on === true` the button is there only while there is anything to test. What it answers stands beside the button until a value changes: `test: ({ values }, signal) => tested(api.sonarr.test(…), { answer: ({ version }) => ["Sonarr ", { code: version }] })`. A `section` takes it too.

## Fields

**Fields.** Each has a `name` (its path in the data, such as `limits.memory`), a `label` and a `kind`. `help` explains it, as plain text behind a small "i" beside the label, which opens for a mouse, a finger and the keys and is read out with the field. `note` stands in sight under it: keep it for what a person has to know before they save, such as "It holds for the backups from now on". `needed` refuses a save without it. `when(now, form)` shows it only then: a hidden field is not sent, and keeps what was typed for when it comes back. `now` holds the values beside it, those of its row for a field in a list, and `form` those of the whole form. Only a time that was half filled in comes back empty, since the browser does not say what stands there. `closed(now, form)` gives the reason why it cannot be changed. Fields under one heading are a group: `{ group: "Limits", fields: [...] }`, with `folded: true` closed until somebody opens it or an error stands in it. Its `help` stands behind an "i" beside the heading, and above the fields in a folded one, whose heading is a button.

| `kind` | What it is | Options |
| --- | --- | --- |
| `text` | A line, or a box with `lines` | `format` (`url`, `email`, `code`), `most` characters, `example`. An address without `://` gets `http://` in front when the person leaves the field, or `https://` when it is not one of a home network |
| `yes` | A box to tick | |
| `choice` | One of several: beside each other up to six, up to 15 in a menu, more in a line that searches | `choices` with `value`, `text`, `help` and `group`, or read as below |
| `choices` | Several of a set: boxes, or more than 15 as chips with a line that searches | `choices`, the same |
| `number` | A line with less and more. With a `unit` it counts something, so its thousands stand apart while nobody is in the field: "100,000 lines". Leave `unit` out for a number that is a name, such as a port | `min`, `max`, `step`, `unit` |
| `amount` | A size, a time or a share as people write it: "8 GB", "1 h 30 min", "1.5". The value is a whole number of the small unit | `of` (`bytes`, `ms`, `milli`), `unit`, `min`, `max` |
| `time` | A time of day | |
| `tokens` | Several texts | `ordered`, `most` |
| `secret` | "Saved" or "Not set", with Replace and Remove, and an open field where it is `needed` and there is none. What is stored is never shown | `long` for several lines |
| `file` | A place to drop a file or choose one. Its value is the `File` itself, or with `several` a list, for `save` to send. One it does not take is named with the reason, and the rest can be saved. Once it is saved the field is empty again | `accept`, such as `[".srt", "image/*"]`, `most` bytes, `several` |
| `shape` | A choice that brings fields of its own, which are sent beside it | `choices`, each with its `fields` |
| `rows` | A list of things, each with its fields | `fields`, `one`, `add`, `key`, `ordered`, `title`, `start`, `most` |

**A list of things.** A field of the kind `rows` draws each thing with its `fields`, a button to remove it, and one that adds another:

```ts
const sites = {
  name: "sites", label: "Sites", kind: "rows", one: "Site", add: "Add a site", key: "id", ordered: true,
  title: ({ address }) => address as string, start: { address: "https://" },
  fields: [
    { name: "address", label: "Address", kind: "text", needed: true },
    { name: "key", label: "Key", kind: "secret" },
  ],
};
```

- `key` is the member that tells one row from the others, such as its id. It is sent though nobody sees it, and two rows with one are a `TypeError`. A new row has none until the server has given it one, so a form with rows answers `{ saved }` with what is stored: without it the row would be sent as a new one again. The form finds each new row by what it holds, and a list with `ordered` by its place. What was typed into a row, its errors and its secret go along with it wherever it is moved. Without `key` the list is one value: somebody else's change to it and one's own then meet as a whole, and a secret in it is a `TypeError`, since it could reach another row than its own.
- A tick in a row waits for "Save" with `each: true` too, since the row is saved as a whole.
- `ordered: true` lets a person move rows, with buttons, with Alt and the arrow keys. `most` ends the adding.
- `one` is what a row is called where it has no `title` yet, and in a message about it: "Site 3, Address". `start` holds what the fields of a new row begin with.
- Errors, `clear`, `secrets` and `closed` name a field by its place in what was sent, such as `sites[2].key`. The form finds the row, also when it was moved meanwhile.
- A row that somebody else has removed while one was changing it stays and says so. "Save over it" adds it again as a new one, and its stored secret has to be typed again.
- A row can hold a list of its own.

**A choice with fields.** Two choices of a `shape` may use one name for the same kind of field, such as a `secret` that is a token in one and a password in the other. A secret that was stored or typed for one is never kept for the other. Two lists cannot share a name. With `each: true` a choice that brings a secret waits for "Save".

**Choices that are read.** `choices` can be `{ read, by }` where only the server knows them:

```ts
const owner = {
  name: "owner", label: "Owner", kind: "choice",
  choices: { read: ({ server }, signal) => api.owners(server, signal), by: ["server"] },
};
```

- `read` is given the values of the fields that `by` names, and resolves with the choices. A field of `by` stands beside this one, in its row or in the form, and is no secret. Another name is a `TypeError`.
- It is asked once the field is shown, and again when one of those values is another, after a short pause for whoever is still typing. An older question then changes nothing any more, and its `signal` aborts. Fields that ask the same, such as those of several rows, share one answer.
- Until the answer is there the field shows what is stored and says that it reads the choices. When `read` rejects, it says so with "Try again", and the error goes to the page's `error` event. Neither stops a save: what is stored is sent as it was.
- A choice that comes twice counts once. Where there is none, the field says that there is nothing to choose from.

**Among many choices** a line searches. It takes the choice that is pressed, or the best match with Enter. A name that is typed whole counts too. What names none stays in the line, the field says "Choose one from the list.", and nothing is saved until it is right. Escape takes back what was typed.

- A `value` is a text and never empty: no choice at all is the empty one.
- A `group` puts a choice under a heading. Those without one stand first, such as "Every repository".
- What is chosen and is no choice any more stays in view by its value with "No longer there", and is sent as it was until somebody chooses another.

**What cannot be read stays.** "8 Gx" stays in the field as it was typed, with an error once one leaves it, and is not sent. An error of the form's own goes as soon as the value is right. One from the server goes with the first change of its field. An error of a field that is not shown, or of none, stands above the form. With one error the save puts the focus into its field, and with several onto the list of them.

**Somebody else has saved.** Call `show` with what is stored now. Fields a person has not touched take the new values. The ones they have changed keep theirs, and say "Saved elsewhere as 30" where both changed the same.

**A check while one types.** `check(asked, signal)` asks the server what is wrong, and saves nothing. It is given what a save would send, but for a field whose text is no value yet. It is asked at the start and 400 ms after the last change, and an answer counts only for the values it was asked about. It gives `fields` by their names, each with a `text` for what is wrong and `closed` for choices that cannot be taken now, and `warnings`. Only a `text` stops the save for good. It is asked once more when somebody presses Save, since they can be faster than it, and what a save costs can have changed. A warning that the page has not said yet stops that one press: it says that nothing is saved, and the next press saves. When the check fails, or takes longer than 5 seconds at a press, the form says once that it could not be checked and can be saved. What is said of one entry of a list, such as `repos[1]`, stands at the list with that entry.

`words` replaces any word the form says by itself. A second call on the same host replaces the first form, and `signal` ends it.

## Markup by hand

A form's errors and its unsaved changes, as the [forms pattern](../guide/forms.md#a-form) asks. Each field with an error is marked invalid and gets its sentence under it. One field's error alone opens what hides its field, as a summary link does, and moves focus to it. Any other mix fills the form's summary with a link to each field and each section with an error, across the form's sections, and moves focus to it. An error of the whole document shows in its notice. What the person typed stays, and [the guard](#unsaved-changes) asks before a navigation or a close drops it.

```html
<form class="cp-form" novalidate>
  <div class="cp-notice" data-tone="danger" hidden id="summary">
    <span class="cp-icon" data-cp-icon="circle-x" aria-hidden="true"></span>
    <div data-part="body"></div>
  </div>
  <div class="cp-field"><label class="cp-label" for="url">Address <span class="cp-required">(Required)</span></label><input class="cp-input" id="url" type="url" aria-required="true" aria-describedby="url-help"><span class="cp-help" id="url-help">It starts with http:// or https://.</span></div>
  <div class="cp-field"><label class="cp-label" for="key">API key</label><input class="cp-input" id="key" type="text" aria-required="true" aria-describedby="key-help"><span class="cp-help" id="key-help">Required.</span></div>
  <button class="cp-button" data-variant="primary" type="submit">Save</button>
</form>
```

```ts
import { clearError, reportErrors, showError } from "@cplieger/ui/form";

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const errors = check(form); // the app's own checks: [{ field, message }], [{ section, message }] or [{ message }]
  reportErrors(form, errors, { summary, heading: (n) => `${n} fields need a fix before this saves` });
});
url.addEventListener("blur", () => (isValidUrl(url.value) ? clearError(url) : showError(url, "Enter an address such as http://sonarr.lan:8989")));
```

- `reportErrors(form, errors, { summary, heading, notice? })` takes a field's error as `{ field, message }`. It sets `aria-invalid="true"` on each field and writes its `message` into its error. That is a `.cp-field-error` the field's `aria-describedby` already names, else the element whose `id` is the field's `id` followed by `-error`, such as `url-error`. With neither, it makes a `.cp-field-error` at the end of the field's `.cp-field`, or right after a field outside one, and a field with no `id` gets one. The error joins the field's `aria-describedby`, and `clearError` takes it out again. Leave a hidden error out of the markup's `aria-describedby`: a screen reader reads a description from hidden text too, so the field would say its error while it has none. An error the markup wrote keeps its icon, and one the call makes draws the danger glyph from the stylesheet.
- Each call clears the errors that an earlier call or `showError` showed and that it no longer names, and an empty list hides the summary. The form's reset, once it has run and no listener cancelled it, clears every error the calls and `showError` showed and hides the summary and the notice, since the saved values it puts back were valid. An error a [connection test](connection-test.md), a [date range](date-range.md) or a [file field](file.md) showed stays until that module clears it or a call names its field.
- With two or more errors, or any error that is not one field's, the summary's `[data-part="body"]`, or the summary itself, takes `heading(count)` and a list, `count` being its items. A field's link is named by its label, after the name of the outermost `<section>` of the form that holds it, such as "Security: Session length". A section's name is the text its `aria-labelledby` names, else its `aria-label`, else its first heading. A link moves focus to its field. The summary shows, takes `tabindex="-1"` and gets focus, so leave it without `role="alert"`, which would be read twice. It becomes a group named by its heading and described by its list, keeping a role you gave it, so every screen reader says the count and the fields where focus lands: Firefox and WebKit name an element with no role by nothing.
- A set of radios takes its error on its first radio, `{ field: firstRadio, message }`. With no error the markup names, the one made goes at the end of the set's `fieldset`, after its rows, so it joins no radio's label, and its link in the summary is named by the set's legend.
- An error with no one control to fix is `{ section, message }`. Its item is a link named by the section, then ": " and the message, such as "Connections: Two sources use one address". The link focuses the section's heading, the element its `aria-labelledby` names or its first heading, which takes `tabindex="-1"` while it holds focus. A section with no `id` gets one.
- A link first opens whatever hides its field or section, outermost first. A closed `<details>` opens. A hidden element with an `id`, such as a settings category the page shows one at a time, is shown by pressing the page's link to it, `a[href="#<id>"]`, outside the summary and the notice. That link's own press must show it before the press returns, as a category link does. So an error in another category is one press from its field.
- An error of the whole document is `{ message }`, such as "These settings changed on another device." It goes into `notice` when given, such as a hidden `.cp-notice` with `data-variant="banner"` at the form's top. The notice's `[data-part="body"]`, or the notice itself, takes the sentence, or a list for several, and the notice shows. The notice hides when a call has none. With form errors alone, focus moves to the notice, a group named by its sentences. Without `notice`, a form error is a plain item of the summary.
- Mark a required field `aria-required="true"`, with "Required." as its `.cp-help` or, when it has help, a `.cp-required` "(Required)" in its label, as step 2 of the [forms pattern](../guide/forms.md#a-form) says, never with `required`. Firefox and WebKit read an empty `required` field as an invalid entry before anything is typed, and Firefox keeps it under `aria-invalid="false"`, so the field would say an error it does not have.
- `showError(field, message)` shows one field's error as `reportErrors` does, without the summary or a move of focus, for a field checked as the person leaves it.
- `clearError(field)` marks one field valid. Its error hides and no longer describes it. Call it as soon as the value is valid.
- The checks are the app's, such as when to validate, what a valid value is and the sentence for each fix.

## Unsaved changes

`guardChanges(form, options)` keeps track of what the person changed and asks before a navigation or a close drops it, as step 8 of the [forms pattern](../guide/forms.md#a-form) asks. The same guard serves a page of settings and a dialog.

```html
<form class="cp-form" id="checks">
  <div class="cp-notice" data-tone="warning" hidden id="checks-elsewhere">
    <span class="cp-icon" data-cp-icon="triangle-alert" aria-hidden="true"></span>
    <span>These settings were saved in another tab at 14:05.</span>
    <button class="cp-button" type="button">Load the latest and keep my changes</button>
  </div>
  <div class="cp-field"><label class="cp-label" for="every">Check every</label><input class="cp-input" id="every" name="every" type="text" value="30"></div>
  <div class="cp-savebar" role="group" aria-label="Unsaved changes" hidden>
    <span data-part="count"></span>
    <button class="cp-button" type="reset">Discard</button>
    <button class="cp-button" data-variant="primary" type="submit">Save changes</button>
  </div>
</form>
```

```ts
import { guardChanges } from "@cplieger/ui/form";

const bar = form.querySelector(".cp-savebar");
const count = bar.querySelector("[data-part='count']");
const guard = guardChanges(form, {
  words: { question: "Leave without saving?" },
  // Every category of Settings is this one form, which the app's router shows a part of.
  within: (to) => to.pathname === "/settings" || to.pathname.startsWith("/settings/"),
  onChange: (changes) => {
    bar.hidden = changes.length === 0;
    count.textContent = `${changes.length} unsaved ${changes.length === 1 ? "change" : "changes"}`;
  },
  signal: page.signal,
});
// After a save: the saved values become the start.
guard.saved();
// Or the answer's saved values, so a field typed into during the save stays a change.
guard.saved(answer.values);
// Another tab saved first: the notice's button takes its values, keeping the person's.
notice.querySelector("button").addEventListener("click", async () => {
  guard.rebase(await api.readChecks());
  notice.hidden = true;
});
```

- A change is a field whose value differs from what the form's reset puts back. So the form's saved values are its defaults, written as `value`, `checked` and `selected` in the markup, or made so by `saved()` once the fields hold them. A radio group counts once, a file field counts while it holds files, a field joined by `form="…"` counts, its edits heard as the form's own, and a disabled field, a hidden input and a button never do. A [tokens](tokens.md) field, a [pairs](pairs.md) list and a [rules](rules.md) list count as one field each, against the chips, rows or rules they started with.
- `onChange(changes)` runs each time what waits changes, with the changed fields in page order, not on every key. When it hides the control that held focus, such as Discard or Save changes in a save bar that goes once nothing waits, focus moves to the first field that held a change, else the form's first control, so it never falls to the page. `count` and `changes()` read it at any time, and `update()` counts again after a value set from script.
- A `type="reset"` button is Discard. The platform puts each default back, and the guard counts again once the reset has run. `discard()` does the same from script. A reset that a listener cancels puts nothing back, chips and rows included.
- `saved()` makes each value its field's default, so Discard and the count start from it. A file field empties, since its files were sent.
- `saved(values)` takes the saved values an answer holds instead, by field name, in the shape `rebase()` takes. Each field they name takes its value as its default and keeps what it holds, so a field typed into while the save was busy stays a change, with no note. A field they do not name is left as it is, and a value that does not fit its field throws a `TypeError` before anything changes. A field with no name, which no answer can name, takes what the form's last submit sent as its default, else what it holds, so it too stays a change when edited while the save was busy: a rules list, a tokens field without `name`, or a pairs row's field without one. A pairs list that also holds a named field they leave out is left as it is, its fields with no name included.
- While a change waits, a press on a link that leaves the page is stopped before the page's router sees it and asks first, unless a router leaves the press to itself, as below. The answer that drops the changes discards them and presses the link again. A jump to a fragment on the page, a link to another tab (its own `target`, else the page's `<base target>`), a download and a press with a modifier key ask nothing. A reload or a closed tab gets the browser's own prompt, listened for only while a change waits, so the page stays in the back and forward cache otherwise.
- The guard hears that press in the window's capture phase, so an app's router listens for link presses on the document or an element below it, where the guard has already asked. A router listening in the window's capture phase could see the press first.
- A page run by `@cplieger/reactive/router` gives it `leavePage` as its `confirmLeave`, as in `startRouter({ routes, confirmLeave: leavePage, signal })`, and leaves link presses to the router. While it runs, the router marks `<html data-router-links>`, and the guard then asks nothing on a press. Any other question, such as one for an upload in progress, goes in `router.guard`, which the router asks first. A no there keeps the changes, since `leavePage` is asked only after every router guard says yes. A router without that `confirmLeave` does not work with guarded forms: its close command and Back move without asking them. A navigation link lets its press bubble to the document, where the router hears it. A widget that takes a link over prevents its default and calls the router's `go` once.
- `within(to)` says which addresses keep the form on the page, given each as a `URL`, for a router that shows another part of the same form there. A link to such an address asks nothing and the changes stay. A Settings page that is one form takes `(to) => to.pathname === "/settings" || to.pathname.startsWith("/settings/")`, so moving between categories, or back to Settings itself, keeps every change and its category's dot, and an item whose tabs are in its query keeps the path it mounted at, `const here = location.pathname`, and takes `(to) => to.pathname === here`. `location` is no help inside `within`, since at a Back it already reads the address gone to.
- With several guards holding changes, such as a page's form and the form of a dialog open over it, each asks in turn. Only once every one has its yes are the forms discarded and the link pressed again, so a no keeps every change. A form changed while a question shows is asked about in its turn. Once its turn has passed, it keeps its change and the link is not pressed.
- The browser's Back cannot be stopped by a page, so an app's router calls `leavePage(to)` before it acts on `popstate`, with the address it went to, and puts its entry back when the promise resolves false. It asks every guard holding a change and none whose `within` accepts `to`, one at a time, and stops at the first no. A third argument is a function that runs once every guard has its yes and before anything is discarded, such as a sign-out that the server can refuse. When it resolves false, every change stays. A direct call checks only each guard's `within`, so a move that changes only the fragment asks too, since the router decides what a Back leaves. `@cplieger/reactive/router` asks nothing for a Back that stays on its route. True means the person chose to go, and their changes are discarded. `leavePage(to, signal)` takes the question down and resolves false, discarding nothing, once `signal` aborts, as when the move it was asked for is given up.
- `guard.leave()` asks for one form alone, such as before a panel that holds it closes, and resolves false too when a cancelled reset kept the changes.
- In a `.cp-dialog`, Escape, a `command="close"` button and a close request ask first too, whether the form was guarded before or after the dialog opened. On the answer the changes are discarded and then the dialog closes, so its `close` listeners find the form discarded. A reset that a listener cancels keeps the dialog open with the changes, as `leave()` resolves false. A question a leave asked about a dialog's form goes when the page closes the dialog, and the leave resolves false.
- A dialog that a `@cplieger/reactive/router` given that `confirmLeave` binds, marked `data-router-dialog`, asks nothing on these. The router takes the close request, asks its own guards and then `leavePage`, and closes the dialog on a yes. The page's own forms are asked about too, unless their `within` accepts the address the close moves to. A hold and a press outside a `data-keep-typed` dialog still shake it. Each Escape on it while a change waits goes to the router as a close request, so a second one cannot close it unasked, and a close the platform makes whatever a page does, such as a phone's back gesture, shows the dialog again with its form as it was and asks before the router leaves the route. Its opener moves to its route, such as a link to the dialog's address. The router marks the dialog only while its route has it open, so one a `command="show-modal"` button opens is not the router's, and its guard asks on Escape and on a close as an unbound dialog's does.
- A dialog that holds several guarded forms asks about each one holding a change, and closes once every one may go. A form changed while a question shows is asked about in its turn. Once its turn has passed, it keeps its change and the dialog stays open. The submit that does the dialog's work, such as Send, never asks. A press outside a `data-keep-typed` dialog still shakes, as [dialog](../overlays/dialog.md) says, since a stray press should not open a question.
- The question is [ask](../overlays/ask.md)'s, with the answer in the danger tone and focus on keeping. `words` gives its `question`, a `detail` sentence under it, `discard` and `keep`. `discard` may be a function of the count. The defaults are "Discard your changes?", "Discard 1 change" or "Discard 3 changes", and "Keep editing". A message dialog might give "Discard this message?", "Discard" and "Keep writing".
- `rebase(fresh)` takes newer saved values by field name, such as after another tab saved. A text field takes a string. A single select takes the value of one of its options, and a radio group the value of one of its radios, or `""` for none checked. A lone checkbox takes a boolean. A multiple select, a group of checkboxes, several fields of one name and a tokens field take a list, and a pairs list takes a list for each name its rows' fields carry.
- Each field the person changed keeps their value. Every other field takes the fresh value as its value and its default, so Discard and the count start from it. `rebase()` returns the count of changes kept. A name the form lacks is left alone.
- A value its field would not hold as given throws a `TypeError` before anything changes, in `rebase()` and in `saved(values)`: a value no option, radio or box of the field has, text a number field cannot hold, a number past a range's limits or between its steps, a line break in a one-line field, more values than fields of the name, more chips than a tokens field's `max` or one chip twice, or a value a pairs row's field would not hold. The field's own spelling of the same value is taken, such as `#FF8800` for a colour or `1e3` for a number.
- So an option that newer values need is added to its select before `rebase()`, beside the options it holds. A select whose options are drawn again loses the person's choice, which then no longer counts as a change and takes the fresh value.
- A field changed both here and in `fresh` keeps the person's value and gets a `.cp-help` note under it, so Save knowingly replaces it. The note reads "Saved elsewhere as 45", "Cleared elsewhere", or "Changed elsewhere" for a password, and `words.elsewhere(value)` gives other words. It goes at `saved()` and at a discard.
- The notice that offers the rebase is the app's markup, a `.cp-notice` with one button, "Load the latest and keep my changes", which hides it and calls `rebase()`.
- `signal` ends the guard. A form takes one guard at a time, and a second call throws a `TypeError` until the first one's signal aborts.
