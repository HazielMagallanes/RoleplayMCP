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
});
