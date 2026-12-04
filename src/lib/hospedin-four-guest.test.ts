import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import prisma from '@/lib/prisma';
import { hospedinV3 } from '@/lib/hospedin';
import {
  countFreeRoomsPerNight,
  getFourGuestPlaceIds,
  getFourGuestSyncMode,
  planFourGuestInventory,
  syncFourGuestInventory,
} from './hospedin-four-guest';

vi.mock('@/lib/prisma', () => ({
  default: {
    fourGuestInventoryAdjustment: {
      findMany: vi.fn(),
      upsert: vi.fn(),
      updateMany: vi.fn(),
      createMany: vi.fn(),
    },
  },
}));

vi.mock('@/lib/hospedin', () => ({
  hospedinV3: { listRoomIds: vi.fn(), getRoomAvailability: vi.fn() },
}));

const table = prisma.fourGuestInventoryAdjustment as unknown as Record<string, ReturnType<typeof vi.fn>>;
const hospedin = hospedinV3 as unknown as Record<string, ReturnType<typeof vi.fn>>;

describe('configuração', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('lê os ids dos quartos de 4 ignorando lixo', () => {
    vi.stubEnv('HOSPEDIN_FOUR_GUEST_PLACE_IDS', '20181, 20183,,abc,0,-4');
    expect(getFourGuestPlaceIds()).toEqual([20181, 20183]);
  });

  it('modo desligado por padrão e para qualquer valor desconhecido', () => {
    vi.stubEnv('HOSPEDIN_FOUR_GUEST_SYNC', '');
    expect(getFourGuestSyncMode()).toBe('off');
    vi.stubEnv('HOSPEDIN_FOUR_GUEST_SYNC', 'true');
    expect(getFourGuestSyncMode()).toBe('off');
    vi.stubEnv('HOSPEDIN_FOUR_GUEST_SYNC', 'DRY-RUN');
    expect(getFourGuestSyncMode()).toBe('dry-run');
    vi.stubEnv('HOSPEDIN_FOUR_GUEST_SYNC', 'on');
    expect(getFourGuestSyncMode()).toBe('on');
  });
});

describe('countFreeRoomsPerNight', () => {
  it('conta os quartos livres por noite e trata quarto ausente como ocupado', () => {
    const free = countFreeRoomsPerNight([
      [{ date: '2026-12-10', availability: 1 }, { date: '2026-12-11', availability: 0 }],
      [{ date: '2026-12-10', availability: 1 }],
    ]);
    expect(free.get('2026-12-10')).toBe(2);
    expect(free.get('2026-12-11')).toBe(0);
  });
});

describe('planFourGuestInventory', () => {
  const free = (entries: Array<[string, number]>) => new Map(entries);

  it('aplica a margem de 1: 2 quartos livres vendem 1; 1 livre não vende', () => {
    const { changed } = planFourGuestInventory({
      freeByNight: free([['2026-12-10', 2], ['2026-12-11', 1], ['2026-12-12', 0]]),
      existing: [],
      capacity: 2,
    });
    expect(changed.map((row) => [row.dateKey, row.availableUnits, row.hospedinUnits])).toEqual([
      ['2026-12-10', 1, 2],
      ['2026-12-11', 0, 1],
      ['2026-12-12', 0, 0],
    ]);
    expect(changed.every((row) => row.isNew)).toBe(true);
  });

  it('nunca passa do teto do site, mesmo com mais quartos livres', () => {
    const { changed } = planFourGuestInventory({ freeByNight: free([['2026-12-10', 3]]), existing: [], capacity: 2 });
    expect(changed[0]).toMatchObject({ hospedinUnits: 2, availableUnits: 1 });
  });

  it('o ajuste manual vence o automático e é devolvido em manualOverrides', () => {
    const plan = planFourGuestInventory({
      freeByNight: free([['2026-12-10', 2]]),
      existing: [{ dateKey: '2026-12-10', totalUnits: 0, hospedinUnits: null, manualOverrideUnits: 0 }],
      capacity: 2,
    });
    expect(plan.changed[0]).toMatchObject({ availableUnits: 0, manualOverrideUnits: 0, hospedinUnits: 2, isNew: false });
    expect(plan.manualOverrides).toEqual([{ date: '2026-12-10', hospedinUnits: 2, automaticUnits: 1, manualUnits: 0 }]);
  });

  it('dia que não mudou não é regravado', () => {
    const plan = planFourGuestInventory({
      freeByNight: free([['2026-12-10', 2]]),
      existing: [{ dateKey: '2026-12-10', totalUnits: 1, hospedinUnits: 2, manualOverrideUnits: null }],
      capacity: 2,
    });
    expect(plan.changed).toEqual([]);
    expect(plan.unchangedDateKeys).toEqual(['2026-12-10']);
  });

  it('linha antiga sem hospedinUnits (digitada à mão antes) passa a ser automática', () => {
    const plan = planFourGuestInventory({
      freeByNight: free([['2026-12-10', 2]]),
      existing: [{ dateKey: '2026-12-10', totalUnits: 0, hospedinUnits: null, manualOverrideUnits: null }],
      capacity: 2,
    });
    expect(plan.changed[0]).toMatchObject({ availableUnits: 1, isNew: false });
  });
});

describe('syncFourGuestInventory', () => {
  const room = { id: 'sup', name: 'Superior', totalUnits: 6, externalId: '1001', inventoryFor4Guests: 2 };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('HOSPEDIN_FOUR_GUEST_PLACE_IDS', '9,16,23');
    hospedin.listRoomIds.mockResolvedValue([5, 9, 16, 18]);
    hospedin.getRoomAvailability.mockImplementation(async (placeId: number) =>
      placeId === 9
        ? [{ date: '2026-12-10', availability: 1 }, { date: '2026-12-11', availability: 0 }]
        : [{ date: '2026-12-10', availability: 1 }, { date: '2026-12-11', availability: 1 }],
    );
    table.findMany.mockResolvedValue([]);
    table.createMany.mockResolvedValue({ count: 2 });
    table.upsert.mockResolvedValue({});
    table.updateMany.mockResolvedValue({ count: 0 });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('desligado: não chama o Hospedin nem o banco', async () => {
    const result = await syncFourGuestInventory(room, '2026-12-10', '2026-12-11', 'off');
    expect(result).toMatchObject({ skipped: expect.any(String) });
    expect(hospedin.listRoomIds).not.toHaveBeenCalled();
    expect(table.findMany).not.toHaveBeenCalled();
  });

  it('só consulta os quartos de 4 que pertencem ao tipo (9 e 16, não 23, 5 nem 18)', async () => {
    await syncFourGuestInventory(room, '2026-12-10', '2026-12-11', 'on');
    expect(hospedin.getRoomAvailability.mock.calls.map((call) => call[0]).sort((a, b) => a - b)).toEqual([9, 16]);
  });

  it('on: grava o estoque de 4 com a margem', async () => {
    const result = await syncFourGuestInventory(room, '2026-12-10', '2026-12-11', 'on');
    expect(result).toMatchObject({ placeIds: [9, 16], daysSynced: 2, daysChanged: 2 });
    expect(table.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ roomTypeId: 'sup', dateKey: '2026-12-10', hospedinUnits: 2, totalUnits: 1, manualOverrideUnits: null }),
        expect.objectContaining({ roomTypeId: 'sup', dateKey: '2026-12-11', hospedinUnits: 1, totalUnits: 0, manualOverrideUnits: null }),
      ],
    });
  });

  it('dry-run: mostra o que mudaria e não grava nada', async () => {
    table.findMany.mockResolvedValue([{ dateKey: '2026-12-10', totalUnits: 0, hospedinUnits: null, manualOverrideUnits: null }]);
    const result = await syncFourGuestInventory(room, '2026-12-10', '2026-12-11', 'dry-run');
    expect(result).toMatchObject({
      mode: 'dry-run',
      preview: [
        { date: '2026-12-10', before: 0, after: 1, hospedinUnits: 2, manual: null },
        { date: '2026-12-11', before: null, after: 0, hospedinUnits: 1, manual: null },
      ],
    });
    expect(table.createMany).not.toHaveBeenCalled();
    expect(table.upsert).not.toHaveBeenCalled();
    expect(table.updateMany).not.toHaveBeenCalled();
  });

  it('preserva o ajuste manual ao regravar', async () => {
    table.findMany.mockResolvedValue([{ dateKey: '2026-12-10', totalUnits: 0, hospedinUnits: 2, manualOverrideUnits: 0 }]);
    await syncFourGuestInventory(room, '2026-12-10', '2026-12-11', 'on');
    expect(table.upsert).not.toHaveBeenCalled(); // 12-10 não mudou (manual 0 já gravado); 12-11 é novo
    expect(table.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ dateKey: '2026-12-11' })] });
  });

  it('resposta vazia de um quarto é erro e nada é gravado', async () => {
    hospedin.getRoomAvailability.mockImplementation(async (placeId: number) =>
      placeId === 9 ? [] : [{ date: '2026-12-10', availability: 1 }],
    );
    const result = await syncFourGuestInventory(room, '2026-12-10', '2026-12-11', 'on');
    expect(result).toMatchObject({ error: expect.stringContaining('quarto 9') });
    expect(table.createMany).not.toHaveBeenCalled();
  });

  it('dry-run com teto 0: usa o total de quartos de 4 como teto hipotético, avisa e não grava', async () => {
    const result = await syncFourGuestInventory({ ...room, inventoryFor4Guests: 0 }, '2026-12-10', '2026-12-11', 'dry-run');
    expect(result).toMatchObject({
      capacityAssumed: true,
      preview: [{ date: '2026-12-10', after: 1, hospedinUnits: 2 }, { date: '2026-12-11', after: 0, hospedinUnits: 1 }],
    });
    expect(table.createMany).not.toHaveBeenCalled();
  });

  it('on com teto 0: pula e não consulta o Hospedin (venda para 4 segue fechada)', async () => {
    const result = await syncFourGuestInventory({ ...room, inventoryFor4Guests: 0 }, '2026-12-10', '2026-12-11', 'on');
    expect(result).toMatchObject({ skipped: expect.stringContaining('teto') });
    expect(hospedin.listRoomIds).not.toHaveBeenCalled();
    expect(table.createMany).not.toHaveBeenCalled();
  });

  it('teto 0 ou sem quarto de 4 no tipo: pula sem consultar disponibilidade', async () => {
    expect(await syncFourGuestInventory({ ...room, inventoryFor4Guests: 0 }, '2026-12-10', '2026-12-11', 'on')).toMatchObject({
      skipped: expect.stringContaining('teto'),
    });
    hospedin.listRoomIds.mockResolvedValue([1, 2]);
    expect(await syncFourGuestInventory(room, '2026-12-10', '2026-12-11', 'on')).toMatchObject({
      skipped: expect.stringContaining('nenhum quarto de 4'),
    });
    expect(hospedin.getRoomAvailability).not.toHaveBeenCalled();
  });
});
