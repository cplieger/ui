/**
 * brand.ts — how a browser and a phone show the app outside of its pages: the
 * colours of their bars, its icons, and the manifest it is installed by.
 * @module
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, resolve } from "node:path";

import { normalizePath } from "vite";

import type { AppFile, Places } from "./app.ts";
import { coloursOf, type Colours } from "./colours.ts";
import { hashed, type Made } from "./made.ts";

export interface Brand {
  readonly colours: Colours;
  /** The attributes of each `<link>` in the head. */
  readonly links: readonly Readonly<Record<string, string>>[];
  readonly files: readonly (Made & { readonly from: string })[];
}

interface Icon {
  readonly src: string;
  readonly sizes: string;
  readonly type: string;
  readonly purpose?: string;
}

/** The icons a phone or a tab takes, by the name each has in `web/icons/`. */
const ICONS = [
  "any-32",
  "any-180",
  "any-192",
  "any-512",
  "maskable-192",
  "maskable-512",
  "monochrome-192",
  "monochrome-512",
] as const;
/** The two that stand in the head and not in the manifest. */
const TAB = "any-32";
const TOUCH = "any-180";

/** An install dialog cuts a longer one. */
const NAME_MAX = 45;

/** Reads what `file` names in the web folder. Throws where it is missing or is
 *  not what it says. */
export async function brandOf(
  file: AppFile,
  { root, web }: Places,
  note: (line: string) => void,
): Promise<{ readonly brand: Brand; readonly seeds?: string }> {
  const own = (key: "logo" | "colours"): string | undefined => {
    const name = file[key];
    const path = name === undefined ? undefined : normalizePath(resolve(web, name));
    if (path?.startsWith(`${web}/`) === false) {
      throw new Error(`app.json /${key}: ${name ?? ""} is outside of the web folder`);
    }
    return path;
  };
  const seeds = own("colours");
  const colours = await coloursOf(seeds, root);
  const mark = own("logo");
  const logo = mark === undefined ? undefined : logoOf(mark);
  const icons = iconsIn(`${web}/icons`);
  if (logo === undefined && icons.size === 0) {
    note("app.json /logo: (note) there is none, so a tab and a phone show no icon");
  }
  const manifest = manifestOf(file.name, colours, logo, icons);
  const files = [...(logo ? [logo] : []), ...icons.values()];
  const href = (made: Made): string => `/${made.path}`;
  const [tab, touch] = [icons.get(TAB), icons.get(TOUCH)];
  return {
    ...(seeds !== undefined && { seeds }),
    brand: {
      colours,
      files: [...files, { ...manifest, from: `${web}/app.json` }],
      links: [
        ...(logo ? [{ rel: "icon", href: href(logo), type: "image/svg+xml" }] : []),
        ...(tab ? [{ rel: "icon", href: href(tab), sizes: "32x32", type: "image/png" }] : []),
        ...(touch ? [{ rel: "apple-touch-icon", href: href(touch), sizes: "180x180" }] : []),
        { rel: "manifest", href: href(manifest) },
      ],
    },
  };
}

type File = Brand["files"][number];

function logoOf(from: string): File {
  const body = existsSync(from) ? readFileSync(from) : undefined;
  if (extname(from) !== ".svg" || body?.includes("<svg") !== true) {
    throw new Error(`app.json /logo: ${from} is no SVG file`);
  }
  return { ...hashed("logo", ".svg", body), from };
}

function iconsIn(folder: string): ReadonlyMap<string, File> {
  const names = existsSync(folder) ? readdirSync(folder) : [];
  const known: readonly string[] = ICONS.map((name) => `${name}.png`);
  const other = names.find((name) => name.endsWith(".png") && !known.includes(name));
  if (other !== undefined) {
    throw new Error(`icons/${other}: is none of ${known.join(", ")}`);
  }
  return new Map(
    ICONS.filter((name) => names.includes(`${name}.png`)).map((name) => {
      const from = `${folder}/${name}.png`;
      const body = readFileSync(from);
      const side = Number(name.split("-")[1]);
      if (!isSquare(body, side)) {
        throw new Error(`icons/${name}.png: is no PNG of ${String(side)} by ${String(side)}`);
      }
      return [name, { ...hashed(`icon-${name}`, ".png", body), from }];
    }),
  );
}

/** Reads the sides out of a PNG's first chunk
 *  (https://www.w3.org/TR/png-3/#11IHDR). */
const isSquare = (png: Buffer, side: number): boolean =>
  png.length > 24 &&
  png.toString("latin1", 1, 4) === "PNG" &&
  png.readUInt32BE(16) === side &&
  png.readUInt32BE(20) === side;

function manifestOf(
  name: string,
  { light, dark }: Colours,
  logo: File | undefined,
  icons: ReadonlyMap<string, File>,
): Made {
  const length = Array.from(name).length;
  if (length === 0 || length > NAME_MAX || name.trim() !== name || /\p{Cc}/u.test(name)) {
    throw new Error(
      `app.json /name: has 1 to ${String(NAME_MAX)} characters, with no space at its ends`,
    );
  }
  const drawn = [...icons].flatMap(([icon, { path }]): readonly Icon[] => {
    const [purpose = "", side = ""] = icon.split("-");
    return icon === TAB || icon === TOUCH
      ? []
      : [
          {
            src: `/${path}`,
            sizes: `${side}x${side}`,
            type: "image/png",
            ...(purpose !== "any" && { purpose }),
          },
        ];
  });
  const vector: readonly Icon[] =
    drawn.length > 0 || logo === undefined
      ? []
      : [{ src: `/${logo.path}`, sizes: "any", type: "image/svg+xml" }];
  const manifest = {
    id: "/",
    name,
    start_url: "/",
    scope: "/",
    display: "standalone",
    launch_handler: { client_mode: "focus-existing" },
    theme_color: light.shell,
    background_color: light.page,
    color_scheme_dark: { theme_color: dark.shell, background_color: dark.page },
    icons: [...drawn, ...vector],
  };
  return hashed("manifest", ".webmanifest", `${JSON.stringify(manifest, null, 2)}\n`);
}
