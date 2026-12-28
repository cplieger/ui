/**
 * form.ts — the gallery's one form: the limits of a machine, with a made-up
 * server that checks while one types, refuses a name, and is changed by
 * somebody else.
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
