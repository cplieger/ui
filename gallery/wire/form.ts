/**
 * form.ts — the gallery's one form: the limits of a machine, with a made-up
 * server that checks while one types, refuses a name, and is changed by
 * somebody else; one with a list, whose rows are moved, added and removed; and
 * one whose choices are read; a section of the settings with its three calls;
 * one in steps, each with its test; one with a file; and one with a test
 * beside it.
 */

import {
  form,
  section,
  type FormShown,
  type SectionView,
  type Tested,
  type Values,
} from "@cplieger/ui/form";

const GiB = 1024 ** 3;
const box = document.getElementById("one-form");
if (box !== null) {
  let stored: Values = {
    name: "nas",
    labels: ["linux", "arm64"],
    cpus: 4,
    memory: 8 * GiB,
    repos: "some",
    full: false,
    home: false,
    nightly: "04:17",
    note: "",
  };
  let token: "usable" | "not_set" = "usable";
  let version = 1;
  let refuse = false;
  const later = <T>(value: () => T, ms = 600): Promise<T> =>
    new Promise((done) => {
      setTimeout(() => {
        done(value());
      }, ms);
    });
  const machine = form(box, {
    name: "Machine",
    fields: [
      { name: "name", label: "Name", kind: "text", needed: true, help: "Jobs name it in runs-on." },
      { name: "labels", label: "Labels", kind: "tokens", help: "A job needs all it asks for." },
      {
        group: "Limits of one job",
        fields: [
          { name: "cpus", label: "Processors", kind: "number", min: 0.5, max: 16, step: 0.5 },
          {
            name: "memory",
            label: "Memory",
            kind: "amount",
            of: "bytes",
            unit: "GiB",
            min: GiB / 2,
            max: 64 * GiB,
            help: "Also as 512 MiB or 1.5 GiB.",
          },
        ],
      },
      {
        name: "repos",
        label: "Who may use it",
        kind: "choice",
        choices: [
          { value: "every", text: "Every repository" },
          { value: "some", text: "Only those I choose" },
        ],
      },
      {
        name: "chosen",
        label: "Repositories",
        kind: "tokens",
        needed: true,
        when: (now) => now["repos"] === "some",
      },
      {
        name: "full",
        label: "Full rights",
        kind: "yes",
        help: "A job can do all on this machine.",
      },
      { name: "home", label: "Reach the home network", kind: "yes" },
      { name: "token", label: "Access token", kind: "secret" },
      {
        group: "More",
        folded: true,
        fields: [
          { name: "nightly", label: "Clean up at", kind: "time" },
          { name: "note", label: "Note", kind: "text", lines: 3 },
        ],
      },
    ],
    check: ({ values: now }) =>
      later(
        () => ({
          fields:
            now["full"] === true
              ? { repos: { closed: [{ value: "every", text: "Not together with full rights." }] } }
              : {},
          warnings: [
            ...(now["full"] === true
              ? [{ text: "A job can leave its container and change this machine." }]
              : []),
            ...(now["home"] === true ? [{ text: "A job can reach what runs in your home." }] : []),
          ],
        }),
        300,
      ),
    save: async ({ values, clear, version: from }) => {
      await later(() => undefined);
      if (refuse) {
        refuse = false;
        return {
          refused: [{ field: "name", text: "Another machine has this name. Choose another one." }],
        };
      }
      if (from !== String(version)) {
        return { newer: stands() };
      }
      const { token: _new, ...rest } = values;
      stored = { ...stored, ...rest };
      token = clear.includes("token") ? "not_set" : _new === undefined ? token : "usable";
      version += 1;
      return { saved: stands() };
    },
  });
  const stands = (): FormShown => ({
    of: "nas",
    data: { chosen: ["cplieger/ui"], ...stored },
    secrets: { token },
    version: String(version),
  });
  const on = (what: string, run: () => void): void => {
    document.querySelector(`[data-one-form="${what}"]`)?.addEventListener("click", run);
  };
  on("elsewhere", () => {
    stored = { ...stored, cpus: 6, memory: 16 * GiB, name: "nas-2" };
    version += 1;
    machine.show(stands());
  });
  on("refuse", () => {
    refuse = true;
  });
  machine.show(stands());
}

const list = document.getElementById("rows-form");
if (list !== null) {
  interface Site extends Values {
    readonly id: number;
    readonly key?: string;
  }
  let sites: readonly Site[] = [
    { id: 1, address: "https://one.example", login: "key", limit: 100 },
    { id: 2, address: "https://two.example", login: "name", user: "ada", limit: 50 },
    { id: 3, address: "https://three.example", login: "none", limit: 10 },
  ];
  let keys: ReadonlySet<number> = new Set([1, 2]);
  let version = 1;
  let refuse = false;
  const stands = (): FormShown => ({
    of: "sites",
    data: { sites },
    secrets: Object.fromEntries(
      sites.flatMap(({ id }, i) =>
        keys.has(id) ? [[`sites[${String(i)}].key`, "usable" as const]] : [],
      ),
    ),
    version: String(version),
  });
  const all = form(list, {
    name: "Sites",
    fields: [
      {
        name: "sites",
        label: "Sites, the best one first",
        kind: "rows",
        one: "Site",
        add: "Add a site",
        key: "id",
        ordered: true,
        most: 6,
        title: ({ address }) =>
          typeof address === "string" && address !== "" ? address : undefined,
        start: { address: "", login: "none", limit: 10 },
        fields: [
          { name: "address", label: "Address", kind: "text", format: "url", needed: true },
          { name: "limit", label: "Asked at most", kind: "number", min: 1, unit: "times a day" },
          {
            name: "login",
            label: "Signs in with",
            kind: "shape",
            choices: [
              { value: "none", text: "Nothing", fields: [] },
              {
                value: "key",
                text: "A key",
                fields: [{ name: "key", label: "Key", kind: "secret", needed: true }],
              },
              {
                value: "name",
                text: "A name and a password",
                fields: [
                  { name: "user", label: "Name", kind: "text", needed: true },
                  { name: "key", label: "Password", kind: "secret", needed: true },
                ],
              },
            ],
          },
        ],
      },
    ],
    save: async ({ values, version: from }) => {
      await new Promise((done) => {
        setTimeout(done, 600);
      });
      if (refuse) {
        refuse = false;
        return { refused: [{ field: "sites[0].address", text: "Nobody answers there." }] };
      }
      if (from !== String(version)) {
        return { newer: stands() };
      }
      let next = Math.max(0, ...sites.map(({ id }) => id));
      const sent = (values["sites"] as readonly Site[]).map((site) => ({
        ...site,
        id: site.id ?? (next += 1),
      }));
      const hasKey = ({ id, login, key }: Site): boolean =>
        login !== "none" && (key !== undefined || keys.has(id));
      keys = new Set(sent.filter(hasKey).map(({ id }) => id));
      sites = sent.map(({ key: _new, ...site }) => site);
      version += 1;
      return { saved: stands() };
    },
  });
  const on = (what: string, run: () => void): void => {
    document.querySelector(`[data-rows-form="${what}"]`)?.addEventListener("click", run);
  };
  on("elsewhere", () => {
    sites = sites.filter((_, i) => i !== 1);
    version += 1;
    all.show(stands());
  });
  on("refuse", () => {
    refuse = true;
  });
  all.show(stands());
}

const choices = document.getElementById("choices-form");
if (choices !== null) {
  let fails = false;
  /** Answers after a moment, or not at all where the next one is to fail. */
  const read = <T>(value: T, signal: AbortSignal): Promise<T> =>
    new Promise((done, fail) => {
      const refuse = fails;
      fails = false;
      setTimeout(() => {
        if (refuse || signal.aborted) {
          fail(new Error("Nobody answers there."));
        } else {
          done(value);
        }
      }, 700);
    });
  const PEOPLE = ["ada", "grace", "linus", "margaret", "dennis", "barbara", "ken", "radia"];
  const THINGS = ["player", "server", "tools", "notes", "photos", "mail", "backup", "site"];
  const repositories = (owner: unknown): { value: string; text: string; group: string }[] =>
    THINGS.flatMap((thing) =>
      ["app", "docs", "api"].map((part) => ({
        value: `${String(owner)}/${thing}-${part}`,
        text: `${thing}-${part}`,
        group: part === "docs" ? "Pages" : "Programs",
      })),
    );
  form(choices, {
    name: "Repository",
    fields: [
      {
        name: "server",
        label: "Server",
        kind: "choice",
        choices: [
          { value: "home", text: "At home" },
          { value: "work", text: "At work", help: "Only through the tunnel." },
        ],
      },
      {
        name: "owner",
        label: "Owner",
        kind: "choice",
        needed: true,
        choices: {
          by: ["server"],
          read: ({ server }, signal) =>
            read(
              PEOPLE.slice(server === "home" ? 5 : 0).map((name) => ({ value: name, text: name })),
              signal,
            ),
        },
      },
      {
        name: "main",
        label: "Main repository",
        kind: "choice",
        when: ({ owner }) => owner !== undefined,
        choices: {
          by: ["owner"],
          read: ({ owner }, signal) => read(repositories(owner), signal),
        },
      },
      {
        name: "more",
        label: "Others",
        kind: "choices",
        when: ({ owner }) => owner !== undefined,
        choices: {
          by: ["owner"],
          read: ({ owner }, signal) => read(repositories(owner), signal),
        },
      },
    ],
    save: () =>
      new Promise((done) => {
        setTimeout(() => {
          done(undefined);
        }, 600);
      }),
  }).show({
    data: { server: "home", owner: "ken", main: "ken/player-app", more: ["ken/tools-api"] },
  });
  document.querySelector('[data-choices-form="fail"]')?.addEventListener("click", () => {
    fails = true;
  });
}

const mail = document.getElementById("section-form");
if (mail !== null) {
  interface Mail {
    readonly host: string;
    readonly port: number | null;
    readonly user: string;
  }
  let stored: SectionView<Mail> = {
    value: { host: "mail.example.org", port: 25, user: "ada" },
    tag: "1",
    secrets: { password: "again" },
    offered: { host: "old.example.org", port: 25, user: "ada" },
  };
  let isDown = false;
  let loses = false;
  type Answer<T> =
    | { readonly ok: true; readonly status: 200; readonly data: T; readonly headers: Headers }
    | {
        readonly ok: false;
        readonly failure: "network";
        readonly status: 0;
        readonly sent: true;
        readonly mayHaveRun: boolean;
      };
  const after = <T>(
    data: () => T,
    isLost: () => boolean,
    mayHaveRun: boolean,
  ): Promise<Answer<T>> =>
    new Promise((done) => {
      setTimeout(() => {
        const value = data();
        done(
          isLost()
            ? { ok: false, failure: "network", status: 0, sent: true, mayHaveRun }
            : { ok: true, status: 200, data: value, headers: new Headers() },
        );
      }, 600);
    });
  const part = section<Mail>(mail, {
    name: "Mail",
    calls: {
      get: () =>
        after(
          () => stored,
          () => isDown,
          false,
        ),
      save: ({ body }, opts) => {
        if (loses) {
          setTimeout(() => {
            opts?.onAgain?.({
              ok: false,
              failure: "network",
              status: 0,
              sent: true,
              mayHaveRun: true,
            });
          }, 200);
        }
        return after(
          () => {
            const has = body.secrets?.["password"] !== undefined;
            const { offered: _gone, ...rest } = stored;
            stored = {
              ...rest,
              value: body.value,
              tag: String(Number(stored.tag) + 1),
              secrets: has ? { password: "usable" } : stored.secrets,
            };
            return stored;
          },
          () => {
            const was = loses;
            loses = false;
            return was;
          },
          true,
        );
      },
      check: ({ body }) =>
        after(
          () => ({
            fields: {},
            warnings:
              body.value.port === 25 ? [{ code: "mail_unencrypted", field: "value.port" }] : [],
          }),
          () => false,
          false,
        ),
    },
    fields: [
      { name: "host", label: "Server", kind: "text", needed: true },
      { name: "port", label: "Port", kind: "number", min: 1, max: 65_535 },
      { name: "user", label: "Name", kind: "text" },
      { name: "password", label: "Password", kind: "secret" },
    ],
    texts: { mail_unencrypted: "25 is the port without encryption. Most servers take 587 too." },
  });
  const on = (what: string, run: () => void): void => {
    document.querySelector(`[data-section-form="${what}"]`)?.addEventListener("click", run);
  };
  on("elsewhere", () => {
    stored = { ...stored, value: { ...stored.value, user: "grace" }, tag: "9" };
    void part.reload();
  });
  on("lose", () => {
    loses = true;
  });
  on("down", () => {
    isDown = true;
    void part.reload().then(() => {
      isDown = false;
    });
  });
}

const after = <T>(value: T, signal: AbortSignal): Promise<T> =>
  new Promise((done, no) => {
    const timer = setTimeout(() => {
      done(value);
    }, 600);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      no(signal.reason as Error);
    });
  });
const steps = document.getElementById("steps-form");
if (steps !== null) {
  let isOver = false;
  const site = ({ url }: Values): Tested =>
    url === "https://git.example.org"
      ? { answer: { host: "git.example.org", product: "Gitea", version: "1.26" } }
      : { refused: [{ field: "url", text: "No server that is known here answers there." }] };
  const proof = ({ token }: Values): Tested =>
    token === "wrong"
      ? { refused: [{ field: "token", text: "The server does not know this token." }] }
      : { answer: { login: "ada", owners: ["ada", "tools", "website"] } };
  const connect = form(steps, {
    name: "Connect a server",
    fields: [
      {
        step: "site",
        title: "Address",
        fields: [
          {
            name: "url",
            label: "Address",
            kind: "text",
            format: "url",
            needed: true,
            help: "As you open it in the browser.",
          },
        ],
        test: ({ values }, signal) => after(site(values), signal),
        line: (answers) => {
          const { host, product, version } = answers["site"] as Record<string, string>;
          return `${product ?? ""} ${version ?? ""} at ${host ?? ""}`;
        },
      },
      {
        step: "proof",
        title: "Sign-in",
        help: "The token only has to read.",
        fields: [{ name: "token", label: "Token", kind: "secret", needed: true }],
        test: ({ values }, signal) => after(proof(values), signal),
        line: (answers) => `Signed in as ${String((answers["proof"] as Values)["login"])}`,
      },
      {
        step: "naming",
        title: "Name",
        facts: (answers) => {
          const { login, owners } = answers["proof"] as { login: string; owners: string[] };
          return [
            { label: "Account", value: login },
            { label: "Owners", value: owners },
          ];
        },
        fields: [{ name: "name", label: "Name", kind: "text", needed: true }],
        start: (answers) => ({ name: (answers["site"] as Record<string, string>)["host"] }),
      },
    ],
    submit: "Connect",
    save: (_, signal) => {
      const was = isOver;
      isOver = false;
      return after(
        was
          ? { refused: [{ step: "proof", text: "The sign-in is too long ago. Test it again." }] }
          : undefined,
        signal,
      );
    },
  });
  connect.show({ data: { url: "https://git.example.org" } });
  document.querySelector('[data-steps-form="over"]')?.addEventListener("click", () => {
    isOver = true;
  });
}
const test = document.getElementById("test-form");
if (test !== null) {
  form(test, {
    name: "Sonarr",
    fields: [
      { name: "host", label: "Host", kind: "text", needed: true },
      { name: "port", label: "Port", kind: "number", min: 1, max: 65_535 },
      { name: "key", label: "API key", kind: "secret" },
    ],
    test: ({ values }, signal) =>
      after(
        values["port"] === 1
          ? { refused: [{ field: "port", text: "Nobody answers at this port." }] }
          : { answer: { state: "Sonarr 4.0.9 answers", tone: "success" } },
        signal,
      ),
    save: () => Promise.resolve(undefined),
  }).show({ data: { host: "sonarr", port: 8989 }, secrets: { key: "usable" } });
}

const file = document.getElementById("file-form");
if (file !== null) {
  form(file, {
    name: "Add subtitles",
    fields: [
      {
        name: "files",
        label: "Subtitles",
        kind: "file",
        needed: true,
        several: true,
        accept: [".srt", ".ass"],
        most: 10 * 1024 ** 2,
      },
      {
        name: "language",
        label: "Language",
        kind: "choice",
        choices: [
          { value: "en", text: "English" },
          { value: "fr", text: "French" },
        ],
      },
    ],
    submit: "Add",
    save: () => Promise.resolve(undefined),
  }).show({ data: { language: "en" } });
}
