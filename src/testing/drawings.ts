const OWN = new WeakSet<SVGSVGElement>();

/** An `<svg>` with `attrs` set, which `checkDOM` counts as a drawing of ui's.
 *  Only ui's modules call it: the module is outside the exports map, so no
 *  app can mark a drawing of its own as ui's. */
export function drawSvg(attrs: Readonly<Record<string, string>> = {}): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [name, value] of Object.entries(attrs)) {
    svg.setAttribute(name, value);
  }
  OWN.add(svg);
  return svg;
}

/** Whether `drawSvg` made `svg`. */
export function isOwnDrawing(svg: Element): boolean {
  return svg instanceof SVGSVGElement && OWN.has(svg);
}
