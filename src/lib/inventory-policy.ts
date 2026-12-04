/** Margem de segurança padrão: o site vende o que o Hospedin informa livre menos 1. */
export const HOSPEDIN_SAFETY_BUFFER = 1;

/** Margem de segurança de um tipo de quarto; valor ausente ou inválido volta ao padrão. */
export function normalizeSafetyMargin(value: unknown, fallback = HOSPEDIN_SAFETY_BUFFER) {
  if (value === null || value === undefined || value === '') return fallback;
  const margin = Number(value);
  return Number.isInteger(margin) && margin >= 0 ? margin : fallback;
}

export function clampInventory(value: unknown, capacity: number) {
  const units = Number(value);
  return Math.max(0, Math.min(capacity, Number.isFinite(units) ? units : 0));
}

export function getAutomaticInventory(hospedinUnits: unknown, capacity: number, margin: number = HOSPEDIN_SAFETY_BUFFER) {
  return Math.max(0, clampInventory(hospedinUnits, capacity) - normalizeSafetyMargin(margin));
}

export function getEffectiveInventory(input: {
  hospedinUnits: unknown;
  manualOverrideUnits?: unknown | null;
  capacity: number;
  margin?: number;
}) {
  if (input.manualOverrideUnits !== null && input.manualOverrideUnits !== undefined) {
    return clampInventory(input.manualOverrideUnits, input.capacity);
  }
  return getAutomaticInventory(input.hospedinUnits, input.capacity, input.margin);
}
