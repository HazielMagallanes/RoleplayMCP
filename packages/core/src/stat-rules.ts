import { badRequest } from "./errors.js";

export interface StatDefinitionRule {
  minValue: bigint;
  maxValue: bigint;
  defaultValue: bigint;
}

export interface StatValueRule {
  value: bigint;
  maxValue: bigint | null;
}

export interface StatChangeRule {
  value?: bigint;
  delta?: bigint;
  maxValue?: bigint | null;
}

export interface StatResolution {
  value: bigint;
  maxValue: bigint | null;
  writeMaxValue: boolean;
}

function minBigInt(left: bigint, right: bigint): bigint {
  return left < right ? left : right;
}

function maxBigInt(left: bigint, right: bigint): bigint {
  return left > right ? left : right;
}

function clampBigInt(value: bigint, min: bigint, max: bigint): bigint {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Shared stat normalization for turn commits and domain stat tools. Keeping
 * these rules in one place prevents the two write paths from drifting.
 */
export function resolveStatChange(
  key: string,
  definition: StatDefinitionRule,
  current: StatValueRule | undefined,
  change: StatChangeRule,
): StatResolution {
  const base = current?.value ?? definition.defaultValue;
  if (
    change.maxValue !== undefined &&
    change.maxValue !== null &&
    (change.maxValue < definition.minValue || change.maxValue > definition.maxValue)
  ) {
    throw badRequest(
      `Stat "${key}" maxValue must be within ${definition.minValue}..${definition.maxValue}.`,
    );
  }
  const effectiveMax =
    change.maxValue !== undefined
      ? (change.maxValue ?? definition.maxValue)
      : (current?.maxValue ?? definition.maxValue);
  const requested = change.value ?? base + (change.delta ?? 0n);
  if (change.maxValue !== undefined && change.maxValue !== null && change.maxValue < requested) {
    throw badRequest(`Stat "${key}" maxValue cannot be below its value.`);
  }
  const value = clampBigInt(
    requested,
    definition.minValue,
    minBigInt(definition.maxValue, effectiveMax),
  );
  const maxValue =
    change.maxValue !== undefined
      ? change.maxValue
      : current?.maxValue !== undefined && current.maxValue !== null
        ? minBigInt(
            definition.maxValue,
            maxBigInt(definition.minValue, maxBigInt(current.maxValue, value)),
          )
        : null;
  return {
    value,
    maxValue,
    writeMaxValue: change.maxValue !== undefined || maxValue !== (current?.maxValue ?? null),
  };
}
