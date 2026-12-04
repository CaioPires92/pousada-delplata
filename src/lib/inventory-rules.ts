import prisma from '@/lib/prisma';
import { clampInventory, getAutomaticInventory, normalizeSafetyMargin } from '@/lib/inventory-policy';

/**
 * Regras de estoque de um tipo de quarto, editáveis no mapa:
 *  - `inventoryFor4Guests` (teto): quantos quartos do tipo podem ser vendidos para 4 hóspedes.
 *  - `inventoryMargin` (margem): quantos quartos livres no Hospedin o site NÃO vende (padrão 1).
 */
export type InventoryRules = { inventoryFor4Guests: number; inventoryMargin: number };

export type InventoryRulesInput = { inventoryFor4Guests?: unknown; inventoryMargin?: unknown };

function toInt(value: unknown) {
  if (typeof value === 'string' && value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : null;
}

/** Valida o pedido contra o total de quartos do tipo. Devolve erro em português ou as regras novas. */
export function resolveInventoryRules(
  current: InventoryRules,
  input: InventoryRulesInput,
  totalUnits: number,
): { error: string } | { rules: InventoryRules } {
  let { inventoryFor4Guests, inventoryMargin } = current;

  if (input.inventoryFor4Guests !== undefined) {
    const ceiling = toInt(input.inventoryFor4Guests);
    if (ceiling === null || ceiling < 0 || ceiling > totalUnits) {
      return { error: `O teto de 4 pessoas deve ser um número inteiro de 0 a ${totalUnits}.` };
    }
    inventoryFor4Guests = ceiling;
  }
  if (input.inventoryMargin !== undefined) {
    const margin = toInt(input.inventoryMargin);
    if (margin === null || margin < 0 || margin > totalUnits) {
      return { error: `A margem de segurança deve ser um número inteiro de 0 a ${totalUnits}.` };
    }
    inventoryMargin = margin;
  }
  return { rules: { inventoryFor4Guests, inventoryMargin } };
}

/**
 * O estoque de cada dia é gravado já com a margem e o teto aplicados (a cotação só lê o banco).
 * Ao mudar as regras, recalcula os dias de hoje em diante que seguem o automático do Hospedin.
 * Ajuste manual nunca é tocado. Não consulta o Hospedin.
 */
export async function reapplyInventoryRules(input: {
  roomTypeId: string;
  totalUnits: number;
  rules: InventoryRules;
  fromDateKey: string;
}) {
  const { roomTypeId, totalUnits, rules, fromDateKey } = input;
  const margin = normalizeSafetyMargin(rules.inventoryMargin);
  const fourGuestCeiling = Math.max(0, Math.min(totalUnits, rules.inventoryFor4Guests));
  let standardDays = 0;
  let fourGuestDays = 0;

  // Um updateMany por valor possível do Hospedin (0 a total de quartos): poucas idas ao banco.
  for (let hospedinUnits = 0; hospedinUnits <= totalUnits; hospedinUnits += 1) {
    const standard = await prisma.inventoryAdjustment.updateMany({
      where: { roomTypeId, dateKey: { gte: fromDateKey }, manualOverrideUnits: null, hospedinUnits },
      data: { totalUnits: getAutomaticInventory(clampInventory(hospedinUnits, totalUnits), totalUnits, margin) },
    });
    standardDays += standard.count;

    const fourGuest = await prisma.fourGuestInventoryAdjustment.updateMany({
      where: { roomTypeId, dateKey: { gte: fromDateKey }, manualOverrideUnits: null, hospedinUnits },
      data: { totalUnits: getAutomaticInventory(hospedinUnits, fourGuestCeiling, margin) },
    });
    fourGuestDays += fourGuest.count;
  }

  return { standardDays, fourGuestDays };
}
