import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { requireAdminAuth } from '@/lib/admin-auth';
import { assertDayKey, compareDayKey, eachDayKeyInclusive, prevDayKey } from '@/lib/day-key';
import { getEffectiveGuestCounts, normalizeChildrenAgesInput, requiresFourGuestInventory } from '@/lib/guest-capacity';
import { asNullableString } from '@/lib/requestValue';
import { getAutomaticInventory, HOSPEDIN_SAFETY_BUFFER } from '@/lib/inventory-policy';
import { bookingCountsAgainstFourGuestStock } from '@/lib/four-guest-stock';
import { occupyingBookingWhere } from '@/lib/booking-payment-window';

export async function POST(request: Request) {
    try {
        const auth = await requireAdminAuth();
        if (auth instanceof Response) return auth;

        const body = await request.json();
        const {
            roomTypeId, startDate, endDate, updates, date, totalUnits, inventoryType, daysOfWeek,
            confirmAboveAutomatic, resetManualOverride,
        } = body;
        const targetInventoryType = inventoryType === 'fourGuests' ? 'fourGuests' : 'standard';
        const coerceToYmd = (input: unknown, label: string): string => {
            const normalized = asNullableString(input);
            if (!normalized) {
                throw new Error(`${label} inválida`);
            }
            const value = normalized.includes('T') ? normalized.slice(0, 10) : normalized;
            assertDayKey(value, label);
            return value;
        };

        // --- CASO 1: ATUALIZAÇÃO EM LOTE (BULK) ---
        if (startDate && endDate && updates) {
            const rawValue = targetInventoryType === 'fourGuests' ? updates.fourGuestInventory : updates.inventory;
            const inventoryValue = parseInt(rawValue);
            const requestedUnits = Math.max(0, Number.isFinite(inventoryValue) ? inventoryValue : 0);
            const targetIds = roomTypeId === 'all'
                ? (await prisma.roomType.findMany()).map((r) => r.id)
                : [roomTypeId];

            const operations = [];
            let appliedLimit = false;

            for (const id of targetIds) {
                const startStr = coerceToYmd(startDate, 'startDate');
                const endStr = coerceToYmd(endDate, 'endDate');
                const start = new Date(`${startStr}T12:00:00Z`);
                const end = new Date(`${endStr}T12:00:00Z`);

                const roomType = await prisma.roomType.findUnique({ where: { id } });
                const capacityTotal = Number(roomType?.totalUnits ?? 1);
                const fourGuestCapacity = Math.max(0, Math.min(capacityTotal, Number(roomType?.inventoryFor4Guests ?? 0)));

                const activeBookings = await prisma.booking.findMany({
                    where: {
                        roomTypeId: id,
                        ...occupyingBookingWhere(),
                        checkIn: { lte: end },
                        checkOut: { gt: start },
                    },
                    select: {
                        checkIn: true,
                        checkOut: true,
                        adults: true,
                        childrenAges: true,
                        hospedinRegisteredAt: true,
                    },
                });
                const existingAdjustments = targetInventoryType === 'standard'
                    ? await prisma.inventoryAdjustment.findMany({
                        where: { roomTypeId: id, dateKey: { in: eachDayKeyInclusive(startStr, endStr) } },
                    })
                    : [];
                const adjustmentByDay = new Map(existingAdjustments.map((row) => [row.dateKey, row]));

                const bookingsCountByDay = new Map<string, number>();
                const bookingsFor4GuestsByDay = new Map<string, number>();
                for (const b of activeBookings) {
                    const bIn = b.checkIn.toISOString().split('T')[0];
                    const bOut = b.checkOut.toISOString().split('T')[0];
                    const usesFourGuestInventory = requiresFourGuestInventory(
                        getEffectiveGuestCounts({
                            adults: b.adults,
                            childrenAges: normalizeChildrenAgesInput(b.childrenAges),
                        }).effectiveGuests
                    );

                    const rangeStart = compareDayKey(bIn, startStr) < 0 ? startStr : bIn;
                    const endInclusive = prevDayKey(bOut);
                    const rangeEnd = compareDayKey(endInclusive, endStr) > 0 ? endStr : endInclusive;

                    if (compareDayKey(rangeStart, rangeEnd) <= 0) {
                        for (const dayKey of eachDayKeyInclusive(rangeStart, rangeEnd)) {
                            // Estoque padrão vem do Hospedin: reserva já lançada lá não conta de novo.
                            if (!b.hospedinRegisteredAt) bookingsCountByDay.set(dayKey, (bookingsCountByDay.get(dayKey) || 0) + 1);
                            // O ajuste manual de 4 hóspedes é um valor do site: toda reserva ativa desconta
                            // (four-guest-stock.ts), inclusive a já lançada.
                            if (usesFourGuestInventory) {
                                bookingsFor4GuestsByDay.set(dayKey, (bookingsFor4GuestsByDay.get(dayKey) || 0) + 1);
                            }
                        }
                    }
                }

                const selectedWeekdays = Array.isArray(daysOfWeek)
                    ? new Set(
                        daysOfWeek
                            .map((value: unknown) => Number(value))
                            .filter((value: number) => Number.isInteger(value) && value >= 0 && value <= 6)
                    )
                    : null;
                const targetDayKeys = selectedWeekdays && selectedWeekdays.size > 0
                    ? eachDayKeyInclusive(startStr, endStr).filter((dayKey) => selectedWeekdays.has(new Date(`${dayKey}T00:00:00Z`).getUTCDay()))
                    : eachDayKeyInclusive(startStr, endStr);

                const current = new Date(`${startStr}T12:00:00Z`);
                const last = new Date(`${endStr}T12:00:00Z`);

                while (current <= last) {
                    const dKey = current.toISOString().split('T')[0];
                    if (!targetDayKeys.includes(dKey)) {
                        current.setUTCDate(current.getUTCDate() + 1);
                        continue;
                    }
                    const bookingsCount = bookingsCountByDay.get(dKey) || 0;
                    const bookingsFor4Guests = bookingsFor4GuestsByDay.get(dKey) || 0;
                    const maxAvailable = targetInventoryType === 'fourGuests'
                        ? Math.max(0, fourGuestCapacity - bookingsFor4Guests)
                        : Math.max(0, capacityTotal - bookingsCount);
                    const safeAvailable = Math.max(0, Math.min(maxAvailable, requestedUnits));
                    const existingAdjustment = adjustmentByDay.get(dKey);
                    const automaticAvailable = existingAdjustment?.hospedinUnits === null || existingAdjustment?.hospedinUnits === undefined
                        ? maxAvailable
                        : Math.max(0, getAutomaticInventory(existingAdjustment.hospedinUnits, capacityTotal) - bookingsCount);
                    if (targetInventoryType === 'standard' && safeAvailable > automaticAvailable && !confirmAboveAutomatic) {
                        return NextResponse.json({
                            error: 'CONFIRM_ABOVE_AUTOMATIC',
                            message: 'O valor solicitado supera o inventário automático do Hospedin.',
                            date: dKey,
                            hospedinUnits: existingAdjustment?.hospedinUnits ?? null,
                            automaticAvailable,
                            requestedUnits: safeAvailable,
                            safetyBuffer: HOSPEDIN_SAFETY_BUFFER,
                        }, { status: 409 });
                    }
                    const storedUnits = targetInventoryType === 'fourGuests'
                        ? Math.max(0, Math.min(fourGuestCapacity, safeAvailable + bookingsFor4Guests))
                        : Math.max(0, Math.min(capacityTotal, safeAvailable + bookingsCount));
                    appliedLimit = appliedLimit || safeAvailable !== requestedUnits;

                    operations.push(
                        targetInventoryType === 'fourGuests'
                            ? prisma.fourGuestInventoryAdjustment.upsert({
                                where: { roomTypeId_dateKey: { roomTypeId: id, dateKey: dKey } },
                                update: { totalUnits: storedUnits, manualOverrideUnits: storedUnits, date: new Date(current) },
                                create: {
                                    roomTypeId: id,
                                    dateKey: dKey,
                                    date: new Date(current),
                                    totalUnits: storedUnits,
                                    manualOverrideUnits: storedUnits,
                                },
                            })
                            : prisma.inventoryAdjustment.upsert({
                                where: { roomTypeId_dateKey: { roomTypeId: id, dateKey: dKey } },
                                update: { totalUnits: storedUnits, manualOverrideUnits: storedUnits, date: new Date(current) },
                                create: {
                                    roomTypeId: id,
                                    dateKey: dKey,
                                    date: new Date(current),
                                    totalUnits: storedUnits,
                                    manualOverrideUnits: storedUnits,
                                },
                            })
                    );
                    current.setUTCDate(current.getUTCDate() + 1);
                }
            }
            await prisma.$transaction(operations);
            return NextResponse.json({ success: true, appliedLimit });
        }

        // --- CASO 2: ATUALIZAÇÃO INDIVIDUAL ---
        if (roomTypeId && date && totalUnits !== undefined) {
            const dKey = coerceToYmd(date, 'date');
            const isoDate = new Date(`${dKey}T12:00:00Z`);
            const roomType = await prisma.roomType.findUnique({ where: { id: roomTypeId } });
            const capacityTotal = Number(roomType?.totalUnits ?? 1);
            const fourGuestCapacity = Math.max(0, Math.min(capacityTotal, Number(roomType?.inventoryFor4Guests ?? 0)));

            const activeBookings = await prisma.booking.findMany({
                where: {
                    roomTypeId,
                    checkIn: { lt: new Date(`${dKey}T23:59:59Z`) },
                    checkOut: { gt: new Date(`${dKey}T00:00:00Z`) },
                    ...occupyingBookingWhere(),
                },
                select: {
                    adults: true,
                    childrenAges: true,
                    hospedinRegisteredAt: true,
                }
            });
            // Estoque padrão vem do Hospedin: reserva já lançada lá não conta de novo.
            const activeBookingsCount = activeBookings.filter((booking) => !booking.hospedinRegisteredAt).length;
            const fourGuestBookings = activeBookings.filter((booking) =>
                requiresFourGuestInventory(
                    getEffectiveGuestCounts({
                        adults: booking.adults,
                        childrenAges: normalizeChildrenAgesInput(booking.childrenAges),
                    }).effectiveGuests
                )
            );
            // O ajuste manual de 4 hóspedes é um valor do site: toda reserva ativa desconta (four-guest-stock.ts).
            const activeFourGuestBookingsCount = fourGuestBookings.length;

            const existingAdjustment = targetInventoryType === 'standard'
                ? await prisma.inventoryAdjustment.findUnique({
                    where: { roomTypeId_dateKey: { roomTypeId, dateKey: dKey } },
                })
                : null;

            if (targetInventoryType === 'fourGuests' && resetManualOverride) {
                // Volta ao automático: o valor do Hospedin (com a margem de segurança) e sem ajuste manual.
                const existingFourGuest = await prisma.fourGuestInventoryAdjustment.findUnique({
                    where: { roomTypeId_dateKey: { roomTypeId, dateKey: dKey } },
                });
                const automaticUnits = existingFourGuest?.hospedinUnits === null || existingFourGuest?.hospedinUnits === undefined
                    ? fourGuestCapacity
                    : getAutomaticInventory(existingFourGuest.hospedinUnits, fourGuestCapacity);
                const adjustment = await prisma.fourGuestInventoryAdjustment.upsert({
                    where: { roomTypeId_dateKey: { roomTypeId, dateKey: dKey } },
                    update: { totalUnits: automaticUnits, manualOverrideUnits: null, date: isoDate },
                    create: {
                        roomTypeId,
                        dateKey: dKey,
                        date: isoDate,
                        totalUnits: automaticUnits,
                        manualOverrideUnits: null,
                    },
                });
                // Depois de voltar ao automático o dia é do Hospedin (se já foi lido): reserva já lançada não conta.
                const countedAgainstAutomatic = fourGuestBookings.filter((booking) =>
                    bookingCountsAgainstFourGuestStock(booking, { hospedinUnits: existingFourGuest?.hospedinUnits, manualOverrideUnits: null })
                ).length;
                return NextResponse.json({ ...adjustment, automaticInventory: Math.max(0, automaticUnits - countedAgainstAutomatic) });
            }

            if (targetInventoryType === 'standard' && resetManualOverride) {
                const automaticUnits = existingAdjustment?.hospedinUnits === null || existingAdjustment?.hospedinUnits === undefined
                    ? capacityTotal
                    : getAutomaticInventory(existingAdjustment.hospedinUnits, capacityTotal);
                const adjustment = await prisma.inventoryAdjustment.upsert({
                    where: { roomTypeId_dateKey: { roomTypeId, dateKey: dKey } },
                    update: { totalUnits: automaticUnits, manualOverrideUnits: null, date: isoDate },
                    create: {
                        roomTypeId,
                        dateKey: dKey,
                        date: isoDate,
                        totalUnits: automaticUnits,
                        manualOverrideUnits: null,
                    },
                });
                return NextResponse.json({ ...adjustment, automaticInventory: Math.max(0, automaticUnits - activeBookingsCount) });
            }

            const requestedUnits = parseInt(totalUnits);
            const normalizedRequested = Number.isFinite(requestedUnits) ? requestedUnits : 0;
            const maxAvailable = targetInventoryType === 'fourGuests'
                ? Math.max(0, fourGuestCapacity - activeFourGuestBookingsCount)
                : Math.max(0, capacityTotal - activeBookingsCount);
            const safeAvailable = Math.max(0, Math.min(maxAvailable, normalizedRequested));
            const automaticAvailable = existingAdjustment?.hospedinUnits === null || existingAdjustment?.hospedinUnits === undefined
                ? maxAvailable
                : Math.max(0, getAutomaticInventory(existingAdjustment.hospedinUnits, capacityTotal) - activeBookingsCount);
            if (targetInventoryType === 'standard' && safeAvailable > automaticAvailable && !confirmAboveAutomatic) {
                return NextResponse.json({
                    error: 'CONFIRM_ABOVE_AUTOMATIC',
                    message: 'O valor solicitado supera o inventário automático do Hospedin.',
                    date: dKey,
                    hospedinUnits: existingAdjustment?.hospedinUnits ?? null,
                    automaticAvailable,
                    requestedUnits: safeAvailable,
                    safetyBuffer: HOSPEDIN_SAFETY_BUFFER,
                }, { status: 409 });
            }
            const storedUnits = targetInventoryType === 'fourGuests'
                ? Math.max(0, Math.min(fourGuestCapacity, safeAvailable + activeFourGuestBookingsCount))
                : Math.max(0, Math.min(capacityTotal, safeAvailable + activeBookingsCount));

            const adjustment = targetInventoryType === 'fourGuests'
                ? await prisma.fourGuestInventoryAdjustment.upsert({
                    where: { roomTypeId_dateKey: { roomTypeId, dateKey: dKey } },
                    update: { totalUnits: storedUnits, manualOverrideUnits: storedUnits, date: isoDate },
                    create: {
                        roomTypeId,
                        dateKey: dKey,
                        date: isoDate,
                        totalUnits: storedUnits,
                        manualOverrideUnits: storedUnits,
                    },
                })
                : await prisma.inventoryAdjustment.upsert({
                    where: { roomTypeId_dateKey: { roomTypeId, dateKey: dKey } },
                    update: { totalUnits: storedUnits, manualOverrideUnits: storedUnits, date: isoDate },
                    create: {
                        roomTypeId,
                        dateKey: dKey,
                        date: isoDate,
                        totalUnits: storedUnits,
                        manualOverrideUnits: storedUnits,
                    },
                });
            return NextResponse.json({ ...adjustment, appliedLimit: safeAvailable !== normalizedRequested });
        }

        return NextResponse.json({ error: 'Dados insuficientes' }, { status: 400 });
    } catch (error: any) {
        if (error instanceof Prisma.PrismaClientKnownRequestError) {
            console.error('PRISMA ERROR:', { code: error.code, meta: error.meta });
        } else {
            console.error('ERRO DETALHADO:', error);
        }
        return NextResponse.json(
            {
                error: 'Internal Server Error',
                details: error.message,
            },
            { status: 500 }
        );
    }
}
