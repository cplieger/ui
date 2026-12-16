/**
 * chart.ts — `renderChart()` builds a chart inside an app's
 * `<figure class="cp-chart">`: its plot, legend row, summary and table
 * view, through one lifecycle of loading, empty, error and full states.
 * @module
 */

import { whenAborted } from "../../core/lifetime/lifetime.js";
import { localeOf } from "../../core/locale/locale.js";
import { frameRead, type Write } from "../../core/measure/measure.js";
import { h, setAttr, uid } from "../../core/tree/tree.js";
import { announce } from "../../feedback/announce/announce.js";
import { skeletonTiming, type SkeletonTimingController } from "../../feedback/skeleton/skeleton.js";
import { asOfWords } from "../frame/describe.js";
import { legendList } from "../legend/legend.js";
import { afterFontsSettle } from "../scale/measure.js";
import { syncTable, tableView } from "../table/view.js";

import { colourKey, drawPlot, frameLegend, readMetrics, sizeKey } from "./draw.js";
import { explore } from "./explore.js";
import { facetLayout, facetWidths, panelGrid } from "./facets.js";
import { layout, type Floors, type Layout, type Metrics, type TreeKept } from "./layout.js";
import { chartModel, type Model } from "./model.js";
import { chipChosen, overall, readoutWidths, totalWord, type Widths } from "./readout.js";
import type { ChartSpec } from "./spec.js";
import { shortDescription, summaryOf } from "./summary.js";
import { namedRows, tableModel } from "./table.js";
import { chartWords, type ChartWords, type Words } from "./words.js";
import { isHTML } from "../../core/realm/realm.js";

/** What a draw reads of the plot's layout. */
interface Sizes {
  readonly metrics: Metrics;
  readonly box: number;
  readonly width: number;
}

export type { ChartFrame, ChartSpec, Mark } from "./spec.js";
export type { ChartWords } from "./words.js";

export interface ChartOptions {
  /** Tears the chart down to static content: a drawn plot becomes an image. */
  readonly signal?: AbortSignal;
  /** The app's Table view button, a `.cp-filter-chip` written `hidden`. */
  readonly toggle?: HTMLButtonElement;
  /** Default: the `lang` of the figure or its nearest ancestor. */
  readonly locale?: string;
  /** An IANA time zone for time ticks and instants. Default: the page's. */
  readonly timeZone?: string;
  readonly words?: ChartWords;
}

export interface Chart {
  /** Validates `spec` and throws a `RangeError` or `TypeError` naming the
   *  broken rule before anything changes; then draws it, or stores it while
   *  the skeleton keeps its minimum. Ignored once the signal has aborted. */
  update(spec: ChartSpec): void;
  /** Back to the loading state, for a new range: drops the drawing, its
   *  readings, its table and its summary. Ignored once aborted. */
  loading(): void;
  /** Shows the app's `.cp-notice`: in the plot's place unless a good render
   *  came since the last loading(); when one did, under whatever that render
   *  showed, the plot or the empty words. Ignored once aborted. */
  error(notice: HTMLElement): void;
  /** The summary in the current state. It is "" in failed, in loading with
   *  nothing stored, while a stored error waits, and torn down from failed,
   *  loading or settling. */
  readonly summary: string;
  /** Shows the table view (true) or the plot (false), as the toggle does;
   *  remembered until there is a drawing to switch from. */
  showTable(on: boolean): void;
}

interface ReadLine {
  readonly panel: string;
  readonly text: string;
}

type State = "loading" | "settling" | "empty" | "ready" | "failed" | "refreshFailed" | "tornDown";

/** What a call made while loading leaves for the render the timing commits. */
type Item = { readonly model: Model } | { readonly notice: HTMLElement };

/** The skeleton's show delay and minimum, `docs/guide/status.md` "Loading". */
const SHOW_MS = 200;
const MIN_MS = 400;

/** Figures holding a live chart. */
const live = new WeakSet<HTMLElement>();
/** What a torn-down chart left in its figure, cleared by the next render. */
const leftovers = new WeakMap<HTMLElement, readonly Element[]>();

function caption(figure: HTMLElement): { title: HTMLElement; summary: HTMLElement } {
  const cap = figure.querySelector(":scope > figcaption");
  if (cap === null) {
    throw new TypeError("renderChart: the figure needs a <figcaption>, the chart's title");
  }
  let title = cap.querySelector<HTMLElement>(':scope > [data-part="title"]');
  if (title === null) {
    title = h("span", { "data-part": "title" });
    const content = document.createRange();
    content.selectNodeContents(cap);
    title.append(content.extractContents());
    cap.append(title);
  }
  for (const line of cap.querySelectorAll(':scope > [data-part="read"]')) {
    line.remove();
  }
  let summary = cap.querySelector<HTMLElement>(':scope > [data-part="summary"]');
  if (summary === null) {
    summary = h("p", { "data-part": "summary" });
    cap.append(summary);
  }
  return { title, summary };
}

// The words of the notes `lay` draws on `model`'s plot, in their numbers' order.
const noteTexts = (model: Model, lay: Layout): string[] =>
  lay.notes.map((n) => {
    const m = model.marks[n.mark];
    return m?.kind === "text" ? m.text : "";
  });

const grow = (floor: Widths | undefined, now: Widths): Widths =>
  floor?.values.length !== now.values.length
    ? now
    : {
        ...(now.panel === undefined ? {} : { panel: Math.max(floor.panel ?? 0, now.panel) }),
        at: Math.max(floor.at, now.at),
        values: now.values.map((v, k) => Math.max(v, floor.values[k] ?? 0)),
        total: Math.max(floor.total, now.total),
      };

/**
 * Builds a chart inside `figure`, a `<figure class="cp-chart">` the app owns
 * with its `<figcaption>`, whose words become the title. `spec` is null
 * while the first load runs. Throws when `figure` already holds a live
 * chart, since a chart's data changes through `update`, or when `spec`
 * breaks a rule. A figure whose chart was torn down can be rendered again.
 */
export function renderChart(
  figure: HTMLElement,
  spec: ChartSpec | null,
  options: ChartOptions = {},
): Chart {
  if (live.has(figure)) {
    throw new DOMException(
      "renderChart: the figure already holds a live chart",
      "InvalidStateError",
    );
  }
  const { signal, toggle } = options;
  const locale = options.locale ?? localeOf(figure);
  const timeZone = options.timeZone;
  const words: Words = chartWords(options.words);
  const first = spec === null ? undefined : chartModel(spec, locale, timeZone);
  const { title, summary: summaryEl } = caption(figure);
  for (const el of leftovers.get(figure) ?? []) {
    el.remove();
  }
  leftovers.delete(figure);
  live.add(figure);

  const base = figure.id === "" ? uid("chart") : figure.id;
  title.id = `${base}-title`;
  summaryEl.id = `${base}-summary`;
  figure.setAttribute("aria-labelledby", title.id);
  figure.setAttribute("aria-describedby", summaryEl.id);
  figure.tabIndex = -1;

  const box = h("div", { "data-part": "loading" });
  box.setAttribute("aria-hidden", "true");
  const skeleton = document.createElement("div");
  skeleton.className = "cp-skeleton";
  const empty = h("p", { "data-part": "empty" });
  empty.className = "cp-empty";
  const legend = legendList();
  legend.dataset["part"] = "legend";
  const plot = h("div", { "data-part": "plot" });
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  const howTo = document.createElement("span");
  howTo.id = `${base}-howto`;
  howTo.hidden = true;
  howTo.textContent = words.howTo;
  plot.append(svg, howTo);
  const list = h("ol", { "data-part": "notes" });
  const panel = h("div", { "data-part": "table" });
  panel.className = "cp-panel";
  panel.dataset["flush"] = "";
  panel.hidden = true;

  const life = new AbortController();
  const explorer = explore(plot, svg, legend, words, life.signal);
  // Small multiples' grid, in the svg's place while the drawing has facets.
  const grid = panelGrid(legend, words, howTo.id, life.signal);
  const panels = grid.element;
  const resetExplorers = (): void => {
    explorer.reset();
    grid.reset();
  };
  let state: State = "loading";
  // What the good render since the last loading() showed, if one came.
  let shown: "ready" | "empty" | undefined;
  let drawn: Model | undefined;
  let notice: HTMLElement | undefined;
  let summary = "";
  const view = tableView(
    toggle,
    () => {
      if (hasDrawing()) {
        guard(showView);
      }
    },
    life.signal,
  );
  let tableStale = true;
  let plotStale = true;
  let floors: Floors = { axis: 0, label: 0 };
  let widths: Widths | undefined;
  let lastHeight: number | undefined;
  // The chart's width the drawing was laid out at, which the observer's
  // first entry, sent once observing starts, usually repeats.
  let drawnBox: number | undefined;
  // The last drawing numbered its notes, so the list below the plot is shown.
  let listed = false;
  // A treemap's rows, which an update of the same names keeps.
  let kept: TreeKept | undefined;

  let timing: SkeletonTimingController | undefined;
  let committed = false;
  let pending = false;
  let stored: Item | undefined;

  // Puts the parts present in their order after the app's own content,
  // moving none already placed, since a move would blur a focused part.
  const arrange = (present: readonly (Element | undefined)[]): void => {
    const order = [box, empty, legend, plot, list, panel, notice];
    for (const el of order) {
      if (el !== undefined && !present.includes(el)) {
        el.remove();
      }
    }
    let after: Element | undefined;
    for (const el of order) {
      if (el === undefined || !present.includes(el)) {
        continue;
      }
      if (el.parentElement !== figure) {
        const next = order.slice(order.indexOf(el) + 1).find((n) => n?.parentElement === figure);
        if (after !== undefined) {
          after.after(el);
        } else if (next !== undefined) {
          next.before(el);
        } else {
          figure.append(el);
        }
      }
      after = el;
    }
  };

  // Runs `change`, then moves focus to the figure when the part that held
  // it was removed, hidden or made unfocusable, so it never falls to the body.
  const guard = (change: () => void): void => {
    const active = figure.ownerDocument.activeElement;
    const watched =
      isHTML(active) && active !== figure && (figure.contains(active) || active === toggle);
    change();
    if (
      watched &&
      (!active.isConnected ||
        !active.checkVisibility() ||
        ((active === plot || panels.contains(active)) && !active.hasAttribute("tabindex")) ||
        figure.ownerDocument.activeElement !== active)
    ) {
      figure.focus({ preventScroll: true });
    }
  };

  const setSummary = (text: string, visible: boolean): void => {
    summary = text;
    summaryEl.textContent = text;
    setAttr(summaryEl, "hidden", visible ? null : "");
  };

  // The figure's description is the summary, then these lines.
  const reads = h("div", { "data-part": "read" });
  reads.id = `${base}-read`;
  // The lines painted last, by panel; undefined until a paint after loading.
  let heard: ReadonlyMap<string, string> | undefined;
  const setReads = (lines: readonly ReadLine[]): void => {
    const all = document.createDocumentFragment();
    for (const { text } of lines) {
      const line = document.createElement("small");
      line.className = "cp-kept";
      line.textContent = text;
      all.append(line);
    }
    reads.replaceChildren(all);
    const any = lines.length > 0;
    if (!any) {
      reads.remove();
    } else if (reads.parentElement === null) {
      summaryEl.after(reads);
    }
    setAttr(figure, "aria-describedby", any ? `${summaryEl.id} ${reads.id}` : summaryEl.id);
  };
  // A read's change since the last paint is said once, a recovery included,
  // since a reader on the plot hears no change to the figure's description.
  const speak = (lines: readonly ReadLine[]): void => {
    const now = new Map(lines.map((l) => [l.panel, l.text]));
    const said = (panel: string, text: string): void => {
      announce(text, "polite", { from: `${base}\u0000${panel}` });
    };
    if (heard !== undefined) {
      for (const [panel, text] of now) {
        if (heard.get(panel) !== text) {
          said(panel, text);
        }
      }
      for (const panel of heard.keys()) {
        if (!now.has(panel)) {
          said(panel, words.read("complete", "", "", panel));
        }
      }
    }
    heard = now;
  };
  const linesOf = (model: Model): ReadLine[] =>
    model.spec.reads.map(({ panel, read }) => ({
      panel,
      text: words.read(
        read.state,
        asOfWords(read.as_of, locale, timeZone),
        read.reason ?? "",
        panel,
      ),
    }));
  // An empty frame whose read was not whole says only how the read went: no
  // data from a failed read is no claim that the range holds none.
  const emptyText = (model: Model, lines: readonly ReadLine[]): string =>
    lines.length > 0 ? "" : (model.spec.empty ?? words.empty);
  const summaryText = (model: Model): string => {
    if (!model.empty) {
      return summaryOf(model, words);
    }
    const lines = linesOf(model);
    return lines.length > 0 ? lines.map((l) => l.text).join("\n") : emptyText(model, lines);
  };

  // The plot's border box fills the figure's content box, which the
  // stylesheet's container queries read.
  const chartWidth = (): number => plot.getBoundingClientRect().width;

  const hasDrawing = (): boolean =>
    state === "ready" || (state === "refreshFailed" && shown === "ready");

  // The numbered markers' words below the plot, in their numbers' order.
  const showNotes = (texts: readonly string[]): void => {
    listed = texts.length > 0;
    if (!listed) {
      list.remove();
      return;
    }
    const items = document.createDocumentFragment();
    for (const text of texts) {
      const li = document.createElement("li");
      li.textContent = text;
      items.append(li);
    }
    list.replaceChildren(items);
    if (list.parentElement !== figure) {
      plot.after(list);
    }
  };

  const readSizes = (): Sizes => ({
    metrics: readMetrics(plot, locale),
    box: chartWidth(),
    width: plot.clientWidth,
  });

  const drawGeometry = (sizes?: Sizes): void => {
    if (drawn === undefined) {
      return;
    }
    if (plot.hidden || !plot.isConnected) {
      plotStale = true;
      return;
    }
    plotStale = false;
    const { metrics, box, width } = sizes ?? readSizes();
    drawnBox = box;
    const facets = drawn.facets;
    if (facets !== undefined) {
      const at = facetLayout(drawn, facets, words, metrics, width, floors, drawnBox);
      floors = at.gutters;
      if (panels.parentElement !== plot) {
        svg.replaceWith(panels);
      }
      showNotes(
        facets.panels.flatMap((p, k) => {
          const lay = at.panels[k]?.lay;
          return lay?.numbered === true ? noteTexts(p.model, lay) : [];
        }),
      );
      widths = grow(widths, facetWidths(drawn, facets, words, metrics.measure));
      grid.draw(drawn, at, widths, metrics);
      return;
    }
    if (panels.parentElement === plot) {
      panels.replaceWith(svg);
    }
    const lay = layout(drawn, words, metrics, width, floors, drawnBox, kept);
    floors = lay.gutters;
    kept = lay.tree?.kept;
    drawPlot(svg, drawn, lay);
    showNotes(lay.numbered ? noteTexts(drawn, lay) : []);
    const none = overall(drawn, words);
    if (none !== undefined) {
      widths = grow(widths, readoutWidths(drawn, words, metrics.measure));
      frameLegend(legend, none, widths, totalWord(drawn, words), chipChosen(drawn));
      const key = sizeKey(drawn, lay) ?? colourKey(drawn, words, metrics.measure);
      if (key !== undefined) {
        legend.append(key);
      }
    }
    explorer.drawn(drawn, lay);
  };

  // Drops the kept gutters and slot widths, then draws now or once shown.
  const measureAfresh = (sizes?: Sizes): void => {
    floors = { axis: 0, label: 0 };
    widths = undefined;
    plotStale = true;
    if (hasDrawing() && !plot.hidden) {
      drawGeometry(sizes);
    }
  };

  const showView = (): void => {
    if (drawn === undefined) {
      return;
    }
    if (view.on) {
      explorer.clear();
      grid.clear();
    }
    if (view.on && tableStale) {
      syncTable(panel, tableModel(drawn, words), { by: title.id }, namedRows(drawn));
      tableStale = false;
    }
    setAttr(panel, "hidden", view.on ? null : "");
    setAttr(legend, "hidden", view.on ? "" : null);
    setAttr(list, "hidden", view.on ? "" : null);
    setAttr(plot, "hidden", view.on ? "" : null);
    if (!view.on && plotStale) {
      drawGeometry();
    }
  };

  const setToggle = (): void => {
    view.offer(hasDrawing());
  };

  // Enters empty or ready with `model`, in the same task.
  const paint = (model: Model): void => {
    setAttr(figure, "aria-busy", "false");
    notice?.remove();
    notice = undefined;
    shown = model.empty ? "empty" : "ready";
    state = shown;
    const lines = linesOf(model);
    setReads(lines);
    speak(lines);
    if (model.empty) {
      resetExplorers();
      drawn = undefined;
      listed = false;
      const text = emptyText(model, lines);
      empty.textContent = text;
      setSummary(text, false);
      summary = summaryText(model);
      arrange([text === "" ? undefined : empty]);
    } else {
      drawn = model;
      setSummary(summaryOf(model, words), true);
      if (model.facets === undefined) {
        grid.reset();
        explorer.data(model);
        howTo.textContent = words.howTo;
        setAttr(plot, "role", "application");
        setAttr(plot, "aria-roledescription", words.chart);
        setAttr(plot, "aria-describedby", howTo.id);
        setAttr(plot, "aria-label", shortDescription(model, words));
        setAttr(plot, "tabindex", "0");
      } else {
        // Each panel's plot is the region and the tab stop.
        explorer.reset();
        grid.data(model);
        howTo.textContent = words.howToPanels;
        for (const name of ["role", "aria-roledescription", "aria-describedby", "aria-label"]) {
          plot.removeAttribute(name);
        }
        plot.removeAttribute("tabindex");
      }
      // The drawing showView makes decides whether the new data numbers its notes.
      listed = false;
      arrange([legend, plot, panel]);
      plotStale = true;
      if (view.on && !panel.hidden) {
        syncTable(panel, tableModel(model, words), { by: title.id }, namedRows(model));
        tableStale = false;
      } else {
        tableStale = true;
      }
      showView();
    }
    setToggle();
  };

  const fail = (el: HTMLElement): void => {
    setAttr(figure, "aria-busy", "false");
    const old = notice;
    notice = el;
    old?.remove();
    if (state === "ready" || (state === "refreshFailed" && shown === "ready")) {
      state = "refreshFailed";
      arrange([legend, plot, listed ? list : undefined, panel, el]);
    } else if (state === "empty" || (state === "refreshFailed" && shown === "empty")) {
      state = "refreshFailed";
      arrange([empty.textContent === "" ? undefined : empty, el]);
    } else {
      state = "failed";
      resetExplorers();
      drawn = undefined;
      listed = false;
      setSummary("", false);
      setReads([]);
      heard = undefined;
      arrange([el]);
    }
    setToggle();
  };

  // The timing's one render: whatever is stored when it runs, or nothing.
  const render = (): void => {
    pending = false;
    if (life.signal.aborted || stored === undefined) {
      return;
    }
    const item = stored;
    stored = undefined;
    guard(() => {
      if ("model" in item) {
        paint(item.model);
      } else {
        fail(item.notice);
      }
    });
  };

  const startLoading = (): void => {
    state = "loading";
    shown = undefined;
    resetExplorers();
    drawn = undefined;
    listed = false;
    stored = undefined;
    notice?.remove();
    notice = undefined;
    tableStale = true;
    setAttr(figure, "aria-busy", "true");
    setSummary("", false);
    setReads([]);
    heard = undefined;
    if (lastHeight !== undefined) {
      box.style.blockSize = `${String(lastHeight)}px`;
    }
    skeleton.remove();
    arrange([box]);
    setToggle();
    committed = false;
    pending = false;
    timing = skeletonTiming(
      () => {
        box.append(skeleton);
      },
      { showDelayMs: SHOW_MS, minVisibleMs: MIN_MS },
    );
  };

  // While loading, `item` waits for the timing's one render: committed now,
  // or drawn at once when that render already ran with nothing stored.
  const store = (item: Item): void => {
    stored = item;
    summary = "notice" in item ? "" : summaryText(item.model);
  };

  const waiting = (): boolean => pending;

  const offer = (item: Item): void => {
    store(item);
    if (committed && !pending) {
      render();
      return;
    }
    if (!pending) {
      committed = true;
      pending = true;
      timing?.commit(render);
    }
    // commit ran the render at once unless the skeleton's minimum still counts.
    if (waiting()) {
      state = "settling";
    }
  };

  let observed: number | undefined;
  // A resize or a settled font redraws with the sizes read in the page's
  // shared pass; only an open tip reads layout again after the draw. Both
  // in one frame draw once.
  let refont = false;
  const redraw = (): Write | undefined => {
    const font = refont;
    refont = false;
    if (!font && (!hasDrawing() || chartWidth() === drawnBox)) {
      return undefined;
    }
    const sizes = hasDrawing() && !plot.hidden && plot.isConnected ? readSizes() : undefined;
    return () => {
      measureAfresh(sizes);
    };
  };
  const redrawing = frameRead(figure, redraw);
  const resize = new ResizeObserver((entries) => {
    const width = entries.at(-1)?.contentRect.width;
    if (width === undefined || width === observed) {
      return;
    }
    observed = width;
    redrawing.queue();
  });
  resize.observe(figure);

  // A face may start loading only once a draw lays out its text, so every
  // load the page starts while the chart lives measures it again once the
  // set settles. WebKit fires no loadingdone for such a load, only loading;
  // chart.test.ts "measures the chart again once the face has loaded" pins it.
  const remeasure = (): void => {
    if (!life.signal.aborted) {
      refont = true;
      redrawing.queue();
    }
  };
  const onFonts = (): void => {
    afterFontsSettle(figure.ownerDocument, remeasure);
  };
  figure.ownerDocument.fonts.addEventListener("loading", onFonts, { signal: life.signal });
  if (figure.ownerDocument.fonts.status === "loading") {
    onFonts();
  }

  const handle: Chart = {
    update(next) {
      if (state === "tornDown") {
        return;
      }
      const model = chartModel(next, locale, timeZone);
      if (state === "loading") {
        guard(() => {
          offer({ model });
        });
      } else if (state === "settling") {
        store({ model });
      } else {
        guard(() => {
          paint(model);
        });
      }
    },
    loading() {
      if (state === "tornDown" || state === "loading") {
        return;
      }
      if (state === "settling") {
        stored = undefined;
        summary = "";
        state = "loading";
        return;
      }
      if (plot.isConnected && !plot.hidden) {
        lastHeight = plot.getBoundingClientRect().height;
      }
      guard(startLoading);
    },
    error(el) {
      if (state === "tornDown") {
        return;
      }
      if (state === "loading") {
        guard(() => {
          offer({ notice: el });
        });
      } else if (state === "settling") {
        store({ notice: el });
      } else {
        guard(() => {
          fail(el);
        });
      }
    },
    get summary() {
      return summary;
    },
    showTable(on) {
      if (state === "tornDown") {
        return;
      }
      view.set(on);
    },
  };

  if (first === undefined) {
    startLoading();
  } else {
    paint(first);
  }
  whenAborted(signal, () => {
    life.abort();
    redrawing.cancel();
    resize.disconnect();
    live.delete(figure);
    guard(() => {
      if (state === "loading" || state === "settling") {
        timing?.cancel();
        stored = undefined;
        summary = "";
        figure.setAttribute("aria-busy", "false");
        arrange([]);
      } else if (hasDrawing()) {
        const faceted = drawn?.facets !== undefined;
        resetExplorers();
        if (faceted) {
          grid.tearDown();
        } else {
          plot.removeAttribute("tabindex");
          plot.removeAttribute("aria-roledescription");
          plot.removeAttribute("aria-describedby");
          plot.setAttribute("role", "img");
        }
        howTo.remove();
      }
      view.offer(false);
      state = "tornDown";
    });
    leftovers.set(
      figure,
      [box, empty, legend, plot, list, panel, notice].filter(
        (el): el is HTMLElement => el?.isConnected === true,
      ),
    );
  });

  return handle;
}
