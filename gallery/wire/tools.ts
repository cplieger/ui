/**
 * tools.ts — the gallery's one page of tools, on a made-up server that
 * installs, updates and removes them in its own memory.
 */

import {
  mountTools,
  tools,
  type Answer,
  type Job,
  type News,
  type ToolInfo,
} from "@cplieger/ui/tools";
import { toast } from "@cplieger/ui/toast";

const box = document.getElementById("tools-page");
if (box !== null) {
  let list: ToolInfo[] = [
    ["gopls", "go:gopls", "0.21.0", { lsp: true, essential: true, dependents: [] }],
    ["go", "go", "1.27.4", { latest: "1.27.5", essential: true, dependents: ["gopls"] }],
    ["jq", "aqua:jqlang/jq", "1.8.2", { description: "Command-line JSON processor", pin: true }],
    [
      "prettier",
      "npm:prettier",
      "3.9.0",
      { waiting_version: "3.10.3", waiting_until: Date.now() + 2e8 },
    ],
    ["ffmpeg", "apt:ffmpeg", "7.1.6", { description: "Video and audio converter" }],
    [
      "terraform-ls",
      "aqua:hashicorp/terraform-ls",
      "",
      { installed: false, last_error: "terraform-ls: the registry did not answer", lsp: true },
    ],
    ["shellcheck", "aqua:koalaman/shellcheck", "0.11.0", { disabled: true, installed: false }],
  ].map(([name, source, version, more]) => ({
    name: name as string,
    source: source as string,
    ...(version !== "" && { version: version as string, installed_version: version as string }),
    installed: true,
    installing: false,
    ...(more as Partial<ToolInfo>),
  }));
  const found = [
    {
      name: "ripgrep",
      source: "aqua:BurntSushi/ripgrep",
      version: "15.1.0",
      description: "Searches files, and fast",
    },
    {
      name: "biome",
      source: "aqua:biomejs/biome",
      version: "2.5.1",
      description: "Formatter and linter for the web",
      lsp: true,
    },
    { name: "htop", source: "apt:htop", version: "3.4.1", description: "Shows what runs" },
  ];
  let days = 2;
  let jobs = 0;
  let hear: (news: News) => void = () => undefined;
  let stop: (() => void) | undefined;
  let active: Job | undefined;
  let recent: Job[] = [];
  /** Says what became of a job, and keeps it for whoever asks. */
  const say = (job: Job): void => {
    const over = job.state !== "queued" && job.state !== "running";
    active = over ? undefined : job;
    recent = over ? [job, ...recent].slice(0, 10) : recent;
    hear({ kind: "job", job });
  };
  const set = (names: readonly string[], more: Partial<ToolInfo>): void => {
    list = list.map((one) => (names.includes(one.name) ? { ...one, ...more } : one));
  };
  /** A job that says a line now and then, and does what it is for at its end. */
  const run = (kind: string, names: readonly string[], done: () => void): Answer => {
    const id = `demo-${String(++jobs)}`;
    const job = { id, kind, names };
    set(names, { installing: true });
    say({ ...job, state: "queued" });
    const end = (state: string): void => {
      clearInterval(timer);
      stop = undefined;
      set(names, { installing: false });
      if (state === "done") {
        done();
      }
      say({ ...job, state });
    };
    let step = 0;
    const timer = setInterval(() => {
      step += 1;
      if (step === 1) {
        say({ ...job, state: "running" });
      }
      hear({ kind: "output", id, lines: [`${names.join(", ")}: step ${String(step)} of 5`] });
      if (step === 5) {
        end("done");
      }
    }, 500);
    stop = () => {
      end("cancelled");
    };
    return { status: 202, body: { job: { ...job, state: "queued" } } };
  };
  const answer = (method: string, path: string, body: Record<string, unknown>): Answer => {
    const [, name = "", what = ""] = (path.split("?")[0] ?? "").split("/");
    if (method === "GET") {
      const answers: Readonly<Record<string, unknown>> = {
        "": {
          tools: list,
          system: [{ name: "git", installed: true }],
          apt_packages: [{ name: "curl", version: "8.14.1" }],
        },
        jobs: { active, waiting: [], recent },
        catalog: {
          source: "refreshed",
          url: "https://example.com",
          entries: 712,
          scheduled: true,
          fetched_at: Date.now() - 6e5,
          refs: { aqua: "v4.541.0" },
        },
        settings: { min_release_age_days: days },
        search: {
          results: found.filter(
            (hit) =>
              hit.name.includes(path.split("q=")[1] ?? "") &&
              !list.some((one) => one.name === hit.name),
          ),
          apt_available: true,
          truncated: false,
        },
      };
      return { status: 200, body: answers[name] };
    }
    if (method === "PUT") {
      days = body["min_release_age_days"] as number;
      return { status: 200, body: { min_release_age_days: days } };
    }
    if (what !== "" && name === "jobs") {
      stop?.();
      return { status: 200, body: { ok: true } };
    }
    if (name === "update") {
      const names = (body["names"] as string[] | undefined) ?? ["go"];
      return run("update", names, () => {
        list = list.map((one) => {
          if (!names.includes(one.name)) {
            return one;
          }
          const { latest, waiting_version: waits, waiting_until: _, ...rest } = one;
          const next = waits ?? latest;
          return { ...rest, ...(next !== undefined && { version: next, installed_version: next }) };
        });
      });
    }
    if (name === "catalog") {
      return run("catalog-refresh", [], () => undefined);
    }
    if (method === "DELETE") {
      const along = (path.split("force=")[1] ?? "").split(",");
      return run("uninstall", [name], () => {
        list = list.filter((one) => one.name !== name && !along.includes(one.name));
      });
    }
    if (method === "PATCH") {
      const { force = [], ...change } = body as Partial<ToolInfo> & {
        readonly force?: readonly string[];
      };
      if (change.disabled === undefined) {
        set([name], change);
        return { status: 202, body: { job: null } };
      }
      set([name, ...force], change);
      return run(change.disabled ? "disable" : "install", [name, ...force], () => {
        set([name, ...force], { installed: change.disabled !== true, last_error: "" });
      });
    }
    const added = name === "" ? (body["name"] as string) : name;
    if (name === "") {
      const hit = found.find((one) => one.name === added);
      list = [
        ...list,
        { name: added, source: hit?.source ?? "", installed: false, installing: true, ...hit },
      ];
    }
    return run("install", [added], () => {
      const version = found.find((one) => one.name === added)?.version ?? "0.38.2";
      set([added], { installed: true, version, installed_version: version, last_error: "" });
    });
  };
  const page = new AbortController();
  mountTools(box, {
    tools: tools({
      app: "Release tracker",
      send: ({ method, path, body }) =>
        new Promise((done) => {
          setTimeout(() => {
            done(structuredClone(answer(method, path, (body ?? {}) as Record<string, unknown>)));
          }, 150);
        }),
      on: (listener) => {
        hear = listener;
      },
      notify: ({ text }) => {
        toast({ title: text });
      },
      signal: page.signal,
    }),
    signal: page.signal,
  });
}
