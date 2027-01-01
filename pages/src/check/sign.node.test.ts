import { describe, expect, it } from "vitest";

import { checked, type Sample } from "./test-helpers/samples.ts";

const CONDITION = {
  type: "object",
  required: ["code", "id", "level", "since"],
  properties: {
    code: { type: "string" },
    id: { type: "string" },
    level: { type: "string", enum: ["problem", "warning"] },
    since: { type: "string", format: "date-time" },
    facts: { type: "object" },
  },
};
/** Gives the app the call by which its server says how it is. */
const saying =
  (codes: readonly string[] | undefined, more: (app: Sample) => void = () => undefined) =>
  (app: Sample): void => {
    const { code, ...rest } = CONDITION.properties;
    app.api.paths["/api/status"] = {
      get: {
        operationId: "status.get",
        responses: {
          200: {
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    conditions: {
                      type: "array",
                      items: {
                        ...CONDITION,
                        properties: { ...rest, code: { ...code, ...(codes && { enum: codes }) } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    };
    app.client += '\nconst statusGetCodes = ["internal_error"] as const;\n';
    app.words.conditions = {
      disk_low: "The disk is nearly full: {free_bytes} are left.",
      source_down: "{name} does not answer.",
    };
    more(app);
  };
const says = (change: (app: Sample) => void): readonly string[] =>
  checked("machines", change).faults.flatMap(({ file, at, why, note }) =>
    /condition/u.test(at + why) ? [`${note === true ? "note " : ""}${file} ${at}: ${why}`] : [],
  );

describe("the conditions of an app", () => {
  it("stand in the plan with their call, their sentences and the way to where each is put right", () => {
    const { faults, plan } = checked(
      "machines",
      saying(["disk_low", "source_down"], ({ app }) => {
        app.conditions = {
          disk_low: { go: { page: "settings", with: { section: { is: "about" } } }, urgent: true },
        };
      }),
    );
    expect(faults.filter((one) => one.note !== true)).toEqual([]);
    expect(plan?.status).toEqual({ call: "status.get", args: [] });
    expect(plan?.calls["status.get"]).toEqual({ run: "statusGet", reads: true });
    expect(plan?.conditions).toEqual({
      disk_low: {
        go: { page: "settings", with: { section: { from: "is", value: "about" } } },
        urgent: true,
      },
    });
    expect(plan?.words["conditions.source_down"]).toBe("{name} does not answer.");
  });

  /** The keys of the plan's sentences for `code`, without what they have in common. */
  const reasonsIn = (words: object, code: string): readonly string[] =>
    Object.keys(words).flatMap((key) => {
      const [, one, reason = ""] = key.split(".");
      return one === code ? [reason] : [];
    });

  it("can have a sentence for each reason", () => {
    const { faults, plan } = checked(
      "machines",
      saying(["disk_low", "source_down"], ({ words }) => {
        words.conditions.source_down = {
          "": "{name} does not answer.",
          timeout: "{name} is too slow.",
        };
      }),
    );
    expect(faults.filter((one) => one.note !== true)).toEqual([]);
    expect(plan?.words["conditions.source_down.timeout"]).toBe("{name} is too slow.");
  });

  it("have the package's sentences for each reason, unless the app has its own for the code", () => {
    const codes = ["disk_low", "source_down", "tls_files_failing", "key_file_unusable"];
    // The lists of go/httpserver's CertFilesReason and go/health's KeyFileUnusable,
    // whose "other" is the first sentence.
    const certificate =
      "bad_path expired half link_broken malformed mismatch missing no_host_name not_yet_valid unreadable";
    const { words = {} } = checked("machines", saying(codes)).plan ?? {};
    expect(reasonsIn(words, "tls_files_failing")).toEqual(["", ...certificate.split(" ")]);
    expect(reasonsIn(words, "key_file_unusable")).toEqual([
      "",
      "damaged",
      "no_access",
      "wrong_owner",
    ]);
    const own = checked(
      "machines",
      saying(codes, (app) => {
        app.words.conditions.key_file_unusable = { "": "It is no good.", damaged: "It is broken." };
      }),
    );
    expect(own.faults.filter((one) => one.note !== true)).toEqual([]);
    expect(reasonsIn(own.plan?.words ?? {}, "key_file_unusable")).toEqual(["", "damaged"]);
  });

  it("are not there where the API has no such call, or one that says something else", () => {
    expect(checked("machines").plan?.status).toBeUndefined();
    const { plan } = checked("machines", (app) => {
      saying(undefined)(app);
      delete app.words.conditions;
      app.api.paths["/api/status"].get.responses[200].content["application/json"].schema = {
        type: "object",
        properties: { version: { type: "string" } },
      };
    });
    expect(plan?.status).toBeUndefined();
    expect(plan?.calls["status.get"]).toBeUndefined();
  });

  it.each<
    [what: string, codes: readonly string[] | undefined, change: (app: Sample) => void, why: string]
  >([
    [
      "a condition without a sentence",
      ["disk_low", "source_down", "engine_cold"],
      () => undefined,
      'app.json /conditions: no word "conditions.engine_cold"',
    ],
    [
      "one that the server does not have",
      ["disk_low", "source_down"],
      ({ app }) => (app.conditions = { disk_lost: { urgent: true } }),
      'app.json /conditions/disk_lost: "status.get" has no condition "disk_lost"',
    ],
    [
      "one without a sentence where the server names none",
      undefined,
      ({ app }) => (app.conditions = { disk_lost: { urgent: true } }),
      'app.json /conditions/disk_lost: no word "conditions.disk_lost"',
    ],
    [
      "a sentence that nobody needs",
      ["disk_low"],
      () => undefined,
      'words/en.json /conditions/source_down: nobody uses the word "conditions.source_down"',
    ],
    [
      "a reason of a condition that is not there",
      ["disk_low", "source_down"],
      ({ words }) => (words.conditions["disk_lost.quota"] = "The quota is used up."),
      'words/en.json /conditions/disk_lost.quota: nobody uses the word "conditions.disk_lost.quota"',
    ],
    [
      "a reason without a name",
      ["disk_low", "source_down"],
      ({ words }) => (words.conditions["disk_low."] = "The quota is used up."),
      'words/en.json /conditions/disk_low.: nobody uses the word "conditions.disk_low."',
    ],
    [
      "a way with a field that a condition has not",
      ["disk_low", "source_down"],
      ({ app }) =>
        (app.conditions = {
          disk_low: { go: { page: "settings", with: { section: "/section" } } },
        }),
      "app.json /conditions/disk_low/go/with/section",
    ],
  ])("name %s", (_what, codes, change, why) => {
    expect(says(saying(codes, change))).toContainEqual(expect.stringContaining(why));
  });

  it("have a note where nobody can say which there are", () => {
    expect(says(saying(undefined))).toEqual([]);
    expect(checked("machines", saying(undefined)).faults).toContainEqual(
      expect.objectContaining({
        file: "app.json",
        why: expect.stringContaining('which codes "status.get" can name'),
        note: true,
      }),
    );
    expect(says(({ app }) => (app.conditions = { disk_low: { urgent: true } }))).toEqual([
      'app.json /conditions/disk_low: the API has no "status.get" with "conditions", so nothing says it',
    ]);
  });
});

describe("what waits for a person", () => {
  /** Gives the app storewire's calls for it, with the `codes` it can name. */
  const waiting = (app: Sample, codes?: readonly string[]): void => {
    const { code, ...rest } = CONDITION.properties;
    const row = {
      ...CONDITION,
      properties: { ...rest, code: { ...code, ...(codes && { enum: codes }) } },
    };
    const call = (operationId: string, right?: string) => ({
      operationId,
      ...(right !== undefined && { "x-access": { class: "scoped", scope: right } }),
      responses: {
        200: {
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  items: { type: "array", items: row },
                  at: { type: "string" },
                  total: { type: "integer" },
                },
              },
            },
          },
        },
      },
    });
    app.client += '\nconst needsListCodes = ["internal_error"] as const;\n';
    app.api.paths["/api/needs"] = { get: call("needs.list") };
    app.api.paths["/api/needs/mute"] = { post: call("needs.mute", "operate") };
    app.words.needs = { review: "Your review is asked for." };
  };

  it("has a page of ui, with its number where the menu names it", () => {
    const { faults, plan } = checked("machines", (app) => {
      waiting(app);
      app.app.menu.push({ page: "needs", icon: "inbox" });
      app.app.conditions = { review: { go: { page: "settings" } } };
    });
    expect(faults.filter((one) => one.note !== true)).toEqual([]);
    expect(plan?.own).toEqual(["needs", "settings"]);
    expect(plan?.needs).toEqual({ path: "/api/needs", page: "needs", mute: { right: "operate" } });
    // The browser knows from it whether the server says when it changes.
    expect(plan?.calls["needs.list"]).toEqual({ run: "needsList", reads: true });
    expect(plan?.menu.at(-1)).toEqual({ page: "needs", icon: "inbox", label: "pages.needs.title" });
    expect(plan?.words["pages.needs.title"]).toBe("What waits for you");
    expect(plan?.words["needs.review"]).toBe("Your review is asked for.");
  });

  it("is shown by a page of the app in place of ui's, and counted where the answer says how many", () => {
    const { plan } = checked("reviews");
    expect(plan?.own).toEqual(["settings"]);
    expect(plan?.needs).toBeUndefined();
    const { plan: counted } = checked("reviews", ({ api }) => {
      const schema = api.components.schemas.NeedsList;
      schema.properties.at = { type: "string" };
    });
    expect(counted?.needs).toMatchObject({ page: "needs" });
    expect(counted?.own).toEqual(["settings"]);
  });

  it("has a fault where the answer lacks what the number is read from", () => {
    const { faults } = checked("machines", (app) => {
      waiting(app);
      const call = app.api.paths["/api/needs"].get;
      delete call.responses[200].content["application/json"].schema.properties.total;
    });
    expect(faults.map(({ why }) => why)).toContain(
      'the answer of "needs.list" has no "total", so ui cannot show what waits',
    );
  });

  const faultsOf = (change: (app: Sample) => void): readonly string[] =>
    checked("machines", change).faults.flatMap(({ at, why, note }) =>
      note === true ? [] : [`${at}: ${why}`],
    );

  it("has one sentence for a condition that waits as well, and a fault for a code without any", () => {
    const both = (codes: readonly string[]) => (app: Sample) => {
      saying(["disk_low", "source_down"])(app);
      waiting(app, codes);
    };
    expect(faultsOf(both(["disk_low", "review"]))).toEqual([]);
    expect(faultsOf(both(["disk_low", "review", "approval"]))).toEqual([
      '/needs: no word "needs.approval"',
    ]);
    // A word is no condition when the server says which there are.
    expect(
      faultsOf((app) => {
        both(["disk_low", "approval"])(app);
        delete app.words.needs;
        app.words.conditions.approval = "Your approval is asked for.";
      }),
    ).toEqual([
      '/needs: no word "needs.approval"',
      '/conditions/approval: nobody uses the word "conditions.approval"',
    ]);
    expect(faultsOf(both(["disk_low"]))).toEqual([
      '/needs/review: nobody uses the word "needs.review"',
    ]);
  });

  it("cannot be urgent when it is no condition of the app", () => {
    expect(
      faultsOf((app) => {
        saying(["disk_low", "source_down"])(app);
        waiting(app, ["disk_low", "review"]);
        app.app.conditions = { disk_low: { urgent: true }, review: { urgent: true } };
      }),
    ).toEqual([
      '/conditions/review/urgent: only a condition of "status.get" can be urgent, and "review" is none',
    ]);
  });

  it("has a fault for a code that has no sentence", () => {
    const { faults } = checked("machines", (app) => {
      waiting(app);
      app.app.conditions = { rewiew: { go: { page: "settings" } } };
    });
    expect(faults.map(({ at }) => at)).toContain("/conditions/rewiew");
  });
});
