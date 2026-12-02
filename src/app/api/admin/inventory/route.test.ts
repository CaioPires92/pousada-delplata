import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';
import prisma from '@/lib/prisma';

vi.mock('@/lib/admin-auth', () => ({
    requireAdminAuth: vi.fn(async () => ({ adminId: 'admin-1', email: 'admin@x.com', role: 'admin' })),
}));

vi.mock('@/lib/prisma', () => ({
    default: {
        roomType: {
            findMany: vi.fn(),
            findUnique: vi.fn(),
        },
        booking: {
            findMany: vi.fn(),
            count: vi.fn(),
        },
        inventoryAdjustment: {
            findMany: vi.fn(),
            findUnique: vi.fn(),
            upsert: vi.fn(),
        },
        fourGuestInventoryAdjustment: {
            findUnique: vi.fn(),
            upsert: vi.fn(),
        },
        $transaction: vi.fn(),
    },
}));

describe('Admin Inventory API - day key safety', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (prisma.roomType.findUnique as any).mockResolvedValue({ id: 'room-1', totalUnits: 8, inventoryFor4Guests: 2 });
        (prisma.booking.findMany as any).mockResolvedValue([]);
        (prisma.booking.count as any).mockResolvedValue(0);
        (prisma.inventoryAdjustment.findMany as any).mockResolvedValue([]);
        (prisma.inventoryAdjustment.findUnique as any).mockResolvedValue(null);
        (prisma.inventoryAdjustment.upsert as any).mockResolvedValue({
            roomTypeId: 'room-1',
            dateKey: '2026-02-10',
            totalUnits: 3,
        });
    });

    it('keeps exact dateKey when saving 2026-02-10 (no shift to previous day)', async () => {
        const req = new Request('http://localhost/api/admin/inventory', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                roomTypeId: 'room-1',
                date: ' 2026-02-10 ',
                totalUnits: 3,
            }),
        });

        const res = await POST(req);
        expect(res.status).toBe(200);

        expect(prisma.inventoryAdjustment.upsert).toHaveBeenCalledTimes(1);
        const upsertArgs = (prisma.inventoryAdjustment.upsert as any).mock.calls[0][0];
        expect(upsertArgs.where.roomTypeId_dateKey.dateKey).toBe('2026-02-10');
        expect(upsertArgs.update.date.toISOString()).toBe('2026-02-10T12:00:00.000Z');
        expect(upsertArgs.create.dateKey).toBe('2026-02-10');
    });

    it('accepts ISO datetime and still stores the same calendar day key', async () => {
        const req = new Request('http://localhost/api/admin/inventory', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                roomTypeId: 'room-1',
                date: '2026-02-10T15:45:00.000Z',
                totalUnits: 4,
            }),
        });

        const res = await POST(req);
        expect(res.status).toBe(200);

        const upsertArgs = (prisma.inventoryAdjustment.upsert as any).mock.calls[0][0];
        expect(upsertArgs.where.roomTypeId_dateKey.dateKey).toBe('2026-02-10');
        expect(upsertArgs.create.date.toISOString()).toBe('2026-02-10T12:00:00.000Z');
    });
    it('caps manual available by physical capacity minus existing bookings', async () => {
        (prisma.booking.findMany as any).mockResolvedValue([
            {
                adults: 2,
                childrenAges: null,
            },
        ]);

        const req = new Request('http://localhost/api/admin/inventory', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                roomTypeId: 'room-1',
                date: '2026-02-10',
                totalUnits: 8,
            }),
        });

        const res = await POST(req);
        expect(res.status).toBe(200);

        const payload = await res.json();
        expect(payload.appliedLimit).toBe(true);

        const upsertArgs = (prisma.inventoryAdjustment.upsert as any).mock.calls[0][0];
        expect(upsertArgs.create.totalUnits).toBe(8);
    });

    it('supports bulk quadruplo inventory with weekday filter', async () => {
        (prisma.fourGuestInventoryAdjustment.upsert as any).mockResolvedValue({
            roomTypeId: 'room-1',
            dateKey: '2026-02-11',
            totalUnits: 2,
        });

        const req = new Request('http://localhost/api/admin/inventory', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                roomTypeId: 'room-1',
                startDate: '2026-02-10',
                endDate: '2026-02-12',
                inventoryType: 'fourGuests',
                daysOfWeek: [3],
                updates: {
                    fourGuestInventory: 1,
                },
            }),
        });

        const res = await POST(req);
        expect(res.status).toBe(200);

        expect(prisma.fourGuestInventoryAdjustment.upsert).toHaveBeenCalledTimes(1);
        const upsertArgs = (prisma.fourGuestInventoryAdjustment.upsert as any).mock.calls[0][0];
        expect(upsertArgs.where.roomTypeId_dateKey.dateKey).toBe('2026-02-11');
    });

    it('requires confirmation before exceeding automatic Hospedin inventory', async () => {
        (prisma.inventoryAdjustment.findUnique as any).mockResolvedValue({
            roomTypeId: 'room-1',
            dateKey: '2026-02-10',
            hospedinUnits: 2,
            manualOverrideUnits: null,
            totalUnits: 1,
        });

        const req = new Request('http://localhost/api/admin/inventory', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ roomTypeId: 'room-1', date: '2026-02-10', totalUnits: 2 }),
        });

        const res = await POST(req);
        expect(res.status).toBe(409);
        await expect(res.json()).resolves.toMatchObject({
            error: 'CONFIRM_ABOVE_AUTOMATIC',
            hospedinUnits: 2,
            automaticAvailable: 1,
            safetyBuffer: 1,
        });
        expect(prisma.inventoryAdjustment.upsert).not.toHaveBeenCalled();
    });

    it('removes manual override and restores automatic inventory', async () => {
        (prisma.inventoryAdjustment.findUnique as any).mockResolvedValue({
            roomTypeId: 'room-1',
            dateKey: '2026-02-10',
            hospedinUnits: 3,
            manualOverrideUnits: 3,
            totalUnits: 3,
        });

        const req = new Request('http://localhost/api/admin/inventory', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                roomTypeId: 'room-1',
                date: '2026-02-10',
                totalUnits: 0,
                resetManualOverride: true,
            }),
        });

        const res = await POST(req);
        expect(res.status).toBe(200);
        expect(prisma.inventoryAdjustment.upsert).toHaveBeenCalledWith(expect.objectContaining({
            update: expect.objectContaining({ totalUnits: 2, manualOverrideUnits: null }),
        }));
    });

    describe('estoque de 4 hóspedes (manual x automático)', () => {
        const post = (body: object) => POST(new Request('http://localhost/api/admin/inventory', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ roomTypeId: 'room-1', inventoryType: 'fourGuests', ...body }),
        }));

        beforeEach(() => {
            (prisma.fourGuestInventoryAdjustment.findUnique as any).mockResolvedValue(null);
            (prisma.fourGuestInventoryAdjustment.upsert as any).mockResolvedValue({ roomTypeId: 'room-1', dateKey: '2026-02-10', totalUnits: 1 });
        });

        it('ajuste manual de um dia grava manualOverrideUnits, para a sincronização não apagar', async () => {
            const res = await post({ date: '2026-02-10', totalUnits: 1 });
            expect(res.status).toBe(200);
            const args = (prisma.fourGuestInventoryAdjustment.upsert as any).mock.calls[0][0];
            expect(args.update).toMatchObject({ totalUnits: 1, manualOverrideUnits: 1 });
            expect(args.create).toMatchObject({ totalUnits: 1, manualOverrideUnits: 1 });
        });

        it('ajuste manual em lote grava manualOverrideUnits', async () => {
            const res = await post({ startDate: '2026-02-10', endDate: '2026-02-10', updates: { fourGuestInventory: 0 } });
            expect(res.status).toBe(200);
            const args = (prisma.fourGuestInventoryAdjustment.upsert as any).mock.calls[0][0];
            expect(args.update).toMatchObject({ totalUnits: 0, manualOverrideUnits: 0 });
        });

        it('voltar ao automático limpa o manual e usa o valor do Hospedin com a margem', async () => {
            (prisma.fourGuestInventoryAdjustment.findUnique as any).mockResolvedValue({
                roomTypeId: 'room-1', dateKey: '2026-02-10', hospedinUnits: 2, manualOverrideUnits: 0, totalUnits: 0,
            });
            const res = await post({ date: '2026-02-10', totalUnits: 0, resetManualOverride: true });
            expect(res.status).toBe(200);
            expect(prisma.fourGuestInventoryAdjustment.upsert).toHaveBeenCalledWith(expect.objectContaining({
                update: expect.objectContaining({ totalUnits: 1, manualOverrideUnits: null }),
            }));
            expect(prisma.inventoryAdjustment.upsert).not.toHaveBeenCalled();
        });

        it('voltar ao automático sem leitura do Hospedin volta ao teto de quartos de 4', async () => {
            const res = await post({ date: '2026-02-10', totalUnits: 0, resetManualOverride: true });
            expect(res.status).toBe(200);
            expect(prisma.fourGuestInventoryAdjustment.upsert).toHaveBeenCalledWith(expect.objectContaining({
                update: expect.objectContaining({ totalUnits: 2, manualOverrideUnits: null }),
            }));
        });
    });
});
