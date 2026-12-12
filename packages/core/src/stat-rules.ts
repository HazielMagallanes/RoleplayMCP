import { badRequest } from "./errors.js";
import { clamp } from "./utils.js";

export interface StatDefinitionRule {
  minValue: number;
  maxValue: number;
  defaultValue: number;
}

export interface StatValueRule {
  value: number;
  maxValue: number | null;
}

export interface StatChangeRule {
  value?: number;
  delta?: number;
  maxValue?: number | null;
}

export interface StatResolution {
  value: number;
  maxValue: number | null;
  writeMaxValue: boolean;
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
  const requested = change.value ?? base + (change.delta ?? 0);
  if (change.maxValue !== undefined && change.maxValue !== null && change.maxValue < requested) {
    throw badRequest(`Stat "${key}" maxValue cannot be below its value.`);
  }
  const value = clamp(requested, definition.minValue, Math.min(definition.maxValue, effectiveMax));
  if (value < definition.minValue || value > definition.maxValue) {
    throw badRequest(
      `Stat "${key}" value ${value} is outside ${definition.minValue}..${definition.maxValue}.`,
    );
  }
  const maxValue =
    change.maxValue !== undefined
      ? change.maxValue
      : current?.maxValue !== undefined && current.maxValue !== null
        ? Math.min(definition.maxValue, Math.max(definition.minValue, current.maxValue, value))
        : null;
  return {
    value,
    maxValue,
    writeMaxValue: change.maxValue !== undefined || maxValue !== (current?.maxValue ?? null),
  };
}
