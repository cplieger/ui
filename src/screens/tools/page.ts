/**
 * page.ts — draws the tools with `list` and `form`. What a row says and what
 * its buttons do stands in `state.ts`; here is only where it stands.
 * @module
 * @internal
 */

import { isImeKey } from "../../core/ime/ime.js";
import { draw, h, type Kid } from "../../core/draw/draw.js";
import { output, type Output } from "../../content/output/output.js";
import { instances } from "../../core/lifetime/lifetime.js";
import { uid } from "../../core/tree/tree.js";
import { installPress } from "../../core/press/press.js";
import { list, type List } from "../../data/list/list.js";
import { form } from "../../forms/form/form.js";
import { enhanceSearch } from "../../forms/search/search.js";
import { closeDialog, installDialogs } from "../../overlays/dialog/dialog.js";
import { installTooltips } from "../../overlays/tooltip/tooltip.js";
import type { Act, Row } from "./rows.js";
import type { Hit, Search } from "./search.js";
import type { BarAct, Tools } from "./state.js";

/** What the page needs beside the tools. */
export interface ToolsPageOptions {
  /** The tools it shows. They live longer than the page. */
  readonly tools: Tools;
  /** Ends the page. The tools go on. */
  readonly signal?: AbortSignal;
  /** Shows the language servers alone, until a person asks for all tools. */
  readonly servers?: boolean;
  /** Opens the list of tools as a file, in an app that has an editor. */
  readonly openList?: () => void;
  /** Whether an address keeps the page, so a link there asks nothing about
   *  what is not saved. A section of the settings is given it. */
  readonly within?: (to: URL) => boolean;
  /** Told how many changes wait, each time that is another number. */
  readonly onChange?: (waiting: number) => void;
}

/** The most days the server takes. */
const MOST_DAYS = 365;

const pages = instances();

const plain = (name: string, label: string, run: () => void): Act => ({
  name,
  label,
  run: () => {
    run();
    return Promise.resolve();
  },
});

const inUse = (row: Row): Act | undefined => row.acts.find(({ name }) => name === "switch");
const mine = (row: Row): boolean => row.group === "needed" || row.group === "chosen";
/** The word for a state that is worth one. A switch says "off" itself. */
const stateOf = (row: Row) =>
  row.state.tone !== "success" &&
  inUse(row)?.on !== false && { state: row.state.text, tone: row.state.tone };

/**
 * Draws the tools into `host`, which holds nothing else from then on. A second
 * call on the same host replaces the first, and `signal` ends it.
 */
export function mountTools(host: HTMLElement, options: ToolsPageOptions): void {
  const signal = pages.replace(host, options.signal);
  if (signal === null) {
    return;
  }
  const { tools, openList } = options;
  let servers = options.servers === true;
  /** What stands in the page ends with it, and with its own element. */
  const both = (until: AbortSignal): AbortSignal => AbortSignal.any([signal, until]);
  const title = uid("tools-add");
  installPress({ signal });
  installDialogs({ signal });
  installTooltips({ signal });

  /** The button of an act, in a place of its own, so it stays the same one when it becomes another. */
  const button = (place: string, act: Act | undefined, variant?: string): Kid =>
    act !== undefined &&
    h(
      "button",
      {
        key: place,
        class: "cp-button",
        type: "button",
        "data-variant": variant,
        "aria-disabled": act.closed === undefined ? undefined : "true",
        "data-cp-tip": act.closed,
        "aria-busy": act.busy === true ? "true" : undefined,
        on: {
          click: () => {
            if (act.closed === undefined && act.busy !== true && !signal.aborted) {
              void act.run();
            }
          },
        },
      },
      act.label,
    );

  /** Puts a switch of a row where it is wanted. What comes of it stands in the row. */
  const put = async (key: string, name: string, on: unknown): Promise<void> => {
    const act = tools
      .rows(servers)
      ?.find((row) => row.key === key)
      ?.acts.find((one) => one.name === name);
    if (act !== undefined && act.closed === undefined && act.on !== on) {
      await act.run();
    }
  };

  // --- the tools ---

  let rows: List<Row> | undefined;
  const drawRows = (box: Element, until: AbortSignal): void => {
    rows = list<Row>(box as HTMLElement, {
      name: "Tools",
      key: (row) => row.key,
      columns: [
        {
          head: "Tool",
          kind: "title",
          value: (row) => row.name,
          line: (row) => row.error ?? row.about,
        },
        {
          head: "Version",
          value: (row) =>
            [
              row.version,
              row.newer !== undefined && `${row.newer} is out`,
              row.waiting !== undefined && `${row.waiting.version} waits`,
            ]
              .filter(Boolean)
              .join(", "),
        },
        {
          head: "State",
          kind: "state",
          value: (row) => [
            stateOf(row),
            row.acts.some(({ name, on }) => name === "pin" && on === true) && {
              state: "Kept at this version",
            },
            row.badges.map(({ text }) => ({ state: text })),
          ],
        },
        {
          head: "In use",
          value: () => undefined,
          field: {
            name: "switch",
            value: (row) => inUse(row)?.on === true,
            closed: (row) => inUse(row)?.closed,
          },
        },
      ],
      by: {
        of: (row) => tools.heading(row.group),
        level: 2,
        order: [tools.heading("needed"), tools.heading("chosen")],
      },
      acts: (row) => row.acts.filter(({ name, inside }) => name !== "switch" && inside !== true),
      each: true,
      save: async (changes) => {
        for (const { key, values } of changes) {
          await put(key, "switch", values["switch"]);
        }
        return undefined;
      },
      unfold: {
        has: (row) => row.facts.length > 0 || row.acts.some(({ inside }) => inside === true),
        open: drawMore,
      },
      empty: tools.empty(servers),
      retry: () => void tools.refresh(),
      signal: both(until),
    });
  };

  /** What unfolds under a row: its facts, and the switches one needs seldom. */
  const drawMore = (box: HTMLElement, row: Row, until: AbortSignal): ((now: Row) => void) => {
    const inside = (now: Row): readonly Act[] => now.acts.filter((act) => act.inside === true);
    const dataOf = (now: Row): Record<string, boolean> =>
      Object.fromEntries(inside(now).map(({ name, on }) => [name, on === true]));
    const nowOf = (): Row => tools.rows(servers)?.find(({ key }) => key === row.key) ?? row;
    let show: (now: Row) => void = () => undefined;
    const switches = (now: Row, at: Element, gone: AbortSignal): void => {
      const shown = form(at as HTMLElement, {
        name: `More about ${row.name}`,
        each: true,
        fields: inside(now).map(({ name, label, note }) => ({
          name,
          label,
          kind: "yes" as const,
          ...(note !== undefined && { note }),
        })),
        save: async ({ values }) => {
          for (const [name, on] of Object.entries(values)) {
            await put(row.key, name, on);
          }
          return { saved: { data: dataOf(nowOf()) } };
        },
        signal: gone,
      });
      show = (news) => {
        shown.show({ of: row.key, data: dataOf(news) });
      };
    };
    const paintMore = (now: Row): void => {
      const names = inside(now).map(({ name }) => name);
      if (names.length === 0) {
        show = () => undefined;
      }
      draw(
        box,
        now.facts.length > 0 &&
          h(
            "ul",
            { key: "facts", class: "cp-stack", "data-gap": "tight" },
            ...now.facts.map((fact) => h("li", null, fact)),
          ),
        // While the tool is being installed there are none, and afterwards there may be others.
        names.length > 0 &&
          h("div", {
            key: names.join(" "),
            use: (at, gone) => {
              switches(now, at, AbortSignal.any([signal, until, gone]));
            },
          }),
      );
      show(now);
    };
    paintMore(row);
    return paintMore;
  };

  let others: List<Row> | undefined;
  const drawOthers = (box: Element, until: AbortSignal): void => {
    others = list<Row>(box as HTMLElement, {
      name: "Other programs",
      key: (row) => row.key,
      row: {
        title: (row) => row.name,
        line: (row) => row.error ?? row.about,
        facts: (row) => [row.version, row.newer !== undefined && `${row.newer} comes`],
        state: stateOf,
      },
      by: {
        of: (row) => tools.heading(row.group),
        level: 2,
        order: [tools.heading("app"), tools.heading("image"), tools.heading("apt")],
      },
      empty: "",
      signal: both(until),
    });
  };

  // --- the days a version waits ---

  let days: ReturnType<typeof form> | undefined;
  const drawDays = (box: Element, until: AbortSignal): void => {
    days = form(box as HTMLElement, {
      name: "New versions",
      ...(options.within !== undefined && { within: options.within }),
      ...(options.onChange !== undefined && { onChange: options.onChange }),
      fields: [
        {
          name: "days",
          label: "A new version waits",
          kind: "number",
          unit: "days",
          min: 0,
          max: MOST_DAYS,
          help: "An update of all tools takes a version once it has been out that long. 0 takes it at once.",
        },
      ],
      save: async ({ values }) => {
        const wanted = values["days"];
        const got = await tools.saveDays(typeof wanted === "number" ? wanted : 0);
        if (got.saved) {
          return { saved: { data: { days: tools.days() ?? 0 } } };
        }
        return got.now === undefined
          ? { refused: [{ field: "days", text: got.why }] }
          : { newer: { data: { days: got.now } } };
      },
      signal: both(until),
    });
  };

  // --- a tool that is not there yet ---

  let dialog: HTMLDialogElement | undefined;
  let input: HTMLInputElement | undefined;
  let hits: List<Hit> | undefined;
  let search: Search | undefined;
  let searching = new AbortController();
  let order = "fit";
  let unavailable = false;
  const openSearch = (): void => {
    searching = new AbortController();
    search = tools.search(paint, AbortSignal.any([signal, searching.signal]));
    search.ask("", true);
    paint();
    dialog?.showModal();
  };
  const endSearch = (): void => {
    searching.abort();
    search = undefined;
    order = "fit";
    unavailable = false;
    if (input !== undefined) {
      input.value = "";
    }
    paint();
  };
  const drawHits = (box: Element, until: AbortSignal): void => {
    hits = list<Hit>(box as HTMLElement, {
      name: "Tools that were found",
      key: (hit) => hit.key,
      row: {
        title: (hit) => hit.name,
        line: (hit) => hit.about,
        facts: (hit) => [
          ...hit.badges.map(({ text }) => text),
          hit.not !== undefined && { state: hit.not, tone: "warning" },
        ],
      },
      acts: (hit) =>
        hit.not !== undefined
          ? []
          : [
              {
                name: "install",
                label: hit.queued ? "Queued" : "Install",
                first: true,
                ...(hit.queued && { closed: "Its install waits or runs." }),
                run: async () => {
                  const mine = searching;
                  const taken = await hit.install();
                  // The dialog may have been closed and opened for another search meanwhile.
                  if (taken && mine === searching && dialog?.open === true) {
                    closeDialog(dialog);
                  }
                },
              },
            ],
      empty: "",
      signal: both(until),
    });
  };
  const addDialog = (): Kid => {
    const found = search?.found();
    return h(
      "dialog",
      {
        key: "add",
        class: "cp-dialog",
        "aria-labelledby": title,
        on: { close: endSearch },
        use: (el) => {
          dialog = el as HTMLDialogElement;
        },
      },
      h(
        "div",
        { "data-part": "frame" },
        h("header", null, h("h2", { id: title }, "Add a tool")),
        h(
          "div",
          { class: "cp-dialog-body" },
          h(
            "div",
            { class: "cp-toolbar" },
            h(
              "div",
              {
                class: "cp-search",
                use: (el, until) => {
                  enhanceSearch(el as HTMLElement, { signal: both(until) });
                },
              },
              h("input", {
                class: "cp-input",
                type: "search",
                placeholder: "Search tools",
                "aria-label": "Search tools",
                enterkeyhint: "search",
                on: {
                  input: () => {
                    search?.ask(input?.value ?? "");
                  },
                  keydown: (event) => {
                    const { key } = event as KeyboardEvent;
                    if (key === "Enter" && !isImeKey(event as KeyboardEvent)) {
                      event.preventDefault();
                      search?.ask(input?.value ?? "", true);
                    }
                  },
                },
                use: (el) => {
                  input = el as HTMLInputElement;
                },
              }),
              h("button", {
                class: "cp-button",
                "data-variant": "quiet",
                type: "button",
                "aria-label": "Clear search",
                "data-cp-tip": "Clear search",
              }),
            ),
            h(
              "span",
              { class: "cp-select" },
              h(
                "select",
                {
                  class: "cp-input",
                  "aria-label": "Order",
                  value: order,
                  on: {
                    change: (event) => {
                      order = (event.currentTarget as HTMLSelectElement).value;
                      search?.order(order === "name" ? "name" : "fit");
                    },
                  },
                },
                h("option", { value: "fit" }, "Best match first"),
                h("option", { value: "name" }, "By name"),
              ),
            ),
          ),
          h(
            "label",
            { class: "cp-cluster" },
            h("input", {
              class: "cp-switch",
              type: "checkbox",
              role: "switch",
              checked: unavailable,
              on: {
                change: (event) => {
                  unavailable = (event.currentTarget as HTMLInputElement).checked;
                  search?.withUnavailable(unavailable);
                },
              },
            }),
            "Also show what cannot be installed",
          ),
          h("p", { role: "status" }, found?.line),
          h("div", { key: "hits", hidden: (found?.hits ?? []).length === 0, use: drawHits }),
          h("p", { hidden: (found?.note ?? "") === "" }, found?.note),
        ),
        h(
          "footer",
          null,
          h(
            "button",
            {
              class: "cp-button",
              type: "button",
              on: {
                click: () => {
                  if (dialog !== undefined) {
                    closeDialog(dialog);
                  }
                },
              },
            },
            "Close",
          ),
        ),
      ),
    );
  };

  // --- together ---

  let lines: Output | undefined;

  const paint = (): void => {
    if (signal.aborted) {
      return;
    }
    const bar = tools.bar();
    const all = tools.rows(servers);
    const failed = tools.failed();
    const waits = tools.days();
    const rest = all?.filter((row) => !mine(row)) ?? [];
    const { work } = bar;
    const now = (act: BarAct): Act => act.stop ?? act;
    draw(
      host,
      h(
        "div",
        // A second page in the same host begins anew.
        { key: title, class: "cp-stack" },
        h(
          "div",
          { key: "bar", class: "cp-toolbar" },
          button("add", plain("add", "Add a tool", openSearch), "primary"),
          button("update", now(bar.update)),
          button("refresh", now(bar.refresh)),
          openList !== undefined &&
            button("file", plain("file", "Open the list as a file", openList), "quiet"),
        ),
        work !== undefined &&
          h(
            "section",
            { key: "work", class: "cp-stack", "aria-label": "The job that runs" },
            h(
              "div",
              { class: "cp-toolbar" },
              h("span", { role: "status" }, work.headline),
              button("stop", work.stop),
            ),
            work.lines.length > 0 &&
              h("div", {
                key: "output",
                use: (el, until) => {
                  lines = output(el as HTMLElement, {
                    name: "Output of the job",
                    signal: both(until),
                  });
                },
              }),
          ),
        servers &&
          h(
            "div",
            { key: "only", class: "cp-toolbar" },
            h("span", null, "Only the language servers are shown."),
            button(
              "all",
              plain("all", "Show all tools", () => {
                servers = false;
                paint();
                host.querySelector("button")?.focus();
              }),
              "quiet",
            ),
          ),
        h("div", { key: servers ? "servers" : "tools", use: drawRows }),
        bar.list !== undefined && h("small", { key: "list" }, bar.list.join(" · ")),
        waits !== undefined && h("div", { key: "days", use: drawDays }),
        rest.length > 0 &&
          h(
            "details",
            { key: "others" },
            h("summary", null, `Other programs (${String(rest.length)})`),
            h("div", { use: drawOthers }),
          ),
        addDialog(),
      ),
    );
    lines?.show(work?.lines ?? []);
    rows?.show({
      ...(all !== undefined && { items: all.filter(mine) }),
      ...(failed !== undefined && { failed }),
    });
    others?.show({ items: rest });
    if (waits !== undefined) {
      days?.show({ of: "days", data: { days: waits } });
    }
    const found = search?.found();
    hits?.show({ items: found?.hits ?? [], set: input?.value.trim() ?? "" });
  };
  tools.watch(paint, signal);
}
