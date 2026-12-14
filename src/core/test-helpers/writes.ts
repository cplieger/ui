const WATCHED = [
  "tabindex",
  "role",
  "hidden",
  "inert",
  "aria-activedescendant",
  "aria-busy",
  "aria-checked",
  "aria-controls",
  "aria-current",
  "aria-describedby",
  "aria-disabled",
  "aria-expanded",
  "aria-haspopup",
  "aria-hidden",
  "aria-invalid",
  "aria-label",
  "aria-labelledby",
  "aria-live",
  "aria-pressed",
  "aria-roledescription",
  "aria-selected",
  "aria-sort",
  "aria-valuetext",
];

interface Write {
  readonly text: string;
  readonly same: boolean;
}

async function watched(root: Node, run: () => unknown): Promise<Write[]> {
  const records: MutationRecord[] = [];
  const watch = new MutationObserver((taken) => records.push(...taken));
  watch.observe(root, { subtree: true, attributeFilter: WATCHED, attributeOldValue: true });
  try {
    await run();
  } finally {
    records.push(...watch.takeRecords());
    watch.disconnect();
  }
  return records.map((r, i) => {
    const on = r.target as Element;
    const name = r.attributeName ?? "";
    // A record holds the value it replaced, so the value it wrote is the
    // next record's on that attribute, or the one held now.
    const next = records.slice(i + 1).find((n) => n.target === on && n.attributeName === name);
    const to = next === undefined ? on.getAttribute(name) : next.oldValue;
    const text = `${on.localName}#${on.id} ${name}: ${JSON.stringify(r.oldValue)} -> ${JSON.stringify(to)}`;
    return { text, same: to === r.oldValue };
  });
}

/** Each write of an attribute `WATCHED` names under `root` while `run`
 *  ran, as `<tag>#<id> <name>: <from> -> <to>`, in order. */
export async function attributeWrites(root: Node, run: () => unknown): Promise<string[]> {
  return (await watched(root, run)).map((w) => w.text);
}

/** The writes `attributeWrites` sees that set an attribute to the value it held. */
export async function sameValueWrites(root: Node, run: () => unknown): Promise<string[]> {
  return (await watched(root, run)).filter((w) => w.same).map((w) => w.text);
}
