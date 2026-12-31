import type { ClientResult } from "@cplieger/reactive/fetch";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import type { Entry } from "../../forms/draw/fields.js";
import type { SectionCalls, SectionView } from "../../forms/draw/section.js";
import { useSystemSheet } from "../../system/test-helpers/css.js";
import { settings, type OwnSection, type Place, type SettingsPageOptions } from "./settings.js";

useSystemSheet();

interface Mail {
  readonly host: string;
  readonly port: number;
}
const FIELDS: readonly Entry[] = [
  { name: "host", label: "Server", kind: "text", help: "Where your mail goes out." },
  {
    group: "Safety",
    fields: [
      { name: "port", label: "Port", kind: "number" },
      {
        name: "tls",
        label: "Encryption",
        kind: "choice",
        choices: [
          { value: "always", text: "Always" },
          { value: "never", text: "Never, not even a password" },
        ],
      },
    ],
  },
];
let stored: Mail & { readonly tls: string };
let reads: number;
let hold: Promise<undefined> | undefined;
const answer = (): ClientResult<SectionView<object>, string> => ({
  ok: true,
  status: 200,
  data: { value: stored, tag: String(reads), secrets: {} },
  headers: new Headers(),
});
const MAIL: SectionCalls<object> = {
  get: async () => {
    reads += 1;
    await hold;
    return answer();
  },
  save: ({ body }) => {
    stored = body.value as typeof stored;
    return Promise.resolve(answer());
  },
};

let host: HTMLElement;
let life: AbortController;
let opened: string[];
beforeEach(() => {
  stored = { host: "mail.example.org", port: 25, tls: "always" };
  reads = 0;
  hold = undefined;
  opened = [];
  host = document.createElement("div");
  host.className = "cp";
  document.body.append(host);
  life = new AbortController();
});
afterEach(() => {
  life.abort();
  host.remove();
  // WebKit takes 100 of these in ten seconds, those of the files before too.
  if (location.hash !== "") {
    history.replaceState(null, "", location.pathname + location.search);
  }
});

const own = (more: Partial<OwnSection> = {}): OwnSection => ({
  name: "account",
  label: "Your account",
  terms: ["Password", "Passkeys"],
  open: (box) => {
    opened.push("account");
    box.textContent = "Two passkeys";
    return undefined;
  },
  ...more,
});
const make = (more: Partial<SettingsPageOptions> = {}) =>
  settings(host, {
    sections: [
      { name: "mail", label: "Mail", calls: MAIL, fields: FIELDS },
      own(),
      own({ name: "tools", label: "Tools", terms: ["Email"] }),
    ],
    signal: life.signal,
    ...more,
  });
const nav = (): HTMLElement => host.querySelector("nav") as HTMLElement;
const rows = (): readonly string[] =>
  [...nav().querySelectorAll(".cp-list-row")].map((one) => one.textContent);
const press = (text: string): void => {
  const row = [...nav().querySelectorAll<HTMLElement>(".cp-list-row")].find((one) =>
    one.textContent.includes(text),
  );
  if (row === undefined) {
    throw new Error(`no row "${text}" among ${rows().join(", ")}`);
  }
  row.click();
};
const shown = (): string | undefined =>
  host.querySelector("section:not([hidden]) > h2")?.textContent;
const field = (name: string): HTMLInputElement =>
  host.querySelector(`[data-field="${name}"] input`) as HTMLInputElement;
const isRead = (): Promise<void> =>
  vi.waitFor(() => {
    expect(field("host").value).not.toBe("");
  });
const type = (name: string, text: string): void => {
  field(name).value = text;
  field(name).dispatchEvent(new InputEvent("input", { bubbles: true }));
};
const search = (text: string): void => {
  const input = nav().querySelector("input") as HTMLInputElement;
  input.focus();
  input.value = text;
  input.dispatchEvent(new InputEvent("input", { bubbles: true }));
};

describe("a page of one section", () => {
  it("shows it alone, with nothing to choose or to search", async () => {
    make({ sections: [{ name: "mail", label: "Mail", calls: MAIL, fields: FIELDS }] }).show();
    await expect.element(page.getByRole("textbox", { name: "Server" })).toBeInTheDocument();
    expect(host.querySelector("h2")?.textContent).toBe("Mail");
    expect(host.querySelector("nav, input[type=search]")).toBeNull();
  });
});

describe("the sections of the settings", () => {
  it("open one after the other, each made once and only when it is asked for", async () => {
    make().show();
    expect(shown()).toBe("Mail");
    await isRead();
    expect(opened).toEqual([]);
    press("Your account");
    expect(shown()).toBe("Your account");
    expect(host.textContent).toContain("Two passkeys");
    press("Mail");
    press("Your account");
    expect(opened).toEqual(["account"]);
    expect(reads).toBe(1);
    expect(nav().querySelector("[aria-current=page]")?.textContent).toBe("Your account");
  });

  it("keep what is typed while another one is open, with a mark for it", async () => {
    make().show();
    await isRead();
    type("host", "mine");
    expect(rows()[0]).toBe("Mail, unsaved changes");
    press("Tools");
    press("Mail");
    expect(field("host").value).toBe("mine");
    type("host", "mail.example.org");
    expect(rows()[0]).toBe("Mail");
  });

  it("take the focus to the heading when a person opens them, and not with the page", async () => {
    const made = make();
    made.show({ section: "tools" });
    expect(document.activeElement).toBe(document.body);
    press("Mail");
    expect(document.activeElement?.textContent).toBe("Mail");
    await isRead();
    field("host").focus();
    made.show({ section: "mail" });
    expect(document.activeElement).toBe(field("host"));
  });

  it("stand under their headings", () => {
    make({
      sections: [
        own({ name: "a", label: "A", group: "You" }),
        own({ name: "b", label: "B", group: "You" }),
        own({ name: "c", label: "C", group: "The app" }),
      ],
    }).show();
    expect([...nav().querySelectorAll(".cp-list-heading")].map((one) => one.textContent)).toEqual([
      "You",
      "The app",
    ]);
    expect(nav().querySelectorAll("ul")).toHaveLength(2);
  });

  it("say when an address names one that is gone, and show the first", async () => {
    const made = make();
    made.show({ section: "old", item: "port" });
    expect(shown()).toBe("Mail");
    expect(host.querySelector("[role=status]")?.textContent).toContain("not there any more");
    await isRead();
    expect(document.activeElement).toBe(document.body);
    made.show({ section: "mail" });
    expect(host.querySelector("[role=status]")).toBeNull();
  });

  it("say when one could not be opened, and try again in a new box", async () => {
    const heard = vi.fn((e: Event) => {
      e.preventDefault();
    });
    addEventListener("error", heard, { signal: life.signal });
    let tries = 0;
    const ends: AbortSignal[] = [];
    make({
      sections: [
        own({
          open: async (box, { signal }) => {
            tries += 1;
            ends.push(signal);
            box.append("half ");
            await Promise.resolve();
            if (tries === 1) {
              throw new Error("no chunk");
            }
            box.append("whole");
          },
        }),
      ],
    }).show();
    await vi.waitFor(() => {
      expect(host.querySelector("[role=alert]")?.textContent).toContain(
        "Your account could not be opened.",
      );
    });
    expect(heard).toHaveBeenCalledOnce();
    host.querySelector<HTMLElement>("[role=alert] button")?.click();
    await vi.waitFor(() => {
      expect(host.querySelector("section")?.textContent).toBe("Your accounthalf whole");
    });
    expect(ends.map(({ aborted }) => aborted)).toEqual([true, false]);
  });

  it("read themselves again after they were saved elsewhere, and keep what is typed", async () => {
    const changed = vi.fn();
    const made = make({
      sections: [
        { name: "mail", label: "Mail", calls: MAIL, fields: FIELDS },
        own({ open: () => ({ changed }) }),
      ],
    });
    made.show();
    await isRead();
    type("host", "mine");
    stored = { ...stored, port: 587 };
    made.changed("mail");
    made.changed("account");
    await vi.waitFor(() => {
      expect(field("port").value).toBe("587");
    });
    expect(field("host").value).toBe("mine");
    expect(changed).not.toHaveBeenCalled();
    press("Your account");
    await vi.waitFor(() => {
      made.changed("account");
      expect(changed).toHaveBeenCalled();
    });
  });

  it("say that one loads, and tell it afterwards that it was saved elsewhere meanwhile", async () => {
    const changed = vi.fn();
    const loads = Promise.withResolvers<{ changed: () => void }>();
    const made = make({ sections: [own({ open: () => loads.promise })] });
    made.show();
    expect(host.querySelector("section")?.textContent).toContain("Loading…");
    made.changed("account");
    loads.resolve({ changed });
    await vi.waitFor(() => {
      expect(changed).toHaveBeenCalledOnce();
    });
    expect(host.querySelector("section")?.textContent).not.toContain("Loading…");
  });

  it("mark one that says that changes wait in it", () => {
    let waits: (n: number) => void = () => undefined;
    make({
      sections: [
        own({
          open: (_, at) => {
            ({ waits } = at);
            return undefined;
          },
        }),
        own({ name: "tools", label: "Tools" }),
      ],
    }).show();
    waits(2);
    expect(rows()).toEqual(["Your account, unsaved changes", "Tools"]);
    waits(0);
    expect(rows()).toEqual(["Your account", "Tools"]);
  });

  it("tell nothing to one that comes after they have ended", async () => {
    const changed = vi.fn();
    const loads = Promise.withResolvers<{ changed: () => void }>();
    const made = make({ sections: [own({ open: () => loads.promise })] });
    made.show();
    made.changed("account");
    life.abort();
    loads.resolve({ changed });
    await new Promise((done) => {
      setTimeout(done, 20);
    });
    expect(changed).not.toHaveBeenCalled();
  });

  it("say nothing of one that fails after they have ended", async () => {
    const heard = vi.fn((e: Event) => {
      e.preventDefault();
    });
    addEventListener("error", heard);
    const loads = Promise.withResolvers<undefined>();
    make({ sections: [own({ open: () => loads.promise })] }).show();
    life.abort();
    loads.reject(new Error("ended"));
    await new Promise((done) => {
      setTimeout(done, 20);
    });
    removeEventListener("error", heard);
    expect(heard).not.toHaveBeenCalled();
  });

  it("end with the signal", () => {
    let at: AbortSignal | undefined;
    const made = make({
      sections: [
        own({
          open: (_, { signal }) => {
            at = signal;
            return undefined;
          },
        }),
        own({ name: "tools", label: "Tools" }),
      ],
    });
    made.show();
    life.abort();
    expect(at?.aborted).toBe(true);
    press("Tools");
    made.show({ section: "tools" });
    expect(shown()).toBe("Your account");
  });
});

describe("a place in the settings", () => {
  it("is a field, which gets the focus once it is there", async () => {
    const ready = Promise.withResolvers<undefined>();
    hold = ready.promise;
    const made = make();
    made.show({ section: "mail", item: "port" });
    ready.resolve(undefined);
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(field("port"));
    });
    expect(field("port").closest("[data-field]")?.getAnimations()).toHaveLength(1);
    made.show({ section: "mail", item: "host" });
    expect(document.activeElement).toBe(field("host"));
    stored = { ...stored, port: 465 };
    made.changed("mail");
    await vi.waitFor(() => {
      expect(field("port").value).toBe("465");
    });
    expect(document.activeElement).toBe(field("host"));
  });

  it("is forgotten when a person has gone elsewhere before it was there", async () => {
    const ready = Promise.withResolvers<undefined>();
    hold = ready.promise;
    const made = make();
    made.show({ section: "mail", item: "port" });
    press("Tools");
    press("Mail");
    ready.resolve(undefined);
    await isRead();
    expect(document.activeElement?.textContent).toBe("Mail");
  });

  it("waits for its own section and not for one that is read meanwhile", async () => {
    const ready = Promise.withResolvers<undefined>();
    hold = ready.promise;
    const point = vi.fn();
    const loads = Promise.withResolvers<{ point: (item: string) => void }>();
    const made = make({
      sections: [
        { name: "mail", label: "Mail", calls: MAIL, fields: FIELDS },
        own({ open: () => loads.promise }),
      ],
    });
    made.show();
    made.show({ section: "account", item: "Passkeys" });
    ready.resolve(undefined);
    await isRead();
    loads.resolve({ point });
    await vi.waitFor(() => {
      expect(point).toHaveBeenCalledWith("Passkeys");
    });
  });

  it("takes no focus later, for a field that was not shown when it was asked for", async () => {
    const fields: readonly Entry[] = [
      { name: "host", label: "Server", kind: "text" },
      { name: "port", label: "Port", kind: "number", when: ({ tls }) => tls === "never" },
      { name: "tls", label: "Encryption", kind: "text" },
    ];
    const made = make({ sections: [{ name: "mail", label: "Mail", calls: MAIL, fields }] });
    made.show({ section: "mail", item: "port" });
    await isRead();
    expect(field("port")).toBeNull();
    made.show({ section: "mail", item: "port" });
    stored = { ...stored, tls: "never" };
    made.changed("mail");
    await vi.waitFor(() => {
      expect(field("port")).not.toBeNull();
    });
    expect(document.activeElement).toBe(document.body);
  });

  it("is told to a section of its own, once that is there", async () => {
    const point = vi.fn();
    const ready = Promise.withResolvers<{ point: (item: string) => void }>();
    const made = make({ sections: [own({ open: () => ready.promise })] });
    made.show({ section: "account", item: "Passkeys" });
    ready.resolve({ point });
    await vi.waitFor(() => {
      expect(point).toHaveBeenCalledExactlyOnceWith("Passkeys");
    });
    made.show({ section: "account", item: "Password" });
    expect(point).toHaveBeenLastCalledWith("Password");
  });

  it("is a link with an address, which the app follows", async () => {
    const seen = vi.fn((e: Event) => {
      e.preventDefault();
    });
    host.addEventListener("click", seen);
    make({
      href: ({ section, item }) => `/settings/${section}${item === undefined ? "" : `#${item}`}`,
    }).show();
    const link = nav().querySelectorAll<HTMLAnchorElement>("a.cp-list-row")[2];
    expect(link?.getAttribute("href")).toBe("/settings/tools");
    link?.click();
    expect(seen).toHaveBeenCalledOnce();
    expect(shown()).toBe("Mail");
    search("port");
    expect(nav().querySelector("a.cp-list-row")?.getAttribute("href")).toBe("/settings/mail#port");
    await isRead();
  });

  it("is told to the app instead, but for a press that opens it elsewhere", async () => {
    const went: Place[] = [];
    make({
      href: ({ section }) => `#${section}`,
      go: (to) => {
        went.push(to);
      },
    }).show();
    press("Tools");
    expect(went).toEqual([{ section: "tools" }]);
    expect(shown()).toBe("Mail");
    const other = new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true });
    host.addEventListener("click", (e) => {
      expect(e.defaultPrevented).toBe(false);
      e.preventDefault();
    });
    nav().querySelectorAll("a.cp-list-row")[2]?.dispatchEvent(other);
    expect(went).toHaveLength(1);
    await isRead();
  });

  it("asks nothing for a link to another section, and asks for one out of them", async () => {
    host.addEventListener("click", (e) => {
      e.preventDefault();
    });
    make({
      href: ({ section, item = "" }) => `/?settings=${section}&at=${encodeURIComponent(item)}`,
    }).show();
    await isRead();
    type("host", "mine");
    press("Tools");
    search("passkeys");
    press("Passkeys");
    expect(document.querySelector("dialog[open]")).toBeNull();
    const out = document.createElement("a");
    out.href = "/?library";
    host.append(out);
    out.click();
    await vi.waitFor(() => {
      expect(document.querySelector("dialog[open]")?.textContent).toContain("Discard");
    });
  });
});

describe("the search of the settings", () => {
  it("finds a section, a field, a term, and what a field says of itself", async () => {
    make().show();
    await isRead();
    search("p");
    expect(rows()).toEqual([
      "PortMail",
      "PasswordYour account",
      "PasskeysYour account",
      "EncryptionMail",
    ]);
    search("mail");
    expect(rows()).toEqual(["Mail", "EmailTools", "ServerMail"]);
    search("tools");
    expect(rows()).toEqual(["Tools"]);
    search("zzz");
    expect(nav().textContent).toContain("Nothing found for “zzz”.");
  });

  it("finds a list by the fields of its rows", () => {
    const sites: Entry = {
      name: "sites",
      label: "Sites",
      kind: "rows",
      key: "id",
      one: "Site",
      add: "Add a site",
      fields: [
        { name: "url", label: "Address", kind: "text", help: "With https in front" },
        { name: "every", label: "Every", kind: "number" },
      ],
    };
    make({
      sections: [own(), { name: "feeds", label: "Feeds", calls: MAIL, fields: [sites] }],
    }).show();
    for (const text of ["address", "https"]) {
      search(text);
      expect(rows()).toEqual(["SitesFeeds"]);
    }
  });

  it("goes to what is pressed and gives the sections back", async () => {
    make().show();
    await isRead();
    press("Tools");
    search("port");
    press("Port");
    expect(shown()).toBe("Mail");
    expect(document.activeElement).toBe(field("port"));
    expect(rows()).toEqual(["Mail", "Your account", "Tools"]);
    expect(nav().querySelector("input")?.value).toBe("");
  });

  it("takes the first with Enter, and ends with Escape", async () => {
    make().show();
    await isRead();
    search("encr");
    await userEvent.keyboard("{Escape}");
    expect(rows()).toHaveLength(3);
    expect(nav().querySelector("input")?.value).toBe("");
    search("serv");
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement).toBe(field("host"));
  });

  it.each([{ isComposing: true }, { keyCode: 229 }])(
    "leaves Enter and Escape to an input method that takes them: %o",
    async (mark) => {
      make().show();
      await isRead();
      search("serv");
      const before = rows();
      for (const key of ["Enter", "Escape"]) {
        const event = new KeyboardEvent("keydown", {
          key,
          ...mark,
          bubbles: true,
          cancelable: true,
        });
        nav().querySelector("input")?.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
      }
      expect(nav().querySelector("input")?.value).toBe("serv");
      expect(rows()).toEqual(before);
    },
  );

  it("shows sections in a small box under the open one's name", async () => {
    host.style.inlineSize = "24rem";
    make().show();
    await isRead();
    const unfold = page.elementLocator(nav()).getByRole("button", { name: "Mail" });
    await expect.element(unfold).toBeVisible();
    const list = nav().querySelector("ul") as HTMLElement;
    expect(getComputedStyle(list).display).toBe("none");
    await unfold.click();
    expect(getComputedStyle(nav().querySelector("ul") as HTMLElement).display).not.toBe("none");
    press("Mail");
    expect(document.activeElement?.tagName).toBe("H2");
    press("Tools");
    expect(getComputedStyle(nav().querySelector("ul") as HTMLElement).display).toBe("none");
    search("port");
    expect(nav().querySelector("[aria-expanded]")).toBeNull();
    expect(getComputedStyle(nav().querySelector("ul") as HTMLElement).display).not.toBe("none");
  });

  it("stands beside the open section where there is room", async () => {
    host.style.inlineSize = "60rem";
    make().show();
    await isRead();
    expect(getComputedStyle(nav().querySelector("[aria-expanded]") as HTMLElement).display).toBe(
      "none",
    );
    expect(nav().getBoundingClientRect().right).toBeLessThan(
      (host.querySelector("section") as HTMLElement).getBoundingClientRect().left,
    );
  });
});
