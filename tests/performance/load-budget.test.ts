import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOAD_CEILINGS,
  checkLoadCeilings,
  loadCeilingsFromEnv,
} from "../../scripts/testing/load-budget.js";

const scenario = {
  scenario: "overview",
  errors: 0,
  p50Ms: 100,
  p95Ms: 250,
  p99Ms: 400,
};

describe("load latency ceilings", () => {
  it("uses defaults when the environment does not override limits", () => {
    expect(loadCeilingsFromEnv({})).toEqual(DEFAULT_LOAD_CEILINGS);
    expect(
      loadCeilingsFromEnv({
        LOAD_MAX_ERRORS: "0",
        LOAD_MAX_P50_MS: "100.5",
        LOAD_MAX_P95_MS: "250",
        LOAD_MAX_P99_MS: "400",
      }),
    ).toEqual({ maxErrors: 0, maxP50Ms: 100.5, maxP95Ms: 250, maxP99Ms: 400 });
  });

  it.each([
    ["LOAD_MAX_ERRORS", "-1"],
    ["LOAD_MAX_ERRORS", "1.5"],
    ["LOAD_MAX_P50_MS", "fast"],
    ["LOAD_MAX_P95_MS", "NaN"],
    ["LOAD_MAX_P99_MS", "Infinity"],
  ])("rejects invalid %s value %s", (name, value) => {
    expect(() => loadCeilingsFromEnv({ [name]: value })).toThrow(name);
  });

  it("accepts scenarios within ceilings and reports each exceeded metric", () => {
    expect(checkLoadCeilings([scenario], DEFAULT_LOAD_CEILINGS)).toEqual([]);
    expect(
      checkLoadCeilings(
        [
          scenario,
          {
            scenario: "timeline",
            errors: 2,
            p50Ms: 800,
            p95Ms: 1_600,
            p99Ms: 3_100,
          },
        ],
        DEFAULT_LOAD_CEILINGS,
      ),
    ).toEqual([
      "timeline: 2 errors (ceiling 0)",
      "timeline: p50 800ms (ceiling 750ms)",
      "timeline: p95 1600ms (ceiling 1500ms)",
      "timeline: p99 3100ms (ceiling 3000ms)",
    ]);
  });
});
