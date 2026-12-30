// A client as wiregen writes it, with one call the pages do not name.
const filmsListCodes = [] as const;
const filmsGetCodes = [] as const;
const filmsHideCodes = [] as const;

export const WIRE_VERSION = "1.0";

const endpoint = (method: string, name: string, path: string, codes: readonly string[]) => ({
  request: (args: Readonly<Record<string, unknown>>) => ({
    method,
    wire: WIRE_VERSION,
    operation: name,
    route: `${method} ${path}`,
    path: path.replace("{id}", encodeURIComponent(String(args["id"]))),
    answers: { 200: { body: "json" } },
    codes,
    noEffect: [],
    preLookup: [],
  }),
  decode: (value: unknown) => value,
});

export const filmsListEndpoint = /* @__PURE__ */ endpoint(
  "GET",
  "films.list",
  "/api/films",
  filmsListCodes,
);
export const filmsGetEndpoint = /* @__PURE__ */ endpoint(
  "GET",
  "films.get",
  "/api/films/{id}",
  filmsGetCodes,
);
export const filmsHideEndpoint = /* @__PURE__ */ endpoint(
  "POST",
  "films.hide",
  "/api/films/{id}/hide",
  filmsHideCodes,
);
