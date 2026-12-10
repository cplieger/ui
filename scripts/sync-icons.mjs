// Writes icons/svg/ and icons/LICENSE-lucide from the lucide-static release
// package-lock.json pins, fetched from the registry: it runs with no node_modules.
import { resolve } from "node:path";

import { iconNames, ownIconNames } from "../src/foundations/icons/icons.ts";
import { syncIcons } from "../src/foundations/icons/test-helpers/lucide.ts";

// A refusal rejects, which ends the script with exit code 1.
await syncIcons(
  resolve(import.meta.dirname, ".."),
  { lucide: iconNames, own: ownIconNames },
  fetch,
);
