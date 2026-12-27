/**
 * list.ts — the gallery's one list: entries of a library as a table in groups,
 * with news, acts, boxes, orders, a term in force, rows that open and further
 * rows from a made-up server.
 */

import { list, type Act, type Shown, type StateThing } from "@cplieger/ui/list";

type State = "failed" | "waiting" | "done";

interface Entry {
  readonly id: string;
  readonly title: string;
  readonly year: number;
  readonly state: State;
  readonly size: number;
  readonly fresh?: boolean;
}

const STATES: Readonly<Record<State, StateThing>> = {
  failed: { state: "Needs you", tone: "danger" },
  waiting: { state: "Waiting", tone: "accent", icon: "clock" },
  done: { state: "Done", tone: "success" },
};
const TITLES: readonly (readonly [string, number, State, number])[] = [
  ["Frieren: Beyond Journey's End", 2023, "failed", 61.2],
  ["Delicious in Dungeon", 2024, "done", 48],
  ["Mushi-Shi", 2005, "waiting", 44.8],
  ["Howl's Moving Castle", 2004, "done", 8.1],
  ["Classroom of the Elite, a title so long that it has to end somewhere", 2017, "waiting", 22.1],
  ["Odd Taxi", 2021, "done", 14.6],
  ["Mob Psycho 100 II", 2019, "failed", 18.7],
];
const MORE: readonly (readonly [string, number, State, number])[] = [
  ["The Boy and the Heron", 2023, "done", 31.4],
  ["Dandadan", 2024, "waiting", 27.9],
  ["Haikyu!! To the Top", 2020, "done", 25.3],
];

const box = document.getElementById("one-list");
if (box !== null) {
  let entries: Entry[] = [];
  let failed: string | undefined;
  let more = true;
  let only: State | undefined;
  const take = (from: typeof TITLES): Entry[] =>
    from.map(([title, year, state, size]) => ({ id: title, title, year, state, size }));
  const later = (run: () => void, ms = 700): Promise<void> =>
    new Promise((done) => {
      setTimeout(() => {
        run();
        done();
      }, ms);
    });
  const change = (id: string, to: State): Promise<void> =>
    later(() => {
      entries = entries.map((e) => (e.id === id ? { ...e, state: to } : e));
      show();
    });
  const acts = (e: Entry): readonly Act[] => [
    {
      name: "grab",
      label: "Grab",
      first: true,
      run: () => change(e.id, "waiting"),
      ...(e.state !== "failed" && { closed: "It is on its way or done." }),
    },
    { name: "done", label: "Mark as done", run: () => change(e.id, "done") },
    {
      name: "remove",
      label: "Remove",
      danger: true,
      run: () =>
        later(() => {
          entries = entries.filter(({ id }) => id !== e.id);
          show();
        }),
    },
  ];
  const films = list<Entry>(box, {
    name: "Library",
    key: (e) => e.id,
    go: (e) => `#entry-${encodeURIComponent(e.id)}`,
    by: {
      of: (e) => e.state,
      order: ["failed", "waiting", "done"],
      head: (state, items) => `${STATES[state as State].state}, ${String(items.length)}`,
    },
    columns: [
      {
        head: "Title",
        kind: "title",
        value: (e) => e.title,
        line: (e) => String(e.year),
        sort: (e) => e.title,
      },
      { head: "State", kind: "state", value: (e) => STATES[e.state] },
      {
        head: "Size",
        kind: "number",
        value: (e) => `${e.size.toFixed(1)} GB`,
        sort: (e) => e.size,
      },
    ],
    unfold: {
      open: (at, e) => {
        const facts = document.createElement("dl");
        facts.className = "cp-facts";
        const put = ({ year, size, state }: Entry): void => {
          facts.replaceChildren(
            ...[
              ["Year", String(year)],
              ["Size", `${size.toFixed(1)} GB`],
              ["State", STATES[state].state],
            ].flatMap(([label = "", value = ""]) => {
              const dt = document.createElement("dt");
              const dd = document.createElement("dd");
              dt.textContent = label;
              dd.textContent = value;
              return [dt, dd];
            }),
          );
        };
        put(e);
        at.append(facts);
        return put;
      },
    },
    many: [
      {
        name: "remove",
        label: "Remove",
        danger: true,
        closed: (e) => (e.state === "waiting" ? "It is on its way." : undefined),
        run: (chosen) =>
          later(() => {
            const gone = new Set(chosen.map(({ id }) => id));
            entries = entries.filter(({ id }) => !gone.has(id));
            show();
          }),
      },
    ],
    terms: () => {
      only = undefined;
      show();
    },
    fresh: (e) => e.fresh === true,
    acts,
    empty: "Nothing matches.",
    more: async () => {
      await later(() => {
        entries = [...entries, ...take(MORE)];
        more = false;
      });
      return now();
    },
    retry: () => {
      failed = undefined;
      show();
    },
  });
  const show = (): void => {
    films.show(now());
  };
  const now = (): Shown<Entry> => ({
    items: entries.filter(({ state }) => only === undefined || state === only),
    set: only ?? "",
    more,
    total: entries.length + (more ? MORE.length : 0),
    ...(only !== undefined && { terms: [{ name: "state", text: `State: ${STATES[only].state}` }] }),
    ...(failed !== undefined && { failed }),
  });
  const on = (what: string, run: () => void): void => {
    document.querySelector(`[data-one-list="${what}"]`)?.addEventListener("click", run);
  };
  let news = 0;
  on("news", () => {
    news += 1;
    entries = [
      {
        id: `new ${String(news)}`,
        title: `A new entry, number ${String(news)}`,
        year: 2026,
        state: "failed",
        size: 4,
        fresh: true,
      },
      ...entries,
    ];
    show();
  });
  on("only", () => {
    only = "failed";
    show();
  });
  on("fail", () => {
    failed = "The library could not be read. What stands here is from before.";
    show();
  });
  films.show({});
  void later(() => {
    entries = take(TITLES);
    show();
  }, 1200);
}
