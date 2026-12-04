import { beforeEach, describe, expect, it, vi } from 'vitest';

import prisma from '@/lib/prisma';
import { getAutomaticInventory, getEffectiveInventory, normalizeSafetyMargin } from '@/lib/inventory-policy';
import { reapplyInventoryRules, resolveInventoryRules } from './inventory-rules';

vi.mock('@/lib/prisma', () => ({
  default: {
    inventoryAdjustment: { updateMany: vi.fn() },
    fourGuestInventoryAdjustment: { updateMany: vi.fn() },
  },
}));

const std = prisma.inventoryAdjustment.updateMany as unknown as ReturnType<typeof vi.fn>;
const four = prisma.fourGuestInventoryAdjustment.updateMany as unknown as ReturnType<typeof vi.fn>;

describe('margem de segurança na política de estoque', () => {
  it('padrão é 1 e aceita 0, 2 ou mais', () => {
    expect(getAutomaticInventory(3, 6)).toBe(2);
    expect(getAutomaticInventory(3, 6, 0)).toBe(3);
    expect(getAutomaticInventory(3, 6, 2)).toBe(1);
    expect(getAutomaticInventory(1, 6, 2)).toBe(0);
  });

  it('ajuste manual continua vencendo a margem', () => {
    expect(getEffectiveInventory({ hospedinUnits: 3, manualOverrideUnits: 3, capacity: 6, margin: 2 })).toBe(3);
  });

  it('valor ausente ou inválido volta ao padrão', () => {
    expect(normalizeSafetyMargin(undefined)).toBe(1);
    expect(normalizeSafetyMargin(-1)).toBe(1);
    expect(normalizeSafetyMargin(1.5)).toBe(1);
    expect(normalizeSafetyMargin(0)).toBe(0);
  });
});

describe('resolveInventoryRules', () => {
  const current = { inventoryFor4Guests: 2, inventoryMargin: 1 };

  it('muda só o que veio no pedido', () => {
    expect(resolveInventoryRules(current, { inventoryMargin: 0 }, 6)).toEqual({ rules: { inventoryFor4Guests: 2, inventoryMargin: 0 } });
    expect(resolveInventoryRules(current, { inventoryFor4Guests: '3' }, 6)).toEqual({ rules: { inventoryFor4Guests: 3, inventoryMargin: 1 } });
  });

  it('recusa valor fora de 0 ao total de quartos, quebrado ou vazio', () => {
    expect(resolveInventoryRules(current, { inventoryFor4Guests: 7 }, 6)).toHaveProperty('error');
    expect(resolveInventoryRules(current, { inventoryMargin: -1 }, 6)).toHaveProperty('error');
    expect(resolveInventoryRules(current, { inventoryMargin: 1.5 }, 6)).toHaveProperty('error');
    expect(resolveInventoryRules(current, { inventoryMargin: '' }, 6)).toHaveProperty('error');
  });
});

describe('reapplyInventoryRules', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    std.mockResolvedValue({ count: 2 });
    four.mockResolvedValue({ count: 1 });
  });

  it('recalcula só dias futuros sem ajuste manual, por valor do Hospedin', async () => {
    const result = await reapplyInventoryRules({
      roomTypeId: 'sup',
      totalUnits: 3,
      rules: { inventoryFor4Guests: 2, inventoryMargin: 2 },
      fromDateKey: '2026-12-03',
    });

    expect(std).toHaveBeenCalledTimes(4);
    expect(std).toHaveBeenCalledWith({
      where: { roomTypeId: 'sup', dateKey: { gte: '2026-12-03' }, manualOverrideUnits: null, hospedinUnits: 3 },
      data: { totalUnits: 1 },
    });
    expect(std).toHaveBeenCalledWith(expect.objectContaining({ data: { totalUnits: 0 } }));
    // estoque de 4: hospedin 3 com teto 2 vale 2; menos a margem 2 = 0
    expect(four).toHaveBeenCalledWith({
      where: { roomTypeId: 'sup', dateKey: { gte: '2026-12-03' }, manualOverrideUnits: null, hospedinUnits: 3 },
      data: { totalUnits: 0 },
    });
    expect(result).toEqual({ standardDays: 8, fourGuestDays: 4 });
  });

  it('margem 0 vende tudo o que o Hospedin informa, até o teto', async () => {
    await reapplyInventoryRules({
      roomTypeId: 'sup',
      totalUnits: 3,
      rules: { inventoryFor4Guests: 2, inventoryMargin: 0 },
      fromDateKey: '2026-12-03',
    });
    expect(std).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ hospedinUnits: 3 }), data: { totalUnits: 3 } }));
    expect(four).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ hospedinUnits: 3 }), data: { totalUnits: 2 } }));
  });
});
