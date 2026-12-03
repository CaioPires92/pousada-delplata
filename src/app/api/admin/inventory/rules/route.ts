import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAdminAuth } from '@/lib/admin-auth';
import { normalizeSafetyMargin } from '@/lib/inventory-policy';
import { reapplyInventoryRules, resolveInventoryRules } from '@/lib/inventory-rules';

function todayKey() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
}

/**
 * Teto de 4 pessoas e margem de segurança de um tipo de quarto (painel do mapa).
 * Salva a regra e recalcula o estoque dos dias de hoje em diante que seguem o Hospedin;
 * ajustes manuais ficam como estão. Teto maior só passa a valer depois de sincronizar o Hospedin.
 */
export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAdminAuth();
    if (auth instanceof Response) return auth;

    const body = await request.json();
    const roomTypeId = typeof body?.roomTypeId === 'string' ? body.roomTypeId : '';
    if (!roomTypeId) return NextResponse.json({ error: 'Acomodação não informada.' }, { status: 400 });

    const room = await prisma.roomType.findUnique({ where: { id: roomTypeId } });
    if (!room) return NextResponse.json({ error: 'Acomodação não encontrada.' }, { status: 404 });

    const totalUnits = Number(room.totalUnits);
    const current = {
      inventoryFor4Guests: Math.max(0, Math.min(totalUnits, Number(room.inventoryFor4Guests ?? 0))),
      inventoryMargin: normalizeSafetyMargin(room.inventoryMargin),
    };
    const resolved = resolveInventoryRules(
      current,
      { inventoryFor4Guests: body.inventoryFor4Guests, inventoryMargin: body.inventoryMargin },
      totalUnits,
    );
    if ('error' in resolved) return NextResponse.json({ error: resolved.error }, { status: 400 });
    const { rules } = resolved;

    await prisma.roomType.update({ where: { id: roomTypeId }, data: rules });

    let recalculated: { standardDays: number; fourGuestDays: number };
    try {
      recalculated = await reapplyInventoryRules({ roomTypeId, totalUnits, rules, fromDateKey: todayKey() });
    } catch (error) {
      console.error('[Admin Inventory Rules] recálculo falhou:', error);
      return NextResponse.json(
        { error: 'As regras foram salvas, mas o recálculo dos dias falhou. Rode "Sincronizar Hospedin" para corrigir.', ...rules },
        { status: 500 },
      );
    }

    return NextResponse.json({
      roomTypeId,
      ...rules,
      ...recalculated,
      needsSync: rules.inventoryFor4Guests > current.inventoryFor4Guests,
    });
  } catch (error) {
    console.error('[Admin Inventory Rules] Error:', error);
    return NextResponse.json({ error: 'Erro ao salvar as regras de estoque.' }, { status: 500 });
  }
}
