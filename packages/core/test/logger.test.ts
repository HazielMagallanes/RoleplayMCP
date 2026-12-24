import { describe, expect, it } from "vitest";
import { serializeError } from "../src/logger.js";

describe("logger error serialization", () => {
  it("strips SQL and bound parameters from Drizzle errors", () => {
    const error = new Error(
      'Failed query: insert into "characters" ("name") values ($1)\nparams: Kael the Oathbreaker',
    );
    error.name = "DrizzleQueryError";
    error.cause = Object.assign(new Error("duplicate key"), { code: "23505" });

    const serialized = serializeError(error) as Record<string, unknown>;
    expect(serialized).toEqual({
      type: "DrizzleQueryError",
      message: "Database query failed",
      code: "23505",
    });
    expect(JSON.stringify(serialized)).not.toContain("Kael");
    expect(JSON.stringify(serialized)).not.toContain("insert into");
  });

  it("keeps ordinary application errors readable", () => {
    const serialized = serializeError(new Error("Image request timed out.")) as Record<
      string,
      unknown
    >;
    expect(serialized.message).toBe("Image request timed out.");
    expect(typeof serialized.stack).toBe("string");
  });

  it("passes non-Error values through unchanged", () => {
    expect(serializeError("plain failure")).toBe("plain failure");
  });

  it("handles empty messages, missing stacks and non-string database codes", () => {
    const empty = new Error("");
    const emptySerialized = serializeError(empty) as Record<string, unknown>;
    expect(emptySerialized.message).toBe("");

    const noStack = new Error("stackless");
    delete noStack.stack;
    const stackless = serializeError(noStack) as Record<string, unknown>;
    expect(stackless).toEqual({ type: "Error", message: "stackless" });

    const drizzleNoCause = new Error("Failed query: select 1\nparams: secret");
    drizzleNoCause.name = "DrizzleQueryError";
    expect(serializeError(drizzleNoCause)).toEqual({
      type: "DrizzleQueryError",
      message: "Database query failed",
    });

    const stringCause = Object.assign(new Error("Failed query: select 1"), {
      name: "DrizzleQueryError",
      cause: "not an object",
    });
    expect(serializeError(stringCause)).toEqual({
      type: "DrizzleQueryError",
      message: "Database query failed",
    });

    const numericCode = Object.assign(new Error("Failed query: select 1"), {
      name: "DrizzleQueryError",
      cause: { code: 23505 },
    });
    expect(serializeError(numericCode)).toEqual({
      type: "DrizzleQueryError",
      message: "Database query failed",
    });
  });
});
