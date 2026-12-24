import { describe, expect, it } from "vitest";
import { resolveStatChange } from "../src/stat-rules.js";

describe("stat change rules", () => {
  it("treats a missing value and delta as no change", () => {
    expect(
      resolveStatChange("hp", { minValue: 0, maxValue: 20, defaultValue: 5 }, undefined, {
        maxValue: 15,
      }),
    ).toEqual({ value: 5, maxValue: 15, writeMaxValue: true });
  });

  it("rejects out-of-range maximums", () => {
    expect(() =>
      resolveStatChange("hp", { minValue: 0, maxValue: 20, defaultValue: 5 }, undefined, {
        maxValue: 21,
      }),
    ).toThrow(/maxValue must be within/);
  });
});
