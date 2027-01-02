#!/usr/bin/env node

// src/foundations/colour/cp-shell-colours.ts
import process from "node:process";

// src/foundations/colour/shell-colours.cli.ts
import { open, readFile, rename, rm, writeFile } from "node:fs/promises";

// src/foundations/colour/contrast.ts
var LADDER = {
  neutral: {
    normal: {
      light: [1, 0.975, 0.968, 0.945, 0.915, 0.88, 0.82, 0.62, 0.548, 0.515, 0.47, 0.24],
      dark: [0.165, 0.2, 0.225, 0.27, 0.3, 0.35, 0.42, 0.58, 0.64, 0.69, 0.78, 0.96]
    },
    more: {
      light: [1, 0.975, 0.968, 0.945, 0.915, 0.86, 0.7, 0.24, 0.43, 0.39, 0.24, 0.16],
      dark: [0.165, 0.2, 0.225, 0.27, 0.3, 0.42, 0.56, 0.9, 0.72, 0.76, 0.94, 0.985]
    }
  },
  accent: {
    normal: {
      light: [0.993, 0.975, 0.94, 0.89, 0.87, 0.84, 0.78, 0.61, 0.548, 0.515, 0.465, 0.25],
      dark: [0.185, 0.215, 0.26, 0.34, 0.37, 0.4, 0.46, 0.56, 0.64, 0.69, 0.79, 0.945]
    },
    more: {
      light: [0.993, 0.975, 0.94, 0.89, 0.87, 0.82, 0.68, 0.5, 0.43, 0.39, 0.36, 0.18],
      dark: [0.185, 0.215, 0.26, 0.34, 0.37, 0.43, 0.58, 0.7, 0.72, 0.76, 0.88, 0.965]
    }
  }
};
var CHROMA = {
  neutral: {
    light: [0, 0.33, 0.42, 0.5, 0.6, 0.7, 0.8, 1, 1, 1, 1.17, 1.25],
    dark: [0.67, 0.75, 0.83, 0.92, 1, 1, 1, 1, 1, 1, 1, 0.5]
  },
  accent: {
    light: [0.04, 0.08, 0.2, 0.35, 0.38, 0.42, 0.5, 0.7, 1, 1, 0.85, 0.35],
    dark: [0.1, 0.13, 0.3, 0.48, 0.48, 0.48, 0.5, 0.65, 0.9, 0.9, 0.55, 0.18]
  }
};
var PALE_CHROMA = 0.145;
var isPale = (theme, i) => i < 7 || theme === "dark" && i === 11;
var MORE_TEXT_CHROMA = 0.4;
var MORE_SOLID_CHROMA = 0.8;
var SOLID_DIP = 0.024;
var SOLID_DIP_HUE = 189;
var SOLID_DIP_POWER = 4;
function lightSolidL(hue) {
  const w = Math.max(0, Math.cos((hue - SOLID_DIP_HUE) * Math.PI / 180)) ** SOLID_DIP_POWER;
  return (LADDER.accent.normal.light[8] ?? 0) - SOLID_DIP * w;
}
var SOLID_HOVER_MIX = 0.12;
function factor(shape, theme, mode, i) {
  const k = CHROMA[shape][theme][i] ?? 0;
  const more = i >= 10 ? MORE_TEXT_CHROMA : i >= 8 ? MORE_SOLID_CHROMA : 1;
  return Number((mode === "more" ? k * more : k).toFixed(4));
}
var factors = /* @__PURE__ */ new Map();
function factorsOf(shape, theme, mode) {
  const key = `${shape} ${theme} ${mode}`;
  let f = factors.get(key);
  if (f === void 0) {
    f = Array.from({ length: 12 }, (_, i) => factor(shape, theme, mode, i));
    factors.set(key, f);
  }
  return f;
}
function linearSrgb(l, c, hDeg) {
  const h = hDeg * Math.PI / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_
  ];
}
var inGamut = (rgb) => rgb.every((v) => v >= -0.02 && v <= 1.02);
var clamp = (v) => Math.min(Math.max(v, 0), 1);
var luminance = ([r, g, b]) => 0.2126 * clamp(r ?? 0) + 0.7152 * clamp(g ?? 0) + 0.0722 * clamp(b ?? 0);
var ratio = (y1, y2) => (Math.max(y1, y2) + 0.05) / (Math.min(y1, y2) + 0.05);
function steps(shape, theme, mode, hue, chroma, lad) {
  const out = [];
  const k = factorsOf(shape, theme, mode);
  for (let i = 0; i < 12; i++) {
    const l2 = i === 8 && shape === "accent" && theme === "light" && mode === "normal" && lad === LADDER ? lightSolidL(hue) : lad[shape][mode][theme][i] ?? 0;
    out.push([l2, (isPale(theme, i) ? Math.min(chroma, PALE_CHROMA) : chroma) * (k[i] ?? 0), hue]);
  }
  const solid = fillOf(shape, theme, mode, out, hue, chroma);
  const [l, c, h] = solid;
  const target = inkIsWhite(solid) ? 0 : 1;
  out[9] = [l * (1 - SOLID_HOVER_MIX) + target * SOLID_HOVER_MIX, c * (1 - SOLID_HOVER_MIX), h];
  return out;
}
function fillOf(shape, theme, mode, st, hue, chroma) {
  return mode === "more" || theme === "light" || shape === "neutral" ? st[8] ?? [0, 0, 0] : [lightSolidL(hue), chroma, hue];
}
function inkIsWhite(solid) {
  const y = luminance(linearSrgb(...solid));
  return ratio(1, y) >= ratio(0, y);
}
var PAIRS = [
  [12, 1, 7],
  [12, 2, 7],
  [12, 3, 7],
  [12, 4, 4.5],
  [12, 5, 4.5],
  // a control's label on its pressed wash, which lands about on this step
  [12, 6, 4.5],
  ...[1, 2, 3, 4, 5].map((b) => [11, b, 4.5]),
  ...[1, 2, 3].map((b) => [8, b, 3]),
  ["on", "fill", 4.5],
  ["on", 10, 4.5],
  [9, 1, 3]
];
var ON_GREY = [
  [9, 3],
  [11, 4.5]
];
var DEFAULT_NEUTRAL = { hue: 45, chroma: 0.012 };
function brandFailures(hue, chroma) {
  const out = [];
  for (const mode of ["normal", "more"]) {
    const ground = linearSrgb(LADDER.accent[mode].light[8] ?? 0, chroma, hue);
    const y = luminance(ground);
    const r = Math.max(ratio(1, y), ratio(0, y));
    const need = mode === "normal" ? 4.5 : 7;
    if (!inGamut(ground)) {
      out.push(`${mode} mark is outside sRGB`);
    }
    if (r < need) {
      out.push(`${mode} mark's ink is ${r.toFixed(2)}:1, needs ${String(need)}:1`);
    }
  }
  return out;
}
function ladderFailures(shape, hue, chroma, lad = LADDER) {
  const out = [];
  for (const theme of ["light", "dark"]) {
    for (const mode of ["normal", "more"]) {
      const st = steps(shape, theme, mode, hue, chroma, lad);
      const rgb = st.map((s) => linearSrgb(...s));
      const solid = fillOf(shape, theme, mode, st, hue, chroma);
      [...rgb, linearSrgb(...solid)].forEach((v, i) => {
        if (!inGamut(v)) {
          out.push(`${theme} ${mode} step ${String(i + 1)} is outside sRGB`);
        }
      });
      for (const [fg, bg, floor] of PAIRS) {
        const need = mode === "more" ? floor >= 4.5 ? 7 : 4.5 : floor;
        const fy = fg === "on" ? inkIsWhite(solid) ? 1 : 0 : luminance(rgb[fg - 1] ?? []);
        const r = ratio(
          fy,
          bg === "fill" ? luminance(linearSrgb(...solid)) : luminance(rgb[bg - 1] ?? [])
        );
        if (r + 1e-9 < need) {
          out.push(
            `${theme} ${mode} ${String(fg)} on ${String(bg)} is ${r.toFixed(2)}:1, needs ${String(need)}:1`
          );
        }
      }
      if (shape === "accent") {
        const { hue: h, chroma: c } = DEFAULT_NEUTRAL;
        const greys = steps("neutral", theme, mode, h, c, LADDER).slice(
          0,
          theme === "dark" ? 5 : 4
        );
        for (const [fg, floor] of ON_GREY) {
          const need = mode === "more" ? floor >= 4.5 ? 7 : 4.5 : floor;
          const r = Math.min(
            ...greys.map((g) => ratio(luminance(rgb[fg - 1] ?? []), luminance(linearSrgb(...g))))
          );
          if (r + 1e-9 < need) {
            out.push(
              `${theme} ${mode} ${String(fg)} on a grey is ${r.toFixed(2)}:1, needs ${String(need)}:1`
            );
          }
        }
      }
    }
  }
  return out;
}

// src/foundations/colour/shell-colours.ts
var SeedError = class extends Error {
  name = "SeedError";
  constructor(file, line, why) {
    super(`${file}:${String(line)}: ${why}`);
  }
};
var ACCENT_H = 255;
var ACCENT_C = 0.17;
var DEFAULT_SEEDS = {
  brandH: ACCENT_H,
  brandC: ACCENT_C,
  neutralH: DEFAULT_NEUTRAL.hue,
  neutralC: DEFAULT_NEUTRAL.chroma
};
var SEEDS = [
  "--cp-brand-h",
  "--cp-brand-c",
  "--cp-accent-h",
  "--cp-accent-c",
  "--cp-neutral-h",
  "--cp-neutral-c"
];
var isSeed = (name) => SEEDS.includes(name);
var NUMBER = /^-?\d+(\.\d+)?$/;
function parseSeeds(css, file) {
  const fail = (line2, why) => {
    throw new SeedError(file, line2, why);
  };
  const found = /* @__PURE__ */ new Map();
  const blocks = [];
  const declaration = (text2, line2) => {
    const colon = text2.indexOf(":");
    const name = (colon === -1 ? text2 : text2.slice(0, colon)).trim();
    if (!isSeed(name)) {
      return;
    }
    const where = blocks.map((b) => b.prelude);
    if (where.length === 0) {
      fail(line2, `${text2} is outside any rule`);
    }
    if (where.length !== 1 || where[0] !== ":root") {
      fail(
        line2,
        `${text2} is under ${where.join(" > ")}; a seed counts only in a top-level :root rule`
      );
    }
    const value = colon === -1 ? "" : text2.slice(colon + 1).trim();
    const ref = name === "--cp-brand-h" ? "var(--cp-accent-h)" : name === "--cp-brand-c" ? "var(--cp-accent-c)" : null;
    if (!NUMBER.test(value) && value !== ref) {
      fail(line2, `${name}: ${value} is not a plain number${ref === null ? "" : ` or ${ref}`}`);
    }
    if (name.endsWith("-c") && value.startsWith("-")) {
      fail(line2, `${name}: ${value} is negative; a chroma is at least 0`);
    }
    const first = found.get(name);
    if (first !== void 0) {
      fail(line2, `${name} is declared again; line ${String(first.line)} declares it first`);
    }
    found.set(name, { value, line: line2 });
  };
  let text = "";
  let start = 0;
  let line = 1;
  let parens = 0;
  const flush = () => {
    if (start !== 0) {
      declaration(text.trim(), start);
    }
    text = "";
    start = 0;
  };
  for (let i = 0; i < css.length; i++) {
    const ch = css.charAt(i);
    if (ch === "/" && css.charAt(i + 1) === "*") {
      const end = css.indexOf("*/", i + 2);
      const stop = end === -1 ? css.length : end + 2;
      line += newlines(css.slice(i, stop));
      i = stop - 1;
      text += " ";
      continue;
    }
    if (start === 0 && ch.trim() !== "") {
      start = line;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < css.length && css.charAt(j) !== ch && css.charAt(j) !== "\n") {
        j += css.charAt(j) === "\\" ? 2 : 1;
      }
      const quoted = css.slice(i, Math.min(j + 1, css.length));
      line += newlines(quoted);
      text += quoted;
      i = j;
      continue;
    }
    if (ch === "(") {
      parens++;
    } else if (ch === ")" && parens > 0) {
      parens--;
    } else if (parens === 0 && ch === "{") {
      blocks.push({ prelude: text.trim().replace(/\s+/g, " "), line: start === 0 ? line : start });
      text = "";
      start = 0;
      continue;
    } else if (parens === 0 && ch === "}") {
      flush();
      if (blocks.pop() === void 0) {
        fail(line, "a } closes no block");
      }
      continue;
    } else if (parens === 0 && ch === ";") {
      flush();
      continue;
    }
    if (ch === "\n") {
      line++;
    }
    text += ch;
  }
  flush();
  const open2 = blocks.at(-1);
  if (open2 !== void 0) {
    fail(open2.line, `${open2.prelude} { is unclosed`);
  }
  const number = (name, fallback) => {
    const f = found.get(name);
    return f === void 0 || !NUMBER.test(f.value) ? fallback : Number(f.value);
  };
  const accentH = number("--cp-accent-h", ACCENT_H);
  const accentC = number("--cp-accent-c", ACCENT_C);
  return {
    brandH: number("--cp-brand-h", accentH),
    brandC: number("--cp-brand-c", accentC),
    neutralH: number("--cp-neutral-h", DEFAULT_SEEDS.neutralH),
    neutralC: number("--cp-neutral-c", DEFAULT_SEEDS.neutralC)
  };
}
function newlines(s) {
  return s.split("\n").length - 1;
}
function envelopeFailures(seeds) {
  return [
    ...brandFailures(seeds.brandH, seeds.brandC).map((f) => `brand ${f}`),
    ...ladderFailures("neutral", seeds.neutralH, seeds.neutralC).map((f) => `neutral ${f}`)
  ];
}
function shellColours(seeds) {
  const { neutralH, neutralC } = seeds;
  const grey = (theme, step) => hex(steps("neutral", theme, "normal", neutralH, neutralC, LADDER)[step - 1] ?? [0, 0, 0]);
  return {
    light: { shell: grey("light", 2), page: grey("light", 4) },
    dark: { shell: grey("dark", 2), page: grey("dark", 1) }
  };
}
function hex([l, c, h]) {
  const channels = linearSrgb(l, c, h).map((v) => {
    const encoded = v <= 31308e-7 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
    return Math.round(clamp(encoded) * 255).toString(16).padStart(2, "0");
  });
  return `#${channels.join("")}`;
}

// src/foundations/colour/shell-colours.cli.ts
var USAGE = "usage: cp-shell-colours [--check] <seeds.css> <out.json>";
var LIMIT = 1024 * 1024;
var Refusal = class extends Error {
};
async function main(argv, io) {
  const check = argv[0] === "--check";
  const files = check ? argv.slice(1) : argv;
  const [seeds, out] = files;
  if (files.length !== 2 || seeds === void 0 || out === void 0 || files.some(isOption)) {
    io.stderr.write(`${USAGE}
`);
    return 2;
  }
  try {
    const text = render(await colours(seeds));
    if (!check) {
      await replace(out, text);
      return 0;
    }
    if (await current(out) === text) {
      return 0;
    }
    io.stderr.write(`${out} is stale: run npm run system:sync
`);
    return 1;
  } catch (e) {
    if (e instanceof Refusal || e instanceof SeedError) {
      io.stderr.write(`${e.message}
`);
      return 2;
    }
    throw e;
  }
}
function isOption(arg) {
  return arg.startsWith("-");
}
async function colours(file) {
  const seeds = parseSeeds(await read(file), file);
  const failures = envelopeFailures(seeds);
  if (failures.length > 0) {
    throw new Refusal(
      `${file}: the seeds draw colours outside ui's envelope:
${failures.map((f) => `  ${f}`).join("\n")}`
    );
  }
  return shellColours(seeds);
}
async function read(file) {
  try {
    const handle = await open(file);
    try {
      if ((await handle.stat()).size > LIMIT) {
        throw new Refusal(`${file} is over 1 MiB`);
      }
      return await handle.readFile("utf8");
    } finally {
      await handle.close();
    }
  } catch (e) {
    throw e instanceof Refusal ? e : new Refusal(`cannot read ${file}: ${reason(e)}`);
  }
}
async function current(file) {
  try {
    return await readFile(file, "utf8");
  } catch (e) {
    if (code(e) === "ENOENT") {
      return null;
    }
    throw new Refusal(`cannot read ${file}: ${reason(e)}`);
  }
}
async function replace(file, text) {
  const temp = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    await writeFile(temp, text, { flag: "wx" });
    await rename(temp, file);
  } catch (e) {
    await rm(temp, { force: true });
    throw new Refusal(`cannot write ${file}: ${reason(e)}`);
  }
}
function render(c) {
  const theme = (t) => `{ "shell": ${JSON.stringify(t.shell)}, "page": ${JSON.stringify(t.page)} }`;
  return `{
  "light": ${theme(c.light)},
  "dark": ${theme(c.dark)}
}
`;
}
function code(e) {
  return typeof e === "object" && e !== null && "code" in e ? e.code : void 0;
}
function reason(e) {
  return e instanceof Error ? e.message : String(e);
}

// src/foundations/colour/cp-shell-colours.ts
process.exitCode = await main(process.argv.slice(2), process);
