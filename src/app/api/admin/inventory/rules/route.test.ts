import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { PUT } from './route';

vi.mock('@/lib/admin-auth', () => ({
  requireAdminAuth: vi.fn(async () => ({ adminId: 'admin-1', email: 'admin@x.com', role: 'admin' })),
}));

vi.mock('@/lib/prisma', () => ({
  default: {
    roomType: { findUnique: vi.fn(), update: vi.fn() },
    inventoryAdjustment: { updateMany: vi.fn() },
    fourGuestInventoryAdjustment: { updateMany: vi.fn() },
  },
}));

const call = (body: unknown) =>
  PUT(new NextRequest('http://localhost/api/admin/inventory/rules', { method: 'PUT', body: JSON.stringify(body) }));

describe('PUT /api/admin/inventory/rules', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (prisma.roomType.findUnique as any).mockResolvedValue({ id: 'sup', totalUnits: 6, inventoryFor4Guests: 2, inventoryMargin: 1 });
    (prisma.roomType.update as any).mockResolvedValue({});
    (prisma.inventoryAdjustment.updateMany as any).mockResolvedValue({ count: 1 });
    (prisma.fourGuestInventoryAdjustment.updateMany as any).mockResolvedValue({ count: 0 });
  });

  it('salva a margem, recalcula e não pede sincronização', async () => {
    const res = await call({ roomTypeId: 'sup', inventoryMargin: 2 });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(prisma.roomType.update).toHaveBeenCalledWith({ where: { id: 'sup' }, data: { inventoryFor4Guests: 2, inventoryMargin: 2 } });
    expect(body).toMatchObject({ inventoryMargin: 2, inventoryFor4Guests: 2, standardDays: 7, needsSync: false });
  });

  it('aumentar o teto avisa que falta sincronizar; diminuir não', async () => {
    expect((await (await call({ roomTypeId: 'sup', inventoryFor4Guests: 3 })).json()).needsSync).toBe(true);
    expect((await (await call({ roomTypeId: 'sup', inventoryFor4Guests: 1 })).json()).needsSync).toBe(false);
  });

  it('recusa valores inválidos sem gravar nada', async () => {
    const res = await call({ roomTypeId: 'sup', inventoryMargin: 9 });
    expect(res.status).toBe(400);
    expect(prisma.roomType.update).not.toHaveBeenCalled();
  });

  it('acomodação inexistente é 404', async () => {
    (prisma.roomType.findUnique as any).mockResolvedValue(null);
    expect((await call({ roomTypeId: 'x', inventoryMargin: 1 })).status).toBe(404);
  });
});
