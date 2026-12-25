import type { ListDetail } from "@cplieger/ui/list-detail";

// The entries a fragment navigation from the list made, one session item per
// navigation key, which a replace and a reload keep, so Close is one Back to
// that list or else a push of the list's address: never a jump over several
// entries. One item per key lets same-origin frames sharing the storage keep
// each other's marks. Kept apart from `history.state`, which is the app's.
const FROM_LIST = "cp-gallery-from-list:";
/** The marks where the page may not use storage. */
const memory = new Set<string>();

const marked = (key: string): boolean => {
  try {
    return sessionStorage.getItem(FROM_LIST + key) !== null;
  } catch {
    return memory.has(key);
  }
};

const setMark = (key: string, on: boolean): void => {
  try {
    if (on) {
      sessionStorage.setItem(FROM_LIST + key, "");
    } else {
      sessionStorage.removeItem(FROM_LIST + key);
    }
  } catch {
    if (on) {
      memory.add(key);
    } else {
      memory.delete(key);
    }
  }
};

/** Whether following `link` navigates this page: HTML's "get an element's target"
 *  (https://html.spec.whatwg.org/multipage/semantics.html#get-an-element's-target)
 *  then "the rules for choosing a navigable"
 *  (https://html.spec.whatwg.org/multipage/document-sequences.html#the-rules-for-choosing-a-navigable),
 *  keywords compared ASCII case-insensitively. */
const navigatesHere = (link: Element): boolean => {
  const target = link.hasAttribute("target")
    ? (link.getAttribute("target") ?? "")
    : (document.querySelector("base[target]")?.getAttribute("target") ?? "");
  if (/[\t\n\r]/.test(target) && target.includes("<")) {
    return false;
  }
  switch (target.replace(/[A-Z]/g, (c) => c.toLowerCase())) {
    case "":
    case "_self":
      return true;
    case "_top":
      return window === window.top;
    case "_parent":
      return window === window.parent;
    case "_blank":
      return false;
    default:
      return target === window.name;
  }
};

interface ListRouteOptions {
  /** Whether a fragment, with its `#`, names an entry the page can show. */
  readonly names: (hash: string) => boolean;
  /** The list's own address, which Close pushes when the entry before it showed no list. */
  readonly list: string;
  /** Renders what the address names, `still` on the page's load; called again
   *  for the same address, it changes nothing. */
  readonly sync: (still: boolean) => void;
}

interface ListRoute {
  /** The list-detail's `onDismiss`. */
  readonly close: () => void;
  /** Rewrites the address of the entry the page loaded on to `url` when
   *  given and a new navigation made that entry, so a reload or a traversal
   *  shows the entry as it was left; renders it, and follows Back, Forward,
   *  a fragment's change and a restore. */
  start(detail: ListDetail, url?: string): void;
}

/** The gallery's sample router for a list-detail whose address is the page's fragment. */
export function routeListDetail(options: ListRouteOptions): ListRoute {
  const { names, list, sync } = options;
  /** Set from a Close's Back until the page arrives, so a second Close leaves no further. */
  let leaving = false;
  /** The entries whose disposal is watched, so a traversal back adds no second listener. */
  const watched = new WeakSet<NavigationHistoryEntry>();
  /** The fragment navigation under way, and whether the entry it commits was
   *  entered from the list; none leaves the mark as it is. */
  let pending: { from: string; type: NavigationType; url: string; made: boolean } | null = null;
  // Where the navigation API has no entries, as at an opaque origin
  // (https://html.spec.whatwg.org/multipage/nav-history-apis.html#navigation-has-entries-and-events-disabled),
  // the mark lives in memory: the address and history length of the entry a
  // push from the list made, until a traversal or another push leaves it.
  let held: { href: string; length: number } | null = null;
  /** The fragment push a press on a row from the list is about to make. */
  let pressed: { from: string; to: string } | null = null;
  let length = history.length;
  /** Whether the popstate the hashchange under way follows grew history. */
  let grew = false;

  const mark = (): boolean => {
    const entry = navigation.currentEntry;
    if (entry !== null) {
      return marked(entry.key);
    }
    return held?.href === location.href && held.length === history.length;
  };
  const owned = (url: string): boolean => names(new URL(url).hash);
  const hold = (to: string, from: string): void => {
    held = owned(to) && !owned(from) ? { href: to, length: history.length } : null;
  };

  /** Drops the entry's mark once history no longer holds its key; a replaced
   *  entry is disposed too, its successor keeping the key. */
  const watch = (entry: NavigationHistoryEntry | null): void => {
    if (entry === null || watched.has(entry) || !marked(entry.key)) {
      return;
    }
    watched.add(entry);
    entry.addEventListener(
      "dispose",
      () => {
        if (!navigation.entries().some((e) => e.key === entry.key)) {
          setMark(entry.key, false);
        }
      },
      { once: true },
    );
  };

  // The departing entry is the current one while its navigate event runs
  // (https://html.spec.whatwg.org/multipage/nav-history-apis.html#navigate-event-firing),
  // and a fragment navigation commits, firing currententrychange, in the same
  // task. A traversal and the app's own pushState and replaceState make no mark.
  // An updateCurrentEntry, even from a later navigate listener, commits nothing
  // (its navigationType is null), so only the commit matching the navigation is marked.
  navigation.addEventListener("navigate", (e) => {
    pending = null;
    const from = navigation.currentEntry?.key;
    if (!e.hashChange || e.navigationType === "traverse" || from === undefined) {
      return;
    }
    const ours = owned(e.destination.url);
    const made = e.navigationType === "push" ? ours && !names(location.hash) : ours ? null : false;
    if (made !== null) {
      pending = { from, type: e.navigationType, url: e.destination.url, made };
    }
  });
  navigation.addEventListener("navigateerror", () => {
    pending = null;
  });
  navigation.addEventListener("currententrychange", (e) => {
    if (e.navigationType === null) {
      return;
    }
    const p = pending;
    pending = null;
    const entry = navigation.currentEntry;
    if (
      p !== null &&
      entry !== null &&
      e.from.key === p.from &&
      e.navigationType === p.type &&
      entry.url === p.url &&
      p.made !== marked(entry.key)
    ) {
      setMark(entry.key, p.made);
    }
    watch(entry);
  });

  const arrive = (): void => {
    leaving = false;
    sync(false);
  };

  return {
    close: () => {
      if (leaving) {
        return;
      }
      if (mark()) {
        leaving = true;
        history.back();
        return;
      }
      history.pushState(null, "", list);
      sync(false);
    },
    start(detail, url) {
      const load = performance.getEntriesByType("navigation")[0];
      if (
        url !== undefined &&
        (!(load instanceof PerformanceNavigationTiming) || load.type === "navigate")
      ) {
        history.replaceState(history.state, "", url);
      }
      for (const entry of navigation.entries()) {
        watch(entry);
      }
      // A fragment navigation fires popstate, then hashchange
      // (https://html.spec.whatwg.org/multipage/browsing-the-web.html#updating-the-document).
      // Registered before `arrive`, so the mark is set before the detail shows.
      // A change no press announced is a push only when history grew, and
      // HashChangeEvent.oldURL then names the entry before it; any other
      // change may be a traversal, which drops the mark.
      if (navigation.currentEntry === null) {
        addEventListener("popstate", () => {
          grew = history.length > length;
          if (pressed?.to === location.href) {
            hold(pressed.to, pressed.from);
          } else if (!grew) {
            held = null;
          }
          pressed = null;
          length = history.length;
        });
        addEventListener("hashchange", (e) => {
          if (grew || history.length > length) {
            hold(e.newURL, e.oldURL);
          }
          grew = false;
          pressed = null;
          length = history.length;
        });
      }
      addEventListener("popstate", arrive);
      addEventListener("hashchange", arrive);
      addEventListener("pageshow", (e) => {
        if (e.persisted) {
          arrive();
        }
      });
      // A press on a link to the address itself would replace its entry, which
      // in Firefox drops its state (https://html.spec.whatwg.org/multipage/browsing-the-web.html#navigate-fragid);
      // the page keeps the entry and only moves focus. While the address names
      // an entry, the detail is one panel whose content a link to another
      // entry changes, so that link replaces the entry, keeping its state.
      document.addEventListener("click", (e) => {
        const link = e.target instanceof Element ? e.target.closest("a[href], area[href]") : null;
        const plain = e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
        if (link === null || !plain || e.defaultPrevented || !navigatesHere(link)) {
          return;
        }
        // From the attribute, since an SVG <a> has no HTML href getter; SVG 2
        // deprecates xlink:href (https://www.w3.org/TR/SVG2/linking.html#AElementHrefAttribute).
        // An address that does not parse is left to the browser.
        const to = URL.parse(link.getAttribute("href") ?? "", link.baseURI);
        pressed =
          navigation.currentEntry === null &&
          to !== null &&
          to.href.split("#")[0] === location.href.split("#")[0] &&
          owned(to.href) &&
          !owned(location.href)
            ? { from: location.href, to: to.href }
            : null;
        if (
          to === null ||
          location.hash === "" ||
          to.href.split("#")[0] !== location.href.split("#")[0]
        ) {
          return;
        }
        if (to.href !== location.href) {
          if (names(location.hash) && names(to.hash)) {
            e.preventDefault();
            const kept = navigation.currentEntry === null && mark();
            history.replaceState(history.state, "", to.href);
            if (kept) {
              held = { href: to.href, length: history.length };
            }
            sync(false);
          }
          return;
        }
        e.preventDefault();
        if (detail.key === null) {
          document.getElementById(location.hash.slice(1))?.scrollIntoView();
        } else {
          detail.show(detail.key);
        }
      });
      sync(true);
    },
  };
}
