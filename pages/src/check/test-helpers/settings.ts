// A section of the settings, as storewire writes one into the API document.
import type { Sample } from "./samples.ts";

interface Section {
  /** What its calls begin with. */
  readonly of?: "settings" | "signin";
  /** The members of the section's value, all of them needed. */
  readonly value: Readonly<Record<string, object>>;
  /** Those of them that can be left out. */
  readonly optional?: readonly string[];
  readonly secrets?: readonly string[];
  readonly right?: string;
  /** Whether what is typed can be checked before it is saved. */
  readonly hasCheck?: boolean;
  /** The codes the check warns with. */
  readonly warns?: readonly string[];
  /** What its test takes beside what the save takes. Without it there is none. */
  readonly tests?: Readonly<Record<string, object>>;
}

const TEXT = { type: "string" };
const answers = (schema: object): object => ({
  200: { content: { "application/json": { schema } } },
});
const functionOf = (call: string): string =>
  call.replaceAll(/[._](\w)/gu, (_, letter: string) => letter.toUpperCase());

/** Gives `app` the call `name`, with the codes the client knows of it. */
function put(app: Sample, path: string, method: string, name: string, operation: object): void {
  app.api.paths[path] = {
    ...app.api.paths[path],
    [method]: { operationId: name, ...operation },
  };
  app.client += `\nconst ${functionOf(name)}Codes = ["internal_error"] as const;\n`;
}

export function withSection(
  app: Sample,
  name: string,
  {
    of = "settings",
    value,
    optional = [],
    secrets = [],
    right = "settings",
    hasCheck = true,
    warns,
    tests,
  }: Section,
): void {
  const inside = {
    type: "object",
    additionalProperties: false,
    properties: value,
    required: Object.keys(value).filter((one) => !optional.includes(one)),
  };
  const view = {
    type: "object",
    required: ["value", "tag", "secrets"],
    properties: { value: inside, tag: { type: "string" }, secrets: { type: "object" } },
  };
  const requestBody = {
    required: true,
    content: {
      "application/json": {
        schema: {
          type: "object",
          required: ["value"],
          properties: {
            value: inside,
            clear: { type: ["array", "null"], items: { type: "string" } },
            secrets: {
              type: "object",
              properties: Object.fromEntries(
                secrets.map((one) => [one, { type: "string", format: "password" }]),
              ),
            },
          },
        },
      },
    },
  };
  const access = { "x-access": { class: "scoped", scope: right } };
  const path = `/api/${of}/${name}`;
  put(app, path, "get", `${of}.${name}.get`, {
    responses: answers(view),
    "x-access": { class: "scoped", scope: "view" },
  });
  put(app, path, "put", `${of}.${name}.save`, {
    parameters: [{ name: "If-Match", in: "header", required: true, schema: { type: "string" } }],
    requestBody,
    responses: answers(view),
    ...(warns && { "x-check": { operation: `${of}.${name}.save.check`, warns } }),
    ...access,
  });
  if (hasCheck) {
    put(app, `${path}/check`, "post", `${of}.${name}.save.check`, {
      requestBody,
      responses: answers({ type: "object", properties: { fields: { type: "object" } } }),
      ...access,
    });
  }
  if (tests !== undefined) {
    const { schema } = requestBody.content["application/json"];
    const properties = { ...schema.properties, ...tests };
    put(app, `${path}/test`, "post", `${of}.${name}.test`, {
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: { ...schema, required: ["value", ...Object.keys(tests)], properties },
          },
        },
      },
      responses: answers({ type: "object", properties: { help: TEXT, outcome: TEXT } }),
      ...access,
    });
  }
  if (of === "settings" && app.api.paths["/api/settings/sections"] === undefined) {
    put(app, "/api/settings/sections", "get", "settings.sections", {
      responses: answers({
        type: "object",
        properties: {
          sections: {
            type: "array",
            items: { type: "object", properties: { name: { type: "string" } } },
          },
          missing: { type: "array", items: { type: "array", items: { type: "string" } } },
        },
      }),
      "x-access": { class: "scoped", scope: "view" },
    });
  }
}
