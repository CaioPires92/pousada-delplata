import { hospedinV3, type HospedinAvailability } from '@/lib/hospedin';
import { clampInventory, getAutomaticInventory, getEffectiveInventory, normalizeSafetyMargin } from '@/lib/inventory-policy';
import prisma from '@/lib/prisma';

/**
 * Estoque de 4 hóspedes a partir do Hospedin.
 *
 * O Hospedin só informa as vagas livres por TIPO de quarto, sem dizer qual quarto. Os quartos que
 * recebem 4 pessoas são só alguns (HOSPEDIN_FOUR_GUEST_PLACE_IDS), então aqui se olha a
 * disponibilidade de cada um desses quartos e se conta quantos estão livres em cada noite.
 *
 * Roda dentro da sincronização de estoque (nunca na cotação do hóspede) e grava em
 * FourGuestInventoryAdjustment. A cotação continua lendo só o banco.
 *
 * Modo (HOSPEDIN_FOUR_GUEST_SYNC): `off` (padrão, não faz nada), `dry-run` (lê o Hospedin e o banco,
 * mostra o que mudaria e NÃO grava) e `on` (grava).
 */
export type FourGuestSyncMode = 'off' | 'dry-run' | 'on';

const WRITE_CONCURRENCY = 10;
const PREVIEW_LIMIT = 60;

export function getFourGuestSyncMode(): FourGuestSyncMode {
  const value = String(process.env.HOSPEDIN_FOUR_GUEST_SYNC || '').trim().toLowerCase();
  return value === 'on' || value === 'dry-run' ? value : 'off';
}

/** Ids das UHs que recebem 4 hóspedes (lista separada por vírgula). */
export function getFourGuestPlaceIds(): number[] {
  return String(process.env.HOSPEDIN_FOUR_GUEST_PLACE_IDS || '')
    .split(',')
    .map((value) => Number.parseInt(value.trim(), 10))
    .filter((value) => Number.isFinite(value) && value > 0);
}

/**
 * Quantas UHs estão livres em cada noite. Uma UH que não aparece numa noite conta como ocupada
 * (na dúvida, não vende).
 */
export function countFreeRoomsPerNight(perRoom: HospedinAvailability[][]): Map<string, number> {
  const free = new Map<string, number>();
  for (const nights of perRoom) {
    for (const night of nights) {
      if (!free.has(night.date)) free.set(night.date, 0);
      if (night.availability >= 1) free.set(night.date, (free.get(night.date) ?? 0) + 1);
    }
  }
  return free;
}

export type FourGuestExistingRow = {
  dateKey: string;
  totalUnits: number;
  hospedinUnits: number | null;
  manualOverrideUnits: number | null;
};

export type FourGuestPlannedRow = {
  dateKey: string;
  availableUnits: number;
  hospedinUnits: number;
  manualOverrideUnits: number | null;
  isNew: boolean;
};

/**
 * Decide o que gravar em cada noite. Mesma regra do estoque padrão: o valor que o Hospedin informa
 * entra com a margem de segurança, e um ajuste manual (`manualOverrideUnits`) vence o automático.
 * `capacity` é o teto de quartos de 4 do tipo (inventoryFor4Guests, limitado ao total de quartos).
 */
export function planFourGuestInventory(input: {
  freeByNight: Map<string, number>;
  existing: FourGuestExistingRow[];
  capacity: number;
  /** Margem de segurança do tipo (padrão 1). */
  margin?: number;
}) {
  const existingByDate = new Map(input.existing.map((row) => [row.dateKey, row]));
  const changed: FourGuestPlannedRow[] = [];
  const unchangedDateKeys: string[] = [];
  const manualOverrides: Array<{ date: string; hospedinUnits: number; automaticUnits: number; manualUnits: number }> = [];

  for (const [dateKey, freeRooms] of [...input.freeByNight.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const existing = existingByDate.get(dateKey);
    const hospedinUnits = clampInventory(freeRooms, input.capacity);
    const manualOverrideUnits = existing?.manualOverrideUnits ?? null;
    const automaticUnits = getAutomaticInventory(hospedinUnits, input.capacity, input.margin);
    const availableUnits = getEffectiveInventory({ hospedinUnits, manualOverrideUnits, capacity: input.capacity, margin: input.margin });

    if (manualOverrideUnits !== null && clampInventory(manualOverrideUnits, input.capacity) !== automaticUnits) {
      manualOverrides.push({
        date: dateKey,
        hospedinUnits,
        automaticUnits,
        manualUnits: clampInventory(manualOverrideUnits, input.capacity),
      });
    }

    const unchanged =
      existing !== undefined &&
      existing.hospedinUnits === hospedinUnits &&
      (existing.manualOverrideUnits ?? null) === manualOverrideUnits &&
      existing.totalUnits === availableUnits;
    if (unchanged) {
      unchangedDateKeys.push(dateKey);
      continue;
    }
    changed.push({ dateKey, availableUnits, hospedinUnits, manualOverrideUnits, isNew: existing === undefined });
  }

  return { changed, unchangedDateKeys, manualOverrides };
}

export type FourGuestSyncRoom = {
  id: string;
  name: string;
  totalUnits: number;
  externalId: string | null;
  inventoryFor4Guests: number | null;
  inventoryMargin?: number | null;
};

export type FourGuestSyncResult =
  | { mode: FourGuestSyncMode; skipped: string }
  | {
      mode: FourGuestSyncMode;
      placeIds: number[];
      daysSynced: number;
      daysChanged: number;
      manualOverrides: ReturnType<typeof planFourGuestInventory>['manualOverrides'];
      /** Só em dry-run: o teto do tipo estava em 0 e o ensaio usou o total de quartos de 4 como teto. */
      capacityAssumed?: boolean;
      /** Só em dry-run: o que mudaria, para conferir contra o painel do Hospedin. */
      preview?: Array<{ date: string; before: number | null; after: number; hospedinUnits: number; manual: number | null }>;
    }
  | { mode: FourGuestSyncMode; error: string };

async function inChunks<T>(items: T[], worker: (item: T) => Promise<unknown>) {
  for (let index = 0; index < items.length; index += WRITE_CONCURRENCY) {
    await Promise.all(items.slice(index, index + WRITE_CONCURRENCY).map(worker));
  }
}

export async function syncFourGuestInventory(
  room: FourGuestSyncRoom,
  beginDate: string,
  endDate: string,
  mode: FourGuestSyncMode = getFourGuestSyncMode(),
): Promise<FourGuestSyncResult> {
  if (mode === 'off') return { mode, skipped: 'desligado (HOSPEDIN_FOUR_GUEST_SYNC)' };

  try {
    const configured = getFourGuestPlaceIds();
    if (configured.length === 0) return { mode, skipped: 'HOSPEDIN_FOUR_GUEST_PLACE_IDS vazio' };

    const ceiling = Math.max(0, Math.min(Number(room.totalUnits || 0), Number(room.inventoryFor4Guests ?? 0)));
    // Teto 0 = venda para 4 fechada neste tipo. Gravando, nada a fazer; no ensaio (dry-run) dá para
    // conferir o resultado antes de abrir o teto, usando o total de quartos de 4 como teto hipotético.
    if (ceiling === 0 && mode !== 'dry-run') return { mode, skipped: `${room.name}: estoque de 4 hóspedes (teto) é 0` };

    const roomIdsOfType = await hospedinV3.listRoomIds(Number(room.externalId));
    const placeIds = roomIdsOfType.filter((id) => configured.includes(id));
    if (placeIds.length === 0) return { mode, skipped: `${room.name}: nenhum quarto de 4 neste tipo` };
    const capacityAssumed = ceiling === 0;
    const capacity = capacityAssumed ? Math.min(Number(room.totalUnits || 0), placeIds.length) : ceiling;

    const perRoom = await Promise.all(placeIds.map((placeId) => hospedinV3.getRoomAvailability(placeId, beginDate, endDate)));
    // Resposta vazia não é "tudo ocupado": é falha, e o estoque ficaria velho sem aviso.
    const emptyIndex = perRoom.findIndex((nights) => !Array.isArray(nights) || nights.length === 0);
    if (emptyIndex !== -1) {
      throw new Error(`O Hospedin não devolveu disponibilidade do quarto ${placeIds[emptyIndex]} (${beginDate} a ${endDate}).`);
    }
    const freeByNight = countFreeRoomsPerNight(perRoom);

    const dateKeys = [...freeByNight.keys()].sort();
    const existing = await prisma.fourGuestInventoryAdjustment.findMany({
      where: { roomTypeId: room.id, dateKey: { gte: dateKeys[0], lte: dateKeys[dateKeys.length - 1] } },
    });
    const plan = planFourGuestInventory({ freeByNight, existing, capacity, margin: normalizeSafetyMargin(room.inventoryMargin) });
    const existingByDate = new Map(existing.map((row) => [row.dateKey, row]));

    if (mode === 'dry-run') {
      return {
        mode,
        placeIds,
        daysSynced: dateKeys.length,
        daysChanged: plan.changed.length,
        manualOverrides: plan.manualOverrides,
        ...(capacityAssumed ? { capacityAssumed } : {}),
        preview: plan.changed.slice(0, PREVIEW_LIMIT).map((row) => ({
          date: row.dateKey,
          before: existingByDate.get(row.dateKey)?.totalUnits ?? null,
          after: row.availableUnits,
          hospedinUnits: row.hospedinUnits,
          manual: row.manualOverrideUnits,
        })),
      };
    }

    const syncedAt = new Date();
    const data = (row: FourGuestPlannedRow) => ({
      totalUnits: row.availableUnits,
      hospedinUnits: row.hospedinUnits,
      manualOverrideUnits: row.manualOverrideUnits,
      hospedinSyncedAt: syncedAt,
      date: new Date(`${row.dateKey}T00:00:00Z`),
    });
    const upsertRow = (row: FourGuestPlannedRow) =>
      prisma.fourGuestInventoryAdjustment.upsert({
        where: { roomTypeId_dateKey: { roomTypeId: room.id, dateKey: row.dateKey } },
        update: data(row),
        create: { roomTypeId: room.id, dateKey: row.dateKey, ...data(row) },
      });

    const newRows = plan.changed.filter((row) => row.isNew);
    if (newRows.length > 0) {
      try {
        await prisma.fourGuestInventoryAdjustment.createMany({
          data: newRows.map((row) => ({ roomTypeId: room.id, dateKey: row.dateKey, ...data(row) })),
        });
      } catch {
        // Outra sincronização gravou esses dias ao mesmo tempo (unicidade): regrava um a um.
        await inChunks(newRows, upsertRow);
      }
    }
    await inChunks(plan.changed.filter((row) => !row.isNew), upsertRow);
    if (plan.unchangedDateKeys.length > 0) {
      await prisma.fourGuestInventoryAdjustment.updateMany({
        where: { roomTypeId: room.id, dateKey: { in: plan.unchangedDateKeys } },
        data: { hospedinSyncedAt: syncedAt },
      });
    }

    return {
      mode,
      placeIds,
      daysSynced: dateKeys.length,
      daysChanged: plan.changed.length,
      manualOverrides: plan.manualOverrides,
    };
  } catch (error) {
    return { mode, error: error instanceof Error ? error.message : 'Erro desconhecido' };
  }
}
