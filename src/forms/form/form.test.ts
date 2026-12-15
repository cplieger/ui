import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { changesIn } from "./changed.js";
import { clearError, reportErrors, showError } from "./form.js";
import { registerPiece, type Values } from "./pieces.js";
import { frame } from "../../core/test-helpers/frame.js";
import { sameValueWrites } from "../../core/test-helpers/writes.js";

afterEach(() => {
  document.body.replaceChildren();
});

function source(doc: Document = document): {
  form: HTMLFormElement;
  summary: HTMLElement;
  url: HTMLInputElement;
  key: HTMLInputElement;
} {
  const form = doc.createElement("form");
  form.className = "cp-form";
  // Static test markup, never caller text.
  form.setHTMLUnsafe(
    '<div class="cp-notice" data-tone="danger" hidden><div data-part="body"></div></div>' +
      '<div class="cp-field"><label class="cp-label" for="url">Address</label><input class="cp-input" id="url"></div>' +
      '<div class="cp-field"><label class="cp-label" for="key">API key</label><input class="cp-input" id="key" aria-describedby="key-help"><span class="cp-help" id="key-help">From Sonarr.</span></div>',
  );
  doc.body.append(form);
  const get = (id: string) => form.querySelector(`#${id}`) as HTMLInputElement;
  return {
    form,
    summary: form.querySelector(".cp-notice") as HTMLElement,
    url: get("url"),
    key: get("key"),
  };
}

const heading = (n: number) => `${String(n)} fields need a fix before this saves`;

/** The elements `el`'s id-list attribute `name` points at, in its order. */
const byIds = (el: Element, name: string): (Element | null)[] =>
  (el.getAttribute(name) ?? "")
    .split(/\s+/)
    .filter((id) => id !== "")
    .map((id) => document.getElementById(id));

describe("reportErrors", () => {
  it("marks each field and lists them all in the summary, which takes focus, for two or more", async () => {
    const { form, summary, url, key } = source();
    reportErrors(
      form,
      [
        { field: url, message: "Enter the address." },
        { field: key, message: "Paste the key." },
      ],
      { summary, heading },
    );
    expect([url.getAttribute("aria-invalid"), key.getAttribute("aria-invalid")]).toEqual([
      "true",
      "true",
    ]);
    expect(document.getElementById("url-error")?.textContent).toBe("Enter the address.");
    expect(key.getAttribute("aria-describedby")).toBe("key-help key-error");
    expect(summary.hidden).toBe(false);
    expect(document.activeElement).toBe(summary);
    expect(summary.querySelector("strong")?.textContent).toBe(
      "2 fields need a fix before this saves",
    );
    const links = [...summary.querySelectorAll("a")];
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Address", "#url"],
      ["API key", "#key"],
    ]);
    await userEvent.click(links[1] as HTMLAnchorElement);
    expect(document.activeElement).toBe(key);
  });

  it("names the summary it focuses by its heading and describes it by its list, as a group", () => {
    const { form, summary, url, key } = source();
    const errors = [
      { field: url, message: "Enter the address." },
      { field: key, message: "Paste the key." },
    ];
    reportErrors(form, errors, { summary, heading });
    expect(document.activeElement).toBe(summary);
    expect(summary.getAttribute("role")).toBe("group");
    expect(byIds(summary, "aria-labelledby")).toEqual([summary.querySelector("strong")]);
    expect(byIds(summary, "aria-describedby")).toEqual([summary.querySelector("ul")]);
    reportErrors(form, errors, { summary, heading: () => "Fix these" });
    expect(byIds(summary, "aria-labelledby").map((el) => el?.textContent)).toEqual(["Fix these"]);
    expect(byIds(summary, "aria-describedby")).toEqual([summary.querySelector("ul")]);
  });

  it("keeps a role the summary already has", () => {
    const { form, summary, url, key } = source();
    summary.setAttribute("role", "region");
    reportErrors(
      form,
      [
        { field: url, message: "Enter the address." },
        { field: key, message: "Paste the key." },
      ],
      { summary, heading },
    );
    expect(summary.getAttribute("role")).toBe("region");
    expect(byIds(summary, "aria-labelledby")).toEqual([summary.querySelector("strong")]);
  });

  it("moves focus to the field for one error, and hides the summary", () => {
    const { form, summary, key } = source();
    reportErrors(form, [{ field: key, message: "Paste the key." }], { summary, heading });
    expect(summary.hidden).toBe(true);
    expect(document.activeElement).toBe(key);
  });

  it("clears the errors a later call no longer names, keeping what was typed and the field's help", () => {
    const { form, summary, url, key } = source();
    key.value = "typed";
    reportErrors(
      form,
      [
        { field: url, message: "Enter the address." },
        { field: key, message: "Paste the key." },
      ],
      { summary, heading },
    );
    reportErrors(form, [{ field: url, message: "Start with http://." }], { summary, heading });
    expect(key.hasAttribute("aria-invalid")).toBe(false);
    expect(key.getAttribute("aria-describedby")).toBe("key-help");
    expect(document.getElementById("key-error")?.hidden).toBe(true);
    expect(key.value).toBe("typed");
    expect(document.getElementById("url-error")?.textContent).toBe("Start with http://.");
    reportErrors(form, [], { summary, heading });
    expect(url.hasAttribute("aria-invalid")).toBe(false);
  });

  it("clears what it showed once the form's reset has run uncancelled", async () => {
    const { form, summary, url, key } = source();
    url.defaultValue = "http://sonarr.lan";
    url.value = "";
    reportErrors(
      form,
      [
        { field: url, message: "Enter the address." },
        { field: key, message: "Paste the key." },
      ],
      { summary, heading },
    );
    const stop = (e: Event): void => {
      e.preventDefault();
    };
    form.addEventListener("reset", stop);
    form.reset();
    await new Promise((done) => setTimeout(done, 20));
    expect([url.getAttribute("aria-invalid"), summary.hidden]).toEqual(["true", false]);
    form.removeEventListener("reset", stop);
    form.reset();
    await expect
      .poll(() => [
        url.hasAttribute("aria-invalid"),
        key.hasAttribute("aria-invalid"),
        summary.hidden,
      ])
      .toEqual([false, false, true]);
    expect([url.value, key.getAttribute("aria-describedby")]).toEqual([
      "http://sonarr.lan",
      "key-help",
    ]);
    expect(document.getElementById("url-error")?.hidden).toBe(true);
  });

  it("has a field error showError showed cleared by its form's reset", async () => {
    const { form, url } = source();
    showError(url, "Enter the address.");
    form.reset();
    await expect.poll(() => url.hasAttribute("aria-invalid")).toBe(false);
    expect(document.getElementById("url-error")?.hidden).toBe(true);
  });

  it("hides its notice of a document error once the form's reset has run", async () => {
    const { form, summary } = source();
    const notice = document.createElement("div");
    notice.hidden = true;
    form.prepend(notice);
    reportErrors(form, [{ message: "These settings changed on another device." }], {
      summary,
      heading,
      notice,
    });
    expect(notice.hidden).toBe(false);
    form.reset();
    await expect.poll(() => notice.hidden).toBe(true);
  });

  it("writes into the error the field already names, whatever its id, instead of making a second", () => {
    const { form, summary, url } = source();
    const error = document.createElement("span");
    error.className = "cp-field-error";
    error.id = "address-problem";
    error.hidden = true;
    url.after(error);
    url.setAttribute("aria-describedby", "address-problem");
    reportErrors(form, [{ field: url, message: "Enter the address." }], { summary, heading });
    expect(form.querySelectorAll(".cp-field-error")).toHaveLength(1);
    expect([error.hidden, error.textContent]).toEqual([false, "Enter the address."]);
    expect(url.getAttribute("aria-describedby")).toBe("address-problem");
    clearError(url);
    expect([error.hidden, url.hasAttribute("aria-describedby")]).toEqual([true, false]);
  });

  it("finds the markup's error again after a clear, so a later report makes no second one", () => {
    const { form, summary, url } = source();
    const error = document.createElement("span");
    error.className = "cp-field-error";
    error.id = "address-problem";
    const icon = document.createElement("span");
    icon.className = "cp-icon";
    error.append(icon);
    error.hidden = true;
    url.after(error);
    url.setAttribute("aria-describedby", "address-problem");
    reportErrors(form, [{ field: url, message: "Enter the address." }], { summary, heading });
    clearError(url);
    reportErrors(form, [{ field: url, message: "Start with http://." }], { summary, heading });
    expect(form.querySelectorAll(".cp-field-error")).toHaveLength(1);
    expect([error.firstElementChild, error.textContent, error.hidden]).toEqual([
      icon,
      "Start with http://.",
      false,
    ]);
  });

  it("keeps the icon an error was written with, and clears one field on request", () => {
    const { form, summary, url } = source();
    const error = document.createElement("span");
    error.className = "cp-field-error";
    error.id = "url-error";
    const icon = document.createElement("span");
    icon.className = "cp-icon";
    error.append(icon, "Old words");
    url.after(error);
    reportErrors(form, [{ field: url, message: "New words" }], { summary, heading });
    expect(error.firstElementChild).toBe(icon);
    expect(error.textContent).toBe("New words");
    clearError(url);
    expect([
      url.hasAttribute("aria-invalid"),
      error.hidden,
      url.hasAttribute("aria-describedby"),
    ]).toEqual([false, true, false]);
  });
});

describe("showError writes only what changed", () => {
  it("rewrites no data-cp-error when a field shows a second error", async () => {
    const { url } = source();
    showError(url, "Enter the address.");
    const writes = await sameValueWrites(url, () => {
      showError(url, "Enter a full address.");
    }, ["data-cp-error"]);
    expect([writes, url.getAttribute("data-cp-error")]).toEqual([[], "form"]);
  });
});

describe("a set of radios", () => {
  function choices(): { form: HTMLFormElement; summary: HTMLElement; first: HTMLInputElement } {
    const form = document.createElement("form");
    // Static test markup, never caller text.
    form.setHTMLUnsafe(
      '<div class="cp-notice" data-tone="danger" hidden><div data-part="body"></div></div>' +
        '<fieldset class="cp-choices"><legend class="cp-label">Your choice</legend>' +
        '<label class="cp-list-row"><input class="cp-radio" type="radio" name="c" id="c1"><span>Newest first</span></label>' +
        '<label class="cp-list-row"><input class="cp-radio" type="radio" name="c"><span>Oldest first</span></label></fieldset>' +
        '<div class="cp-field"><label class="cp-label" for="why">Your reason</label><textarea class="cp-input" id="why"></textarea></div>',
    );
    document.body.append(form);
    return {
      form,
      summary: form.querySelector(".cp-notice") as HTMLElement,
      first: form.querySelector("#c1") as HTMLInputElement,
    };
  }

  it("shows the set's error at the end of its fieldset, not inside a choice's row", () => {
    const { first } = choices();
    showError(first, "Choose one.");
    const error = document.getElementById("c1-error") as HTMLElement;
    expect(error.parentElement?.localName).toBe("fieldset");
    expect(error.previousElementSibling?.matches("label.cp-list-row")).toBe(true);
    expect(error.textContent).toBe("Choose one.");
  });

  it("names the set's link in the summary by its legend", () => {
    const { form, summary, first } = choices();
    const why = form.querySelector("textarea") as HTMLTextAreaElement;
    reportErrors(
      form,
      [
        { field: first, message: "Choose one." },
        { field: why, message: "Shorten it." },
      ],
      { summary, heading },
    );
    expect([...summary.querySelectorAll("a")].map((a) => a.textContent)).toEqual([
      "Your choice",
      "Your reason",
    ]);
  });
});

describe("a form not yet in the document", () => {
  it("shows a field's error under it, joined by aria-describedby, then clears it", () => {
    const form = document.createElement("form");
    // Static test markup, never caller text.
    form.setHTMLUnsafe(
      '<div class="cp-field"><label class="cp-label" for="msg">Message</label><textarea class="cp-input" id="msg" aria-describedby="msg-help"></textarea><span class="cp-help" id="msg-help">Markdown works.</span><p class="cp-field-error" id="msg-error" hidden></p></div>',
    );
    const field = form.querySelector("textarea") as HTMLTextAreaElement;
    const error = form.querySelector("#msg-error") as HTMLElement;
    showError(field, "This conversation takes no reply.");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(error.hidden).toBe(false);
    expect(error.textContent).toBe("This conversation takes no reply.");
    expect(field.getAttribute("aria-describedby")?.split(" ")).toContain("msg-error");
    document.body.append(form);
    clearError(field);
    expect(field.hasAttribute("aria-invalid")).toBe(false);
    expect(error.hidden).toBe(true);
  });
});

function settings(): {
  form: HTMLFormElement;
  summary: HTMLElement;
  notice: HTMLElement;
  name: HTMLInputElement;
  every: HTMLInputElement;
  sources: HTMLElement;
  alerts: HTMLElement;
} {
  // Static test markup, never caller text. The categories after the first
  // are hidden until their nav link is pressed, as an app shows one at a time.
  document.body.setHTMLUnsafe(
    '<nav><a href="#account">Account and security</a><a href="#sources">Sources</a><a href="#alerts">Alerts</a></nav>' +
      '<form class="cp-form" novalidate>' +
      '<div class="cp-notice" data-variant="banner" hidden><div data-part="body"></div></div>' +
      '<div class="cp-notice" data-tone="danger" hidden><div data-part="body"></div></div>' +
      '<section id="account" aria-labelledby="account-h"><h2 id="account-h">Account and security</h2>' +
      '<div class="cp-field"><label class="cp-label" for="name">Display name</label><input class="cp-input" id="name"></div></section>' +
      '<section id="sources" hidden><h2>Sources</h2>' +
      '<section aria-label="Sonarr"><div class="cp-field"><label class="cp-label" for="every">Check every</label><input class="cp-input" id="every"></div></section></section>' +
      '<section id="alerts" aria-label="Alerts" hidden><h2>When to tell you</h2>' +
      '<details><summary>More</summary><div class="cp-field"><label class="cp-label" for="quiet">Quiet hours</label><input class="cp-input" id="quiet"></div></details></section>' +
      "</form>",
  );
  for (const a of document.querySelectorAll("nav a")) {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      for (const s of document.querySelectorAll<HTMLElement>("form > section")) {
        s.hidden = `#${s.id}` !== a.getAttribute("href");
      }
    });
  }
  const form = document.querySelector("form") as HTMLFormElement;
  const [notice, summary] = [...form.querySelectorAll<HTMLElement>(".cp-notice")] as [
    HTMLElement,
    HTMLElement,
  ];
  return {
    form,
    summary,
    notice,
    name: form.querySelector("#name") as HTMLInputElement,
    every: form.querySelector("#every") as HTMLInputElement,
    sources: form.querySelector("#sources") as HTMLElement,
    alerts: form.querySelector("#alerts") as HTMLElement,
  };
}

const items = (summary: HTMLElement) =>
  [...summary.querySelectorAll("li")].map((li) => li.textContent);

describe("reportErrors across sections", () => {
  it("names a field by its outermost section and its label", () => {
    const { form, summary, name, every } = settings();
    reportErrors(
      form,
      [
        { field: name, message: "Enter a name." },
        { field: every, message: "Enter 5 minutes or more." },
      ],
      { summary, heading },
    );
    expect(items(summary)).toEqual(["Account and security: Display name", "Sources: Check every"]);
  });

  it("links an error to its control in another category, opening that category first", async () => {
    const { form, summary, name, every, sources } = settings();
    reportErrors(
      form,
      [
        { field: name, message: "Enter a name." },
        { field: every, message: "Enter 5 minutes or more." },
      ],
      { summary, heading },
    );
    await userEvent.click(summary.querySelectorAll("a")[1] as HTMLAnchorElement);
    expect(sources.hidden).toBe(false);
    expect(document.activeElement).toBe(every);
  });

  it("opens a closed details around the control as well as its category", async () => {
    const { form, summary, name, alerts } = settings();
    const quiet = form.querySelector("#quiet") as HTMLInputElement;
    reportErrors(
      form,
      [
        { field: name, message: "Enter a name." },
        { field: quiet, message: "End after it starts." },
      ],
      { summary, heading },
    );
    expect(items(summary)[1]).toBe("Alerts: Quiet hours");
    await userEvent.click(summary.querySelectorAll("a")[1] as HTMLAnchorElement);
    expect([alerts.hidden, (alerts.querySelector("details") as HTMLDetailsElement).open]).toEqual([
      false,
      true,
    ]);
    expect(document.activeElement).toBe(quiet);
  });

  it("opens the category of a lone field's error and focuses the field, the summary hidden", () => {
    const { form, summary, every, sources } = settings();
    reportErrors(form, [{ field: every, message: "Enter 5 minutes or more." }], {
      summary,
      heading,
    });
    expect(sources.hidden).toBe(false);
    expect(document.activeElement).toBe(every);
    expect(summary.hidden).toBe(true);
  });

  it("opens a closed details inside a hidden category for a lone field's error", () => {
    const { form, summary, alerts } = settings();
    const quiet = form.querySelector("#quiet") as HTMLInputElement;
    reportErrors(form, [{ field: quiet, message: "End after it starts." }], { summary, heading });
    expect([alerts.hidden, (alerts.querySelector("details") as HTMLDetailsElement).open]).toEqual([
      false,
      true,
    ]);
    expect(document.activeElement).toBe(quiet);
  });

  it("lists an error with no control under its section's link, which focuses the section's heading", async () => {
    const { form, summary, sources } = settings();
    reportErrors(form, [{ section: sources, message: "Two sources use one address." }], {
      summary,
      heading,
    });
    expect(summary.hidden).toBe(false);
    expect(document.activeElement).toBe(summary);
    expect(summary.querySelector("strong")?.textContent).toBe(
      "1 fields need a fix before this saves",
    );
    expect(items(summary)).toEqual(["Sources: Two sources use one address."]);
    const a = summary.querySelector("a") as HTMLAnchorElement;
    expect([a.textContent, a.getAttribute("href")]).toEqual(["Sources", "#sources"]);
    await userEvent.click(a);
    const h = sources.querySelector("h2") as HTMLElement;
    expect([sources.hidden, document.activeElement]).toEqual([false, h]);
    expect(h.getAttribute("tabindex")).toBe("-1");
    h.blur();
    expect(h.hasAttribute("tabindex")).toBe(false);
  });

  it("gives a section with no id one, so its link has somewhere to go", () => {
    const { form, summary, every } = settings();
    const sonarr = every.closest("section") as HTMLElement;
    reportErrors(form, [{ section: sonarr, message: "Sonarr did not answer." }], {
      summary,
      heading,
    });
    const a = summary.querySelector("a") as HTMLAnchorElement;
    expect(sonarr.id).not.toBe("");
    expect([a.textContent, a.getAttribute("href")]).toEqual(["Sonarr", `#${sonarr.id}`]);
  });

  it("shows a document's own error in the notice and focuses it when it is the only one", () => {
    const { form, summary, notice } = settings();
    reportErrors(form, [{ message: "These settings changed on another device." }], {
      summary,
      heading,
      notice,
    });
    expect([notice.hidden, notice.textContent, summary.hidden]).toEqual([
      false,
      "These settings changed on another device.",
      true,
    ]);
    expect(document.activeElement).toBe(notice);
    reportErrors(form, [], { summary, heading, notice });
    expect(notice.hidden).toBe(true);
  });

  it("names the notice it focuses by its sentences, as a group", () => {
    const { form, summary, notice } = settings();
    reportErrors(form, [{ message: "These settings changed on another device." }], {
      summary,
      heading,
      notice,
    });
    expect(document.activeElement).toBe(notice);
    expect(notice.getAttribute("role")).toBe("group");
    expect(byIds(notice, "aria-labelledby")).toEqual([notice.querySelector("[data-part='body']")]);
  });

  it("lists every document error in the notice, and the field beside it in the summary", () => {
    const { form, summary, notice, name } = settings();
    reportErrors(
      form,
      [
        { message: "Saved elsewhere." },
        { field: name, message: "Enter a name." },
        { message: "Reload first." },
      ],
      { summary, heading, notice },
    );
    expect([...notice.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
      "Saved elsewhere.",
      "Reload first.",
    ]);
    expect([summary.hidden, items(summary), document.activeElement]).toEqual([
      false,
      ["Account and security: Display name"],
      summary,
    ]);
    expect(summary.querySelector("strong")?.textContent).toBe(
      "1 fields need a fix before this saves",
    );
  });

  it("lists a document's error as a plain item of the summary when there is no notice", () => {
    const { form, summary, notice } = settings();
    reportErrors(form, [{ message: "The server refused the save." }], { summary, heading });
    expect([summary.hidden, items(summary), summary.querySelectorAll("a").length]).toEqual([
      false,
      ["The server refused the save."],
      0,
    ]);
    expect(notice.hidden).toBe(true);
  });
});

describe("the form helpers in a second document", () => {
  it("writes a field's error beside the icon its markup gave it", () => {
    const { doc } = frame();
    const { form, summary, url } = source(doc);
    const error = doc.createElement("span");
    error.className = "cp-field-error";
    error.id = "url-error";
    const icon = doc.createElement("span");
    icon.className = "cp-icon";
    error.append(icon, "Old words");
    url.after(error);
    reportErrors(form, [{ field: url, message: "New words" }], { summary, heading });
    expect(error.firstElementChild).toBe(icon);
    expect(error.textContent).toBe("New words");
    expect(url.getAttribute("aria-invalid")).toBe("true");
  });

  it("opens a closed details around a lone field's error", () => {
    const { doc } = frame();
    const { form, summary, key } = source(doc);
    const details = doc.createElement("details");
    details.append(doc.createElement("summary"), key.parentElement as HTMLElement);
    form.append(details);
    reportErrors(form, [{ field: key, message: "Paste the key." }], { summary, heading });
    expect(details.open).toBe(true);
  });

  it("finds the changed controls of a form", () => {
    const { doc } = frame();
    const form = doc.createElement("form");
    const area = doc.createElement("textarea");
    const select = doc.createElement("select");
    select.append(new Option("a"), new Option("b"));
    const radio = doc.createElement("input");
    radio.type = "radio";
    radio.name = "r";
    const send = doc.createElement("input");
    send.type = "submit";
    form.append(area, select, radio, send);
    doc.body.append(form);
    area.value = "typed";
    select.selectedIndex = 1;
    radio.checked = true;
    expect(changesIn(form)).toEqual([area, select, radio]);
  });

  it("puts a piece back once its form's reset has run", async () => {
    const { doc } = frame();
    const form = doc.createElement("form");
    const box = doc.createElement("div");
    form.append(box);
    doc.body.append(form);
    let now: Values = { tags: ["a"] };
    const life = new AbortController();
    registerPiece(
      {
        element: box,
        value: () => now,
        set: (v) => {
          now = v;
        },
      },
      life.signal,
    );
    now = { tags: ["a", "b"] };
    form.reset();
    await expect.poll(() => now).toEqual({ tags: ["a"] });
    life.abort();
  });
});
