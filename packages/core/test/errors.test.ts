import { describe, expect, it } from "vitest";
import { AppError } from "../src/errors.js";

describe("AppError", () => {
  it("maps INTERNAL to status 500", () => {
    const error = new AppError("INTERNAL", "Unexpected failure.");
    expect(error.status).toBe(500);
    expect(error.code).toBe("INTERNAL");
  });
});
