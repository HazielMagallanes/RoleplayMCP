import { describe, expect, it } from "vitest";
import { breakingChanges, generateSpec } from "../../../scripts/testing/openapi-contract.js";

type Json = Record<string, unknown>;

function makeSpec(): Json {
  return {
    openapi: "3.1.0",
    paths: {
      "/api/items": {
        get: {
          responses: {
            "200": {
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["id", "mode"],
                    properties: {
                      id: { type: "string", maxLength: 20 },
                      mode: { type: "string", enum: ["a", "b"] },
                    },
                  },
                },
              },
            },
          },
        },
        post: {
          requestBody: {
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["name"],
                  additionalProperties: true,
                  properties: {
                    name: { type: "string", maxLength: 10 },
                    extra: { type: "string" },
                  },
                },
              },
            },
          },
          responses: { "200": { description: "ok" } },
        },
      },
    },
  };
}

function itemsPath(document: Json): Json {
  return (document.paths as Record<string, Json>)["/api/items"] as Json;
}

function responseSchema(document: Json): Json {
  const get = itemsPath(document).get as Json;
  const responses = get.responses as Record<string, Json>;
  const content = responses["200"]?.content as Record<string, Json>;
  return content["application/json"]?.schema as Json;
}

function requestSchema(document: Json): Json {
  const post = itemsPath(document).post as Json;
  const body = post.requestBody as Json;
  const content = body.content as Record<string, Json>;
  return content["application/json"]?.schema as Json;
}

function properties(schema: Json): Record<string, Json> {
  return schema.properties as Record<string, Json>;
}

describe("OpenAPI breaking-change checker", () => {
  it("accepts identical and additive changes", () => {
    expect(breakingChanges(makeSpec(), makeSpec())).toEqual([]);
    const additive = structuredClone(makeSpec());
    (additive.paths as Record<string, Json>)["/api/new"] = {
      get: { responses: { "200": { description: "new" } } },
    };
    properties(responseSchema(additive)).extra = { type: "string" };
    expect(breakingChanges(makeSpec(), additive)).toEqual([]);
  });

  it("flags removed paths, operations, responses and properties", () => {
    const noPaths = { openapi: "3.1.0", paths: {} };
    expect(breakingChanges(makeSpec(), noPaths)).toEqual(
      expect.arrayContaining([expect.stringContaining("path removed")]),
    );

    const noPost = structuredClone(makeSpec());
    delete itemsPath(noPost).post;
    expect(breakingChanges(makeSpec(), noPost)).toEqual(
      expect.arrayContaining([expect.stringContaining("operation removed")]),
    );

    const noSuccess = structuredClone(makeSpec());
    const get = itemsPath(noSuccess).get as Json;
    get.responses = {};
    expect(breakingChanges(makeSpec(), noSuccess)).toEqual(
      expect.arrayContaining([expect.stringContaining("response status 200 removed")]),
    );

    const noProperty = structuredClone(makeSpec());
    delete properties(responseSchema(noProperty)).mode;
    expect(breakingChanges(makeSpec(), noProperty)).toEqual(
      expect.arrayContaining([expect.stringContaining("property removed")]),
    );
  });

  it("flags enum removal, type change, tighter request constraints and new required fields", () => {
    const current = structuredClone(makeSpec());
    const response = responseSchema(current);
    properties(response).mode = { type: "number", enum: ["a"] };
    const request = requestSchema(current);
    request.required = ["name", "newField"];
    properties(request).name = { type: "string", maxLength: 5 };
    properties(request).extra = { type: "string", pattern: "^x" };

    const issues = breakingChanges(makeSpec(), current);
    expect(issues.some((issue) => issue.includes("type changed"))).toBe(true);
    expect(issues.some((issue) => issue.includes('enum value "b" removed'))).toBe(true);
    expect(issues.some((issue) => issue.includes("maxLength constraint tightened"))).toBe(true);
    expect(issues.some((issue) => issue.includes('request field "newField" became required'))).toBe(
      true,
    );
    expect(issues.some((issue) => issue.includes("pattern changed"))).toBe(true);
  });

  it("flags response guarantees, union option removal and additionalProperties tightening", () => {
    const base = makeSpec();
    requestSchema(base).oneOf = [{ type: "string" }, { type: "number" }];

    const current = structuredClone(base);
    responseSchema(current).required = ["id"];
    const request = requestSchema(current);
    request.additionalProperties = false;
    request.oneOf = [{ type: "string" }];

    const issues = breakingChanges(base, current);
    expect(
      issues.some((issue) => issue.includes('response field "mode" is no longer guaranteed')),
    ).toBe(true);
    expect(issues.some((issue) => issue.includes("additionalProperties became false"))).toBe(true);
    expect(issues.some((issue) => issue.includes("oneOf option removed"))).toBe(true);
  });

  it("generates the current spec with all published operations", async () => {
    const generated = await generateSpec();
    const paths = generated.paths as Record<string, Record<string, unknown>>;
    expect(paths["/api/campaigns"]?.get).toBeDefined();
    expect(paths["/api/session"]?.delete).toBeDefined();
    expect(paths["/media/{mediaId}/{variant}"]?.get).toBeDefined();
    expect(breakingChanges(generated, generated)).toEqual([]);
  });
});
