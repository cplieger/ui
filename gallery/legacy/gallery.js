import { announce } from "@cplieger/ui/announce";
import { toast } from "@cplieger/ui/toast";

// The gallery's own behaviour for the cards that do not run on src/ yet, in plain DOM.
const root = document.documentElement;

// What @cplieger/ui/icons' createIcons does: an absolute URL per icon, so
// the custom property resolves the same wherever the stylesheet reads it.
function paintIcon(el) {
  el.style.setProperty("--cp-icon-image", `url("${new URL(`icons/svg/${el.dataset.cpIcon}.svg`, location.href)}")`);
}
for (const el of document.querySelectorAll("[data-cp-icon]")) paintIcon(el);
new MutationObserver((records) => {
  for (const r of records) if (r.target instanceof HTMLElement) paintIcon(r.target);
}).observe(document.body, { subtree: true, attributeFilter: ["data-cp-icon"] });
// A spin that runs on the compositor can come back frozen after the tab was
// hidden, until a repaint (a hover) jumps it to its current angle. Re-seating
// each endless animation's clock on return rebuilds it where it should be.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  for (const a of document.getAnimations()) {
    if (a.playState !== "running" || a.effect?.getComputedTiming().iterations !== Infinity) continue;
    const t = a.currentTime;
    a.currentTime = t;
  }
});
const systemMatch = window.matchMedia.bind(window);
const reduced = () =>
  root.dataset.motion === "reduced" ||
  (root.dataset.motion !== "full" && systemMatch("(prefers-reduced-motion: reduce)").matches);
// The page's Reduced motion switch answers the library's reduced-motion
// query, so the scripted demos follow it as an app's follow the system.
window.matchMedia = (q) =>
  /prefers-reduced-motion:\s*reduce/.test(q) ? systemMatch(reduced() ? "all" : "not all") : systemMatch(q);

// Pointer tier: a copy of @cplieger/ui/pointer and @cplieger/ui/pointer/follow.
// A hovering fine pointer beside a touchscreen (an iPad on a Magic Keyboard)
// wins the first guess, a press sets its pointer's tier, and a mouse or
// trackpad that only moves sets fine.
const mq = (q) => matchMedia(q).matches;
root.dataset.pointer =
  mq("(any-pointer: fine)") && mq("(any-hover: hover)") ? "fine" : mq("(any-pointer: coarse)") || navigator.maxTouchPoints > 0 ? "coarse" : "fine";
addEventListener(
  "pointerdown",
  (e) => {
    if (e.pointerType) root.dataset.pointer = e.pointerType === "mouse" ? "fine" : "coarse";
  },
  { capture: true, passive: true },
);
addEventListener(
  "pointermove",
  (e) => {
    if (e.pointerType === "mouse" && root.dataset.pointer !== "fine") root.dataset.pointer = "fine";
  },
  { capture: true, passive: true },
);

// Press: a copy of @cplieger/ui/press's installPress. One data-cp-pressed
// attribute that a mouse, a finger and a key set the same way. :active cannot
// carry it: iOS Safari applies it only under a touchstart listener, and a
// quick tap holds it for a frame or two.
const PRESSABLE = 'button:not(:disabled), label:has(input:not(:disabled)), [role="option"]:not([aria-disabled="true"])';
// Android shows a touch press after its 100ms tap timeout (ViewConfiguration
// TAP_TIMEOUT), so a scroll that starts on a control cancels before it shows.
const TOUCH_DELAY = 100;
// Blink holds :active this long after a tap (kMinimumActiveInterval).
const MIN_HOLD = 150;
const releases = new WeakMap();
let held = null; // { el, id, x, y, timer, since } while a press is down

function pressOn(h) {
  clearTimeout(releases.get(h.el));
  h.el.dataset.cpPressed = "";
  h.since = performance.now();
}

function pressOff(cancel) {
  const h = held;
  held = null;
  if (!h) return;
  clearTimeout(h.timer);
  if (cancel) {
    if (h.since !== undefined) delete h.el.dataset.cpPressed;
    return;
  }
  if (h.since === undefined) pressOn(h); // a tap quicker than TOUCH_DELAY
  const left = MIN_HOLD - (performance.now() - h.since);
  releases.set(
    h.el,
    setTimeout(() => delete h.el.dataset.cpPressed, Math.max(0, left)),
  );
}

document.addEventListener(
  "pointerdown",
  (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    const el = e.target instanceof Element ? e.target.closest(PRESSABLE) : null;
    if (!el) return;
    pressOff(true);
    const h = { el, id: e.pointerId, x: e.clientX, y: e.clientY };
    held = h;
    if (e.pointerType === "touch") h.timer = setTimeout(() => pressOn(h), TOUCH_DELAY);
    else pressOn(h);
  },
  { passive: true },
);
document.addEventListener("pointerup", (e) => held?.id === e.pointerId && pressOff(false));
document.addEventListener("pointercancel", (e) => held?.id === e.pointerId && pressOff(true));
// A finger that travels is scrolling or dragging, whether or not the browser
// has sent pointercancel yet. Android's touch slop is 8dp.
const SLOP = 8;
document.addEventListener(
  "pointermove",
  (e) => {
    if (held?.id !== e.pointerId || e.pointerType !== "touch") return;
    if (Math.hypot(e.clientX - held.x, e.clientY - held.y) > SLOP) pressOff(true);
  },
  { passive: true },
);
document.addEventListener("pointerout", (e) => {
  if (held?.id === e.pointerId && e.pointerType === "mouse" && !held.el.contains(e.relatedTarget)) pressOff(true);
});
document.addEventListener("keydown", (e) => {
  if (e.repeat || !(e.target instanceof Element)) return;
  const el = e.target.closest(PRESSABLE);
  if (!el) return;
  const enter = e.key === "Enter" && el.matches("button");
  if (e.key !== " " && !enter) return;
  pressOff(true);
  held = { el, id: "key" };
  pressOn(held);
  if (enter) pressOff(false);
});
document.addEventListener("keyup", (e) => e.key === " " && held?.id === "key" && pressOff(false));

// Confirm in place: busy for under a second, then done, then back by itself.
// A press while busy or done does nothing, so the button never starts a
// second action it cannot show. Save, Grab and a confirmed delete all run it.
function confirmCycle(b) {
  if (b.dataset.state) return;
  const icon = b.querySelector(".cp-icon");
  const words = b.querySelector(".roll > span, .label");
  const idleIcon = icon.dataset.cpIcon;
  // read at the press: a label such as "Grab 3" changes with the selection
  const idleWords = words.textContent;
  const doneWords = b.querySelector(".roll") ? null : "Saved";
  b.dataset.state = "busy";
  b.setAttribute("aria-busy", "true");
  icon.dataset.cpIcon = "spinner-arc";
  words.textContent = b.dataset.busyWords ?? "Saving…";
  setTimeout(() => {
    b.dataset.state = "done";
    b.removeAttribute("aria-busy");
    icon.dataset.cpIcon = "check";
    if (doneWords) words.textContent = doneWords;
    setTimeout(() => {
      words.textContent = idleWords;
      icon.dataset.cpIcon = idleIcon;
      delete b.dataset.state;
    }, 1600);
  }, 900);
}
for (const b of document.querySelectorAll(".btn-done[data-demo-save]")) {
  b.addEventListener("click", () => confirmCycle(b));
}


// Full-screen previews: the button opens its frame over the window, and
// Escape or a click closes it.
for (const b of document.querySelectorAll("[data-full]")) {
  const screen = b.parentElement.querySelector(".screen");
  const close = () => {
    screen.classList.remove("is-full");
    b.focus();
  };
  b.addEventListener("click", () => {
    screen.classList.add("is-full");
    screen.focus();
  });
  screen.addEventListener("click", () => screen.classList.contains("is-full") && close());
  screen.addEventListener("keydown", (e) => e.key === "Escape" && close());
}

// Page controls
const controls = document.querySelector(".controls");
const control = (name) => controls.querySelector(`[name="${name}"]`);
controls.addEventListener("input", () => {
  root.dataset.theme = control("theme").value;
  root.dataset.motion = control("motion").checked ? "reduced" : "full";
  // A scripted effect already playing stops, as it would never have started.
  if (reduced()) {
    for (const a of document.getAnimations()) {
      if (!(a instanceof CSSAnimation || a instanceof CSSTransition)) a.cancel();
    }
    for (const n of document.querySelectorAll(".cp-sparkle, .cp-sparkles")) n.remove();
  }
  root.style.setProperty("--cp-accent-h", control("hue").value);
  root.style.setProperty("--cp-neutral-h", control("hue").value);
});
control("motion").checked = systemMatch("(prefers-reduced-motion: reduce)").matches;
root.dataset.motion = control("motion").checked ? "reduced" : "full";

// Gallery behaviour: what the platform lacks, one small enhancer each, with
// no dependency. The code above runs first and provides paintIcon
// and reduced.
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  n.append(...kids);
  return n;
};
// Icons added after load get their drawing too.
new MutationObserver((records) => {
  for (const r of records) {
    for (const n of r.addedNodes) {
      if (!(n instanceof Element)) continue;
      if (n.matches("[data-cp-icon]")) paintIcon(n);
      for (const c of n.querySelectorAll("[data-cp-icon]")) paintIcon(c);
    }
  }
}).observe(document.body, { childList: true, subtree: true });

// A polite announcement that is not a toast, through announce(), so it is
// heard from inside an open modal dialog too.
const say = (text) => announce(text);

// ---------------------------------------------------------- anchors
// Each popover anchors to the button that opens it, by a name unique to the
// pair, so CSS anchor positioning places and flips it.
// A popover shared by several buttons (one menu for every row) takes the
// anchor of the one pressed; a button inside its own popover anchors nothing.
// A .cp-popover is the library's, placed by installAnchors().
$$("[popovertarget]").forEach((b, i) => {
  const pop = document.getElementById(b.getAttribute("popovertarget"));
  if (!pop || pop.contains(b) || pop.matches(".cp-popover")) return;
  const name = `--g-anchor-${i}`;
  b.style.setProperty("anchor-name", name);
  if (!pop.style.getPropertyValue("position-anchor")) pop.style.setProperty("position-anchor", name);
  b.addEventListener("click", () => pop.style.setProperty("position-anchor", name));
});

// -------------------------------------------------------------- menus
// role="menu" popovers: focus moves in on open, arrows and Home and End move
// it, a letter jumps to the next item starting with it, Enter or Space runs
// an item, and the menu closes and gives focus back. Escape and a click
// outside are the platform's.
const items = (menu) => $$("[role^='menuitem']:not([aria-disabled='true'])", menu);
function menuKeys(menu) {
  menu.addEventListener("toggle", (e) => {
    if (e.newState === "open") items(menu)[0]?.focus();
  });
  menu.addEventListener("keydown", (e) => {
    const list = items(menu);
    const at = list.indexOf(document.activeElement);
    const go = (i) => list[(i + list.length) % list.length]?.focus();
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(list.length - 1);
    else if (e.key.length === 1 && /\S/.test(e.key)) {
      const k = e.key.toLowerCase();
      const next = [...list.slice(at + 1), ...list.slice(0, at + 1)].find((n) => n.textContent.trim().toLowerCase().startsWith(k));
      next?.focus();
    } else return;
    e.preventDefault();
  });
  menu.addEventListener("click", (e) => {
    const item = e.target.closest("[role^='menuitem']");
    if (!item || item.getAttribute("aria-disabled") === "true") return;
    if (item.getAttribute("role") === "menuitemradio") {
      for (const r of $$(`[role="menuitemradio"][data-group="${item.dataset.group}"]`, menu)) r.setAttribute("aria-checked", String(r === item));
    }
    menu.hidePopover();
    if (item.dataset.say) toast({ kind: item.dataset.tone === "danger" ? "warning" : "info", title: item.dataset.say });
  });
}
$$("[role='menu'][popover]:not(.cp-menu)").forEach(menuKeys);

// ------------------------------------------------------------ dialogs
// Buttons open and close dialogs through commandfor; this fills in only for
// an engine without invoker commands.
if (!("command" in HTMLButtonElement.prototype)) {
  for (const b of $$("[commandfor]")) {
    b.addEventListener("click", () => {
      const d = document.getElementById(b.getAttribute("commandfor"));
      const c = b.getAttribute("command");
      if (c === "show-modal") d.showModal();
      else if (c === "close") d.close();
    });
  }
}
// A press outside a dialog closes it, as closedby="any" does in the engines
// that ship it (Safari does not yet). It must start and end outside, so a
// drag out of a field closes nothing.
for (const d of $$("dialog.g-dialog")) {
  const outside = (e) => {
    const r = d.getBoundingClientRect();
    return e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
  };
  let startedOutside = false;
  d.addEventListener("pointerdown", (e) => (startedOutside = outside(e)));
  d.addEventListener("click", (e) => {
    if (!startedOutside || !outside(e)) return;
    startedOutside = false;
    d.close("cancel");
  });
}

for (const d of $$("dialog.g-dialog[data-says]")) {
  d.addEventListener("close", () => d.returnValue && d.returnValue !== "cancel" && toast({ kind: d.returnValue === "delete" ? "success" : "info", title: d.dataset.says }));
}



// ---------------------------------------------------------------- theme
// The page's look follows the chosen theme, and the change reveals the new
// look in a circle growing from the control that asked for it.
const system = matchMedia("(prefers-color-scheme: dark)");
function applyTheme(choice, from) {
  const next = choice === "system" ? (system.matches ? "dark" : "light") : choice;
  const set = () => {
    root.dataset.theme = next;
    const sel = $(".controls [name='theme']");
    if (sel) sel.value = next;
  };
  if (root.dataset.theme === next) return set();
  if (!document.startViewTransition || reduced()) return set();
  const r = from?.getBoundingClientRect();
  const x = r ? r.left + r.width / 2 : innerWidth / 2;
  const y = r ? r.top + r.height / 2 : 0;
  const end = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.startViewTransition(set).ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${end}px at ${x}px ${y}px)`] },
      { duration: 480, easing: "cubic-bezier(0.2, 0, 0, 1)", pseudoElement: "::view-transition-new(root)" },
    );
  });
}
for (const r of $$("input[name='g-theme']")) {
  r.addEventListener("change", () => applyTheme(r.value, r.closest("label")));
}
for (const s of $$("input[name='g-accent']")) {
  s.addEventListener("change", () => {
    root.style.setProperty("--cp-accent-h", s.value);
    const hue = $(".controls [name='hue']");
    if (hue) hue.value = s.value;
  });
}

// ------------------------------------------------------- settings form
// A change shows the save bar with its count; Save confirms on the button,
// Discard puts every field back.
for (const form of $$("form[data-settings]")) {
  const bar = $(".cp-savebar", form);
  // The theme and accent apply at once, so they are never unsaved.
  const fields = $$("input, select, textarea", form).filter((f) => f.name && !f.name.startsWith("g-") && !f.closest(".cp-savebar"));
  const value = (f) => (f.type === "checkbox" || f.type === "radio" ? f.checked : f.value);
  let saved = new Map(fields.map((f) => [f, value(f)]));
  const count = () => fields.filter((f) => saved.get(f) !== value(f)).length;
  const update = () => {
    const n = count();
    bar.hidden = n === 0;
    $("[data-part=count]", bar).textContent = `${n} unsaved change${n === 1 ? "" : "s"}`;
  };
  form.addEventListener("input", update);
  form.addEventListener("change", update);
  $("[data-discard]", form).addEventListener("click", () => {
    for (const f of fields) {
      if (f.type === "checkbox" || f.type === "radio") f.checked = saved.get(f);
      else f.value = saved.get(f);
    }
    update();
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const btn = $("[type='submit']", form);
    btn.dataset.state = "busy";
    btn.querySelector(".cp-icon").dataset.cpIcon = "spinner-arc";
    setTimeout(() => {
      btn.dataset.state = "done";
      btn.querySelector(".cp-icon").dataset.cpIcon = "check";
      saved = new Map(fields.map((f) => [f, value(f)]));
      setTimeout(() => {
        delete btn.dataset.state;
        btn.querySelector(".cp-icon").dataset.cpIcon = "download";
        update();
      }, 1200);
    }, 700);
  });
  update();
}

// ---------------------------------------------------------- foundations
for (const host of $$("[data-ladder]")) {
  for (const fam of host.dataset.ladder.split(" ")) {
    const row = el("div", { class: "g-ladder" }, el("span", { text: fam }));
    for (let i = 1; i <= 12; i++) {
      const s = el("span", { text: String(i) });
      s.style.background = `var(--cp-${fam}-${i})`;
      s.style.color = i >= 9 ? `var(--cp-${fam}-on)` : i >= 6 ? `var(--cp-${fam}-12)` : `var(--cp-${fam}-11)`;
      row.append(s);
    }
    const on = el("span", { text: "Aa" });
    on.style.background = `var(--cp-${fam}-9)`;
    on.style.color = `var(--cp-${fam}-on)`;
    on.style.fontWeight = "600";
    row.append(on);
    host.append(row);
  }
}

// ------------------------------------------------------- settings nav
// The category in view is the current one; a press scrolls to it.
const snav = $(".cp-settings-nav");
if (snav) {
  const links = $$("a", snav);
  const mark = (id) => links.forEach((a) => (a.getAttribute("href") === `#${id}` ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  const seen = new IntersectionObserver((entries) => {
    const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (top) mark(top.target.id);
  }, { rootMargin: "-20% 0px -60% 0px" });
  for (const a of links) {
    const sec = document.getElementById(a.getAttribute("href").slice(1));
    if (sec) seen.observe(sec);
  }
}

// ===================================================== pieces for app screens

// --------------------------------------------- settings across sections
// A dot on each category with unsaved changes, in the nav and the select; a
// guard when leaving with unsaved changes; a banner when the settings
// changed elsewhere; and Save's error summary links a field in any section.
for (const form of $$("form[data-settings]")) {
  const links = $$(".cp-settings-nav a");
  const select = $(".g-cat-select select");
  const dirtySections = () => {
    const set = new Set();
    for (const f of $$("input, select, textarea", form)) {
      if (!f.name || f.name.startsWith("g-")) continue;
      // A select has no defaultValue: its saved choice is the option marked selected.
      const was = f.type === "checkbox" || f.type === "radio" ? f.defaultChecked : f.tagName === "SELECT" ? ([...f.options].find((o) => o.defaultSelected) ?? f.options[0])?.value : f.defaultValue;
      const now = f.type === "checkbox" || f.type === "radio" ? f.checked : f.value;
      if (was !== now) set.add(f.closest("section")?.id);
    }
    return set;
  };
  const mark = () => {
    const d = dirtySections();
    for (const a of links) a.toggleAttribute("data-dirty", d.has(a.getAttribute("href").slice(1)));
    if (select) for (const o of select.options) o.textContent = `${d.has(o.value) ? "• " : ""}${o.dataset.label}`;
  };
  if (select) {
    for (const o of select.options) o.dataset.label = o.textContent;
    select.addEventListener("change", () => document.getElementById(select.value).scrollIntoView({ behavior: reduced() ? "auto" : "smooth" }));
  }
  form.addEventListener("input", mark);
  form.addEventListener("change", mark);
  $("[data-discard]", form).addEventListener("click", () => setTimeout(mark));
  addEventListener("beforeunload", (e) => {
    if (dirtySections().size) e.preventDefault();
  });
  $("[data-elsewhere]")?.addEventListener("click", () => ($("#st-elsewhere").hidden = false));
  $("[data-keep-mine]")?.addEventListener("click", () => {
    $("#st-elsewhere").hidden = true;
    toast({ kind: "success", title: "Loaded the latest", body: "Your 1 unsaved change is still here." });
  });
  form.addEventListener("submit", (e) => {
    const name = $("#st-name", form);
    const summary = $("#st-summary");
    if (name.value.trim() === "") {
      e.stopImmediatePropagation();
      e.preventDefault();
      name.setAttribute("aria-invalid", "true");
      $("#st-name-error").hidden = false;
      summary.hidden = false;
      summary.focus();
    } else {
      name.removeAttribute("aria-invalid");
      $("#st-name-error").hidden = true;
      summary.hidden = true;
      for (const f of $$("input, select, textarea", form)) {
        if (f.type === "checkbox" || f.type === "radio") f.defaultChecked = f.checked;
        else if (f.tagName === "SELECT") for (const o of f.options) o.defaultSelected = o.selected;
        else f.defaultValue = f.value;
      }
      setTimeout(mark, 0);
    }
  }, { capture: true });
}

// ======================================== hero icons, layouts and the rest of the scope

// Values that come from data are set through the CSSOM, which a style-src
// without 'unsafe-inline' allows, never as a style attribute.
for (const l of $$("label[data-hue]")) l.style.setProperty("--h", l.dataset.hue);

// A current step's share of its bar, set through the CSSOM.

// A frame drawn at a phone's, a tablet's or a desktop's width, scaled to
// fit its card; its own container queries do what the window's width would.
const WIDTHS = [["Phone", 390], ["Tablet", 820], ["Desktop", 1280]];
for (const [n, host] of $$(".g-shell[data-frame-name]").entries()) {
  const view = $(".g-shell-view", host);
  const frame = $(".g-shell-page", view);
  frame.setAttribute("role", "img");
  const group = el("div", { class: "cp-segmented", role: "radiogroup", "aria-label": `${host.dataset.frameName}: width` });
  let width = innerWidth < 600 ? 390 : 1280;
  const fit = () => {
    frame.style.setProperty("--w", `${width}px`);
    view.style.setProperty("--s", String(Math.min(1, view.clientWidth / width)));
    frame.setAttribute("aria-label", `${host.dataset.frameName}, at ${width}px`);
  };
  for (const [label, w] of WIDTHS) {
    const input = el("input", { type: "radio", name: `frame-${n}`, value: String(w) });
    input.checked = w === width;
    input.addEventListener("change", () => {
      width = w;
      fit();
    });
    group.append(el("label", {}, input, `${label}, ${w}px`));
  }
  host.prepend(group);
  new ResizeObserver(fit).observe(view);
  fit();
}


// ===================================================== motion helpers
// A dialog's exit: Chromium animates it in CSS (overlay and display allow
// discrete); an engine that cannot gets the same fade in script
// before the dialog really closes.
if (!CSS.supports("overlay", "auto")) {
  for (const d of $$("dialog.g-dialog")) {
    const close = HTMLDialogElement.prototype.close;
    const leave = (value) => {
      if (!d.open || d.dataset.leaving !== undefined) return;
      if (reduced()) return close.call(d, value);
      d.dataset.leaving = "";
      const frames = [{ opacity: 1, scale: 1 }, { opacity: 0, scale: 0.96 }];
      d.animate(frames, { duration: 160, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" }).onfinish = (e) => {
        delete d.dataset.leaving;
        close.call(d, value);
        e.target.cancel();
      };
    };
    d.close = leave;
    d.addEventListener("cancel", (e) => {
      e.preventDefault();
      leave("cancel");
    });
    d.addEventListener("submit", (e) => {
      if (e.target.method !== "dialog") return;
      e.preventDefault();
      leave(e.submitter?.value ?? "");
    });
    d.addEventListener("command", (e) => {
      if (e.command !== "close") return;
      e.preventDefault();
      leave("");
    });
  }
}

// A word that changes, Grab to Grabbed: the label's box glides to the new
// word's width, so the button never sits wider than what it says.
for (const roll of $$(".roll")) {
  const btn = roll.closest("button");
  const [rest, done] = $$(":scope > span", roll);
  const idle = rest.textContent;
  // A row action keeps one footprint across all its words (idle, busy, done):
  // an end margin takes up what the current word leaves and glides with it,
  // so its start edge, its icon and the buttons beside it never move.
  const hold = btn.closest('[data-col="actions"]');
  const measure = (text) => {
    const keep = rest.textContent;
    rest.textContent = text;
    const w = rest.scrollWidth;
    rest.textContent = keep;
    return w;
  };
  const fit = () => {
    const now = btn.classList.contains("grabbed") || btn.dataset.state === "done" ? done : rest;
    const widest = () => Math.max(measure(idle), done.scrollWidth, measure(btn.dataset.busyWords ?? idle));
    const w = now.scrollWidth;
    roll.style.inlineSize = `${w}px`;
    if (hold) btn.style.marginInlineEnd = `${widest() - w}px`;
  };
  new MutationObserver(fit).observe(btn, { attributes: true, attributeFilter: ["class", "data-state"] });
  new ResizeObserver(fit).observe(rest);
  fit();
}

// A number that changes in a field or a button rolls to the new value, up
// when it grows, down when it shrinks, in whole pixels.
function rollTo(host, text, up) {
  // Track the committed value, not host.textContent: mid-roll the host holds a
  // .g-roll whose textContent is both numbers joined ("100110"), which a fast
  // second click would read as the old value and show two numbers at once.
  const prev = host.__rollVal ?? host.textContent;
  if (prev === text) return;
  host.__rollVal = text;
  if (reduced() || !host.isConnected) {
    host.replaceChildren(text);
    return;
  }
  const h = host.getBoundingClientRect().height || 18;
  const win = el("span", { class: "g-roll" }, el("span", { text: prev }), el("span", { text }));
  host.replaceChildren(win);
  const [a, b] = win.children;
  const d = Math.round(h);
  const ease = "cubic-bezier(0.2, 0, 0, 1)";
  a.animate([{ translate: "0 0" }, { translate: `0 ${up ? -d : d}px` }], { duration: 260, easing: ease, fill: "forwards" });
  b.animate([{ translate: `0 ${up ? d : -d}px` }, { translate: "0 0" }], { duration: 260, easing: ease }).onfinish = () => {
    if (host.__rollVal === text) host.replaceChildren(text);
  };
}
for (const g of $$("[role='group'][aria-label='Zoom']")) {
  const [out, label, inn] = $$("button", g);
  let z = 100;
  const step = (d) => {
    const next = Math.min(200, Math.max(50, z + d));
    if (next === z) return;
    rollTo(label, `${next}%`, next > z);
    z = next;
    say(`Zoom ${next}%`);
  };
  out.addEventListener("click", () => step(-10));
  inn.addEventListener("click", () => step(10));
  label.addEventListener("click", () => step(100 - z));
}
