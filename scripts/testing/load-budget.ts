export interface LoadScenarioResult {
  scenario: string;
  errors: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
}

export interface LoadCeilings {
  maxErrors: number;
  maxP50Ms: number;
  maxP95Ms: number;
  maxP99Ms: number;
}

// Regression guardrails, not latency targets. They are deliberately generous
// for shared runners while still catching severe query, lock or serialization
// regressions during the nightly load run. Override LOAD_MAX_* to tune.
export const DEFAULT_LOAD_CEILINGS: LoadCeilings = {
  maxErrors: 0,
  maxP50Ms: 750,
  maxP95Ms: 1_500,
  maxP99Ms: 3_000,
};

function readLimit(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  integer: boolean,
): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || (integer && !Number.isInteger(value))) {
    throw new Error(
      `${name} must be a non-negative ${integer ? "integer" : "number"}; received "${raw}".`,
    );
  }
  return value;
}

export function loadCeilingsFromEnv(env: NodeJS.ProcessEnv = process.env): LoadCeilings {
  return {
    maxErrors: readLimit(env, "LOAD_MAX_ERRORS", DEFAULT_LOAD_CEILINGS.maxErrors, true),
    maxP50Ms: readLimit(env, "LOAD_MAX_P50_MS", DEFAULT_LOAD_CEILINGS.maxP50Ms, false),
    maxP95Ms: readLimit(env, "LOAD_MAX_P95_MS", DEFAULT_LOAD_CEILINGS.maxP95Ms, false),
    maxP99Ms: readLimit(env, "LOAD_MAX_P99_MS", DEFAULT_LOAD_CEILINGS.maxP99Ms, false),
  };
}

export function checkLoadCeilings(
  scenarios: LoadScenarioResult[],
  ceilings: LoadCeilings,
): string[] {
  const failures: string[] = [];
  for (const scenario of scenarios) {
    if (scenario.errors > ceilings.maxErrors) {
      failures.push(
        `${scenario.scenario}: ${scenario.errors} errors (ceiling ${ceilings.maxErrors})`,
      );
    }
    if (scenario.p50Ms > ceilings.maxP50Ms) {
      failures.push(
        `${scenario.scenario}: p50 ${scenario.p50Ms}ms (ceiling ${ceilings.maxP50Ms}ms)`,
      );
    }
    if (scenario.p95Ms > ceilings.maxP95Ms) {
      failures.push(
        `${scenario.scenario}: p95 ${scenario.p95Ms}ms (ceiling ${ceilings.maxP95Ms}ms)`,
      );
    }
    if (scenario.p99Ms > ceilings.maxP99Ms) {
      failures.push(
        `${scenario.scenario}: p99 ${scenario.p99Ms}ms (ceiling ${ceilings.maxP99Ms}ms)`,
      );
    }
  }
  return failures;
}
