import { describe, expect, it } from "vitest";
import { resolveStatChange } from "../src/stat-rules.js";

const definition = { minValue: 0n, maxValue: 20n, defaultValue: 5n };

describe("stat change rules", () => {
  it("treats a missing value and delta as no change", () => {
    expect(resolveStatChange("hp", definition, undefined, { maxValue: 15n })).toEqual({
      value: 5n,
      maxValue: 15n,
      writeMaxValue: true,
    });
    expect(
      resolveStatChange("hp", definition, { value: 7n, maxValue: 12n }, { value: 7n }),
    ).toEqual({
      value: 7n,
      maxValue: 12n,
      writeMaxValue: false,
    });
  });

  it("rejects out-of-range maximums", () => {
    expect(() => resolveStatChange("hp", definition, undefined, { maxValue: 21n })).toThrow(
      /maxValue must be within/,
    );
    expect(() => resolveStatChange("hp", definition, undefined, { maxValue: -1n })).toThrow(
      /maxValue must be within/,
    );
    expect(() =>
      resolveStatChange(
        "hp",
        definition,
        { value: 10n, maxValue: 10n },
        { value: 10n, maxValue: 5n },
      ),
    ).toThrow(/maxValue cannot be below/);
  });

  it("clamps deltas at both ends and clears or keeps per-character maxima", () => {
    expect(resolveStatChange("hp", definition, undefined, { delta: -10n })).toEqual({
      value: 0n,
      maxValue: null,
      writeMaxValue: false,
    });
    expect(resolveStatChange("hp", definition, undefined, { delta: 100n })).toEqual({
      value: 20n,
      maxValue: null,
      writeMaxValue: false,
    });
    expect(resolveStatChange("hp", definition, undefined, { value: 10n, maxValue: null })).toEqual({
      value: 10n,
      maxValue: null,
      writeMaxValue: true,
    });
    expect(
      resolveStatChange("hp", definition, { value: 10n, maxValue: 50n }, { value: 10n }),
    ).toEqual({
      value: 10n,
      maxValue: 20n,
      writeMaxValue: true,
    });
    expect(
      resolveStatChange(
        "hp",
        { minValue: -10n, maxValue: 20n, defaultValue: 0n },
        { value: 0n, maxValue: 0n },
        { value: -5n },
      ),
    ).toEqual({
      value: -5n,
      maxValue: 0n,
      writeMaxValue: false,
    });
    expect(
      resolveStatChange("hp", definition, { value: 5n, maxValue: 5n }, { delta: 10n }),
    ).toEqual({
      value: 5n,
      maxValue: 5n,
      writeMaxValue: false,
    });
  });
});
