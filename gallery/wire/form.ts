/**
 * form.ts — the gallery's one form: the limits of a machine, with a made-up
 * server that checks while one types, refuses a name, and is changed by
 * somebody else; one with a list, whose rows are moved, added and removed; and
 * one whose choices are read.
 */

import { form, type FormShown, type Values } from "@cplieger/ui/form";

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
  let token: "set" | "not_set" = "set";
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
    check: (now) =>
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
      token = clear.includes("token") ? "not_set" : _new === undefined ? token : "set";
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
        keys.has(id) ? [[`sites[${String(i)}].key`, "set" as const]] : [],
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
          read: ({ server }, _, signal) =>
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
          read: ({ owner }, _, signal) => read(repositories(owner), signal),
        },
      },
      {
        name: "more",
        label: "Others",
        kind: "choices",
        when: ({ owner }) => owner !== undefined,
        choices: {
          by: ["owner"],
          read: ({ owner }, _, signal) => read(repositories(owner), signal),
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
