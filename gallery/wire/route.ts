import type { ListDetail } from "@cplieger/ui/list-detail";

// The entries a fragment navigation from the list made, by navigation key,
// which a replace and a reload keep, so Close is one Back to that list or
// else a push of the list's address: never a jump over several entries. Kept
// apart from `history.state`, which is the app's.
const FROM_LIST = "cp-gallery-from-list";

/** The stored keys; none where the page may not use storage, as at an opaque origin. */
const loadMarks = (): Set<string> => {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(FROM_LIST) ?? "[]");
    return new Set(Array.isArray(v) ? v.filter((k): k is string => typeof k === "string") : []);
  } catch {
    return new Set();
  }
};

const saveMarks = (marks: ReadonlySet<string>): void => {
  try {
    sessionStorage.setItem(FROM_LIST, JSON.stringify([...marks]));
  } catch {
    // An opaque origin keeps the marks in memory only.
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
   *  given, renders it, and follows Back, Forward, a fragment's change and a
   *  restore. */
  start(detail: ListDetail, url?: string): void;
}

/** The gallery's sample router for a list-detail whose address is the page's fragment. */
export function routeListDetail(options: ListRouteOptions): ListRoute {
  const { names, list, sync } = options;
  /** Set from a Close's Back until the page arrives, so a second Close leaves no further. */
  let leaving = false;
  const marks = loadMarks();
  /** Whether the entry the fragment navigation under way commits was entered
   *  from the list; null leaves its mark as it is, as a replace keeps the key. */
  let made: boolean | null = null;

  const mark = (): boolean => marks.has(navigation.currentEntry?.key ?? "");

  /** Drops the entry's mark once history no longer holds its key; a replaced
   *  entry is disposed too, its successor keeping the key. */
  const watch = (entry: NavigationHistoryEntry | null): void => {
    if (entry === null || !marks.has(entry.key)) {
      return;
    }
    entry.addEventListener(
      "dispose",
      () => {
        if (!navigation.entries().some((e) => e.key === entry.key)) {
          marks.delete(entry.key);
          saveMarks(marks);
        }
      },
      { once: true },
    );
  };

  // The departing entry is the current one while its navigate event runs
  // (https://html.spec.whatwg.org/multipage/nav-history-apis.html#navigate-event-firing),
  // and a fragment navigation commits, firing currententrychange, in the same
  // task. A traversal and the app's own pushState and replaceState make no mark.
  navigation.addEventListener("navigate", (e) => {
    made = null;
    if (!e.hashChange || e.navigationType === "traverse") {
      return;
    }
    const owned = names(new URL(e.destination.url).hash);
    if (e.navigationType === "push") {
      made = owned && !names(location.hash);
    } else if (!owned) {
      made = false;
    }
  });
  navigation.addEventListener("currententrychange", () => {
    const key = navigation.currentEntry?.key;
    if (made !== null && key !== undefined && made !== marks.has(key)) {
      if (made) {
        marks.add(key);
      } else {
        marks.delete(key);
      }
      saveMarks(marks);
    }
    made = null;
    watch(navigation.currentEntry);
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
      if (url !== undefined) {
        history.replaceState(history.state, "", url);
      }
      for (const entry of navigation.entries()) {
        watch(entry);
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
            history.replaceState(history.state, "", to.href);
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
