import { toast } from "@cplieger/ui/toast";

// The gallery's own behaviour for the cards that do not run on src/ yet, in plain DOM.
const root = document.documentElement;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
// The tier @cplieger/ui/pointer writes on the root.
const coarse = () => root.dataset.pointer === "coarse";

// Sparkles: a few stars leave the element's centre, spin and fade.
function sparkle(el, count = 8, opts = {}) {
  if (reduced()) return;
  const r = el.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const pops = ["--pop-1", "--pop-2", "--pop-3", "--pop-4"];
  // A fingertip covers about 1cm around the touch point and the hand sits
  // below it, so on touch the stars start past the finger and fly up and to
  // the sides, over 240 degrees from 150 (lower left) round to 30 (lower right).
  const touch = coarse();
  const from = touch ? (5 * Math.PI) / 6 : 0;
  const arc = touch ? (4 * Math.PI) / 3 : 2 * Math.PI;
  const reach = opts.reach ?? (touch ? 44 : 22);
  const scale = opts.scale ?? 1;
  for (let i = 0; i < count; i++) {
    const s = document.createElement("span");
    s.className = "sparkle";
    s.style.left = `${cx}px`;
    s.style.top = `${cy}px`;
    s.style.setProperty("--sparkle", `var(${pops[i % pops.length]})`);
    document.body.append(s);
    const angle = from + ((i + 0.5 + (Math.random() - 0.5) * 0.6) / count) * arc;
    const dist = reach + Math.random() * reach;
    const size = ((touch ? 0.9 : 0.6) + Math.random() * 0.7) * scale;
    s.animate(
      [
        { transform: "translate(0, 0) scale(0) rotate(0deg)", opacity: 1 },
        {
          transform: `translate(${Math.cos(angle) * dist}px, ${Math.sin(angle) * dist}px) scale(${size}) rotate(180deg)`,
          opacity: 1,
          offset: 0.6,
        },
        {
          transform: `translate(${Math.cos(angle) * dist * 1.2}px, ${Math.sin(angle) * dist * 1.2 + 6}px) scale(0) rotate(260deg)`,
          opacity: 0,
        },
      ],
      { duration: (opts.duration ?? 700) + Math.random() * 200, easing: "cubic-bezier(0.2, 0, 0, 1)" },
    ).finished.then(() => s.remove());
  }
}

// The settings cog has six teeth, so a 60 degree notch lands it looking as
// it started.
for (const b of document.querySelectorAll(".cog-turn")) {
  b.addEventListener("click", () => {
    b.classList.remove("turning");
    void b.offsetWidth;
    b.classList.add("turning");
  });
  b.addEventListener("animationend", () => b.classList.remove("turning"));
}

// Five quick presses on a wordmark flip its mark: a rare surprise.
for (const w of document.querySelectorAll("[data-five-press]")) {
  const mark = w.querySelector(".cp-mark");
  let clicks = [];
  w.addEventListener("click", () => {
    const now = performance.now();
    clicks = clicks.filter((t) => now - t < 1500).concat(now);
    if (clicks.length >= 5) {
      clicks = [];
      mark.classList.remove("flip");
      void mark.offsetWidth;
      mark.classList.add("flip");
      sparkle(mark, 14);
    }
  });
  mark.addEventListener("animationend", () => mark.classList.remove("flip"));
}

// Random loading: each shape picks its next move, sometimes a new colour,
// plays it, rests a random beat and picks again. Every move keeps the twirl's
// square-to-circle turn. The square looks the same at every quarter turn, so
// each move ends at 0deg and starts where its turn requires, and a squash on
// landing always squashes downward. A new colour passes through the hue
// halfway between, round the wheel, so it never greys out on the way.
// The surprise colours as [lightness %, chroma, hue] numbers, read from the
// stylesheet's --pop-1 to --pop-4 at each move, so a change of scheme or of
// the accent's hue reaches the next move. A probe resolves each to oklch.
const probe = document.createElement("span");
probe.hidden = true;
document.body.append(probe);
const palette = () =>
  [1, 2, 3, 4].map((n) => {
    probe.style.color = `var(--pop-${n})`;
    const m = /oklch\(([\d.]+)%? ([\d.]+) ([\d.]+)/.exec(getComputedStyle(probe).color);
    if (!m) return [70, 0.15, 0];
    const l = Number(m[1]);
    return [l <= 1 ? l * 100 : l, Number(m[2]), Number(m[3])];
  });
const colourOf = ([l, c, h]) => `oklch(${l}% ${c} ${((h % 360) + 360) % 360})`;
const same = (x, y) => x.every((v, i) => Math.abs(v - y[i]) < 0.01);
const midway = (x, y) => {
  const d = ((((y[2] - x[2]) % 360) + 540) % 360) - 180;
  return [(x[0] + y[0]) / 2, (x[1] + y[1]) / 2, x[2] + d / 2];
};
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const between = (lo, hi) => lo + Math.random() * (hi - lo);
const SPRING = "cubic-bezier(0.6, 0, 0.3, 1.2)";
const turn = (from) => ({
  frames: [{ rotate: `${from}deg`, borderRadius: "30%" }, { borderRadius: "50%", offset: 0.5 }, { rotate: "0deg", borderRadius: "30%" }],
  ms: Math.abs(from) >= 180 ? 760 : 540,
  easing: SPRING,
});
// A hop rises `share` of the shape's size; a squash to 80% height lifts the base by a tenth of
// the shape, so the squash frame moves it down as much to keep it grounded.
const hop = (from, share, size) => ({
  frames: [
    { rotate: `${from}deg`, translate: "0 0", scale: "1", borderRadius: "30%", easing: "cubic-bezier(0.2, 0.6, 0.4, 1)" },
    { rotate: `${from / 2}deg`, translate: `0 -${share * size}px`, scale: "0.94 1.06", borderRadius: "50%", offset: 0.42, easing: "cubic-bezier(0.6, 0, 0.8, 0.4)" },
    { rotate: "0deg", translate: `0 ${size / 10}px`, scale: "1.2 0.8", borderRadius: "30%", offset: 0.74, easing: "cubic-bezier(0.3, 0, 0.3, 1.4)" },
    { rotate: "0deg", translate: "0 0", scale: "1", borderRadius: "30%" },
  ],
  ms: 640 + share * 300,
  // each segment above carries its own curve: up slowing, down speeding, and
  // a spring out of the squash
  easing: "linear",
});
// hop: the range of a hop's height as a share of the shape's size
const movesFor = (size, [lo, hi]) => [
  () => turn(-90),
  () => turn(90),
  () => turn(-180),
  () => ({
    frames: [{ rotate: "-360deg", borderRadius: "30%" }, { borderRadius: "50%", offset: 0.2 }, { borderRadius: "50%", offset: 0.8 }, { rotate: "0deg", borderRadius: "30%" }],
    ms: 1000,
    easing: "cubic-bezier(0.55, 0, 0.3, 1.1)",
  }),
  () => hop(0, between(lo, hi), size),
  () => hop(0, between(lo, hi), size),
  () => hop(-90, between(lo + 0.1, hi + 0.1), size),
  () => ({
    frames: [{ scale: "1", borderRadius: "30%" }, { scale: "1.28", borderRadius: "50%", offset: 0.4 }, { scale: "0.94", borderRadius: "36%", offset: 0.75 }, { scale: "1", borderRadius: "30%" }],
    ms: 620,
    easing: "ease-in-out",
  }),
];
// Every move plays at 1.15 times its listed length, and a shape rests 0.22
// to 1s between moves.
const PACE = 1.15;
// Bumped when the surprise colours change, so each loader takes its own
// colour from the new set at its next move.
let paletteVersion = 0;
function twirlAtRandom(shape, slot, hopRange, rest = [220, 1000]) {
  let colour = palette()[slot];
  let seen = paletteVersion;
  shape.style.backgroundColor = colourOf(colour);
  const step = () => {
    // a hidden loader has no size to hop by and nobody watching it
    const size = shape.offsetHeight;
    if (reduced() || size === 0) {
      setTimeout(step, 600);
      return;
    }
    const move = pick(movesFor(size, hopRange))();
    const set = palette();
    const others = set.filter((h) => !same(h, colour));
    let next = Math.random() < 0.4 && others.length > 0 ? pick(others) : colour;
    if (seen !== paletteVersion) {
      seen = paletteVersion;
      next = set[slot];
    }
    const frames = move.frames.map((f) => ({ ...f }));
    frames[0].backgroundColor = colourOf(colour);
    frames.at(-1).backgroundColor = colourOf(next);
    // Every move has a middle frame with an offset; the midway colour sits
    // just before it at the same offset, which keeps the offsets in order.
    if (!same(next, colour)) frames.splice(1, 0, { backgroundColor: colourOf(midway(colour, next)), offset: frames[1].offset });
    shape.animate(frames, { duration: move.ms * PACE * between(0.9, 1.15), easing: move.easing }).finished.then(() => {
      colour = next;
      shape.style.backgroundColor = colourOf(colour);
      setTimeout(step, between(...rest));
    });
  };
  setTimeout(step, between(0, 700));
}
// The trio hops up to about three quarters of its size; the single loader,
// which sits beside words, hops lower.
for (const trio of document.querySelectorAll(".boot-random")) {
  trio.classList.add("is-random");
  [...trio.children].forEach((shape, n) => twirlAtRandom(shape, n, [0.45, 0.72]));
}
for (const one of document.querySelectorAll(".load-twirl")) {
  one.classList.add("is-random");
  // Alone, it rests a third as long, so it moves as often as the trio does.
  twirlAtRandom(one.firstElementChild, Math.floor(Math.random() * 4), [0.3, 0.5], [70, 330]);
}

// A new theme or hue, from the controls, the header or the settings page,
// changes the surprise colours.
new MutationObserver(() => paletteVersion++).observe(root, { attributes: true, attributeFilter: ["data-theme", "style"] });

// Gallery behaviour: what the platform lacks, one small enhancer each, with
// no dependency.
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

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

// ===================================================== the word glide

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
