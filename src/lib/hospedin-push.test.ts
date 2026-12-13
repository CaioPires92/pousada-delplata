import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import prisma from '@/lib/prisma';
import { HospedinApiError, hospedinV3 } from '@/lib/hospedin';
import { sendDifficultyAlertEmail } from '@/lib/email';
import { syncHospedinAvailability } from '@/lib/hospedin-sync';
import {
  buildHospedinBookingInput,
  cancelBookingInHospedin,
  getHospedinPushConfig,
  mapPaymentMethod,
  pushBookingToHospedin,
  reconcileBookingsWithHospedin,
} from './hospedin-push';

vi.mock('next/server', () => ({ after: vi.fn() }));

vi.mock('@/lib/prisma', () => ({
  default: {
    booking: { findUnique: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
  },
}));

vi.mock('@/lib/hospedin', async () => {
  const actual = await vi.importActual<typeof import('@/lib/hospedin')>('@/lib/hospedin');
  return {
    HospedinApiError: actual.HospedinApiError,
    isHospedinV3Configured: () => true,
    hospedinV3: {
      getAccountSettings: vi.fn(),
      listRoomIds: vi.fn(),
      isRoomFree: vi.fn(),
      createGuest: vi.fn(),
      createBooking: vi.fn(),
      cancelBooking: vi.fn(),
      addPayment: vi.fn(),
    },
  };
});

vi.mock('@/lib/hospedin-sync', () => ({ syncHospedinAvailability: vi.fn() }));

vi.mock('@/lib/email', () => ({ sendDifficultyAlertEmail: vi.fn() }));

const config = { since: new Date('2026-11-20T00:00:00Z'), saleChannelId: 222289, fourGuestPlaceIds: [] as number[] };

function makeBooking(overrides: Record<string, unknown> = {}) {
  return {
    id: 'abcdef12-0000-0000-0000-000000000000',
    status: 'CONFIRMED',
    createdAt: new Date('2026-11-21T10:00:00Z'),
    checkIn: new Date('2099-12-24T00:00:00Z'),
    checkOut: new Date('2099-12-27T00:00:00Z'),
    adults: 2,
    childrenAges: '[4,8]',
    pets: 1,
    totalPrice: 1500,
    appliedCouponCode: null,
    hospedinReservationId: null,
    hospedinRegisteredAt: null,
    guest: { name: 'Maria Teste', email: 'Maria@Example.com', phone: '11999990000' },
    roomType: { id: 'room-1', name: 'Chalé', externalId: '49047' },
    payment: { amount: 750, remainingAmount: 750, method: 'pix', provider: 'mercadopago', status: 'APPROVED' },
    ...overrides,
  };
}

describe('hospedin push (API v3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('HOSPEDIN_SYNC_ENABLED', 'true');
    (prisma.booking.updateMany as any).mockResolvedValue({ count: 1 });
    (prisma.booking.update as any).mockResolvedValue({});
    (hospedinV3.getAccountSettings as any).mockResolvedValue({
      pricing_field: 'total_daily_cents',
      default_account_transaction_id: 2079,
      default_reservation_transaction_category: 22412,
    });
    (hospedinV3.listRoomIds as any).mockResolvedValue([20205, 20204]);
    (hospedinV3.isRoomFree as any).mockImplementation(async (placeId: number) => placeId === 20204);
    (hospedinV3.createGuest as any).mockResolvedValue(55);
    (hospedinV3.createBooking as any).mockResolvedValue({ id: 'r_9001', units: [{ unit_id: 9001, place_id: 20204, place_type_id: 49047 }] });
    (hospedinV3.addPayment as any).mockResolvedValue('p_1');
    (hospedinV3.cancelBooking as any).mockResolvedValue(undefined);
  });

  afterEach(() => vi.unstubAllEnvs());

  it('stays off unless enabled with a cutoff date and a sales channel', () => {
    vi.stubEnv('HOSPEDIN_PUSH_ENABLED', 'true');
    vi.stubEnv('HOSPEDIN_PUSH_SINCE', '');
    vi.stubEnv('HOSPEDIN_SITE_SALE_CHANNEL_ID', '222289');
    expect(getHospedinPushConfig()).toBeNull();

    vi.stubEnv('HOSPEDIN_PUSH_SINCE', '2026-11-20');
    vi.stubEnv('HOSPEDIN_FOUR_GUEST_PLACE_IDS', '20205, 20176');
    expect(getHospedinPushConfig()).toEqual({ since: new Date('2026-11-20'), saleChannelId: 222289, fourGuestPlaceIds: [20205, 20176] });

    vi.stubEnv('HOSPEDIN_PUSH_ENABLED', 'false');
    expect(getHospedinPushConfig()).toBeNull();
  });

  it('maps guests and sends only the price field the account uses', () => {
    const input = buildHospedinBookingInput(makeBooking() as any, {
      saleChannelId: 222289, guestId: 55, placeId: 20204, pricingField: 'total_daily_cents',
    });
    expect(input).toMatchObject({
      check_in: '2099-12-24',
      check_out: '2099-12-27',
      sale_channel_id: 222289,
      guest_id: 55,
      units: [{ place_id: 20204, status: 'reservation', adults: 2, children: 1, children_ages: [8], exempt: 1, total_daily_cents: 150000 }],
    });
    expect(input.units[0]).not.toHaveProperty('daily_cents');
    expect(input.note).toContain('RESERVA FEITA PELO SITE');
    expect(input.note).toContain('Código no site: ABCDEF12');
    expect(input.note).toContain('Quarto reservado: Chalé');
    expect(input.note).toContain('24/12/2099 a 27/12/2099 (3 noites)');
    expect(input.note).toContain('Telefone: 11999990000');
    expect(input.note).toContain('idades: 4, 8');
    expect(input.note).toContain('Pets: 1');
    expect(input.note).toContain('SALDO A RECEBER');

    const daily = buildHospedinBookingInput(makeBooking() as any, { saleChannelId: 1, guestId: 1, placeId: 1, pricingField: 'daily_cents' });
    expect(daily.units[0]).toMatchObject({ daily_cents: 50000 });
    expect(daily.units[0]).not.toHaveProperty('total_daily_cents');
  });

  it('maps site payment methods to Hospedin ones', () => {
    expect(mapPaymentMethod('pix')).toBe('pix');
    expect(mapPaymentMethod('debit_card')).toBe('debit_card');
    expect(mapPaymentMethod('master')).toBe('credit_card');
    expect(mapPaymentMethod(null)).toBe('credit_card');
  });

  it('picks a free room, creates guest + booking + payment, stores the id and resyncs', async () => {
    (prisma.booking.findUnique as any).mockResolvedValue(makeBooking());

    const result = await pushBookingToHospedin('b1', config);

    expect(result).toEqual({ status: 'pushed', hospedinReservationId: 'r_9001' });
    expect(hospedinV3.listRoomIds).toHaveBeenCalledWith(49047);
    expect(hospedinV3.createGuest).toHaveBeenCalledWith({
      name: 'SITE - Maria Teste', email: 'maria@example.com', contact_attributes: { ddi: 'BR', phone: '11999990000' },
    });
    expect((hospedinV3.createBooking as any).mock.calls[0][0].units[0].place_id).toBe(20204);
    expect(prisma.booking.update).toHaveBeenCalledWith({
      where: { id: expect.any(String) },
      data: { hospedinReservationId: 'r_9001', hospedinRegisteredAt: expect.any(Date), hospedinPushFailedAt: null, hospedinPushAlertedAt: null },
    });
    expect(hospedinV3.addPayment).toHaveBeenCalledWith('r_9001', expect.objectContaining({
      payment_method: 'pix', account_transaction_id: 2079, transaction_category_id: 22412, price_cents: 75000, status: true,
      // A API recusa qualquer formato com hora: só AAAA-MM-DD.
      transaction_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    }));
    expect(syncHospedinAvailability).toHaveBeenCalledWith({ roomTypeId: 'room-1', beginDate: '2099-12-24', endDate: '2099-12-27' });
  });

  it('returning guest whose CPF is already in Hospedin: creates the site guest without CPF and still pushes', async () => {
    (prisma.booking.findUnique as any).mockResolvedValue(makeBooking({ guest: { name: 'Maria Teste', email: 'maria@example.com', phone: '11999990000', cpfCnpj: '12345678909' } }));
    (hospedinV3.createGuest as any)
      .mockRejectedValueOnce(new HospedinApiError('Hospedin v3 POST guests: 422', 422,
        '{"errors":[{"status":"422","title":"Invalid guest","detail":"CPF já está cadastrado"}]}'))
      .mockResolvedValueOnce(56);

    const result = await pushBookingToHospedin('b1', config);

    expect(result).toEqual({ status: 'pushed', hospedinReservationId: 'r_9001' });
    expect((hospedinV3.createGuest as any).mock.calls[0][0].ssn).toBe('123.456.789-09');
    expect((hospedinV3.createGuest as any).mock.calls[1][0]).toEqual({
      name: 'SITE - Maria Teste', email: 'maria@example.com', contact_attributes: { ddi: 'BR', phone: '11999990000' },
      note: 'CPF 123.456.789-09 (já cadastrado no Hospedin em outro hóspede)',
    });
    expect((hospedinV3.createBooking as any).mock.calls[0][0].guest_id).toBe(56);
  });

  it('other guest errors still fail the push', async () => {
    (prisma.booking.findUnique as any).mockResolvedValue(makeBooking({ guest: { name: 'Maria Teste', email: 'maria@example.com', phone: '11999990000', cpfCnpj: '12345678909' } }));
    (hospedinV3.createGuest as any).mockRejectedValueOnce(new HospedinApiError('Hospedin v3 POST guests: 422', 422, '{"errors":[{"detail":"Nome inválido"}]}'));

    const result = await pushBookingToHospedin('b1', config);

    expect(result.status).toBe('failed');
    expect(hospedinV3.createGuest).toHaveBeenCalledTimes(1);
    expect(hospedinV3.createBooking).not.toHaveBeenCalled();
  });

  it('only looks for rooms of the booked type, even for 4-guest rooms of another type', async () => {
    (prisma.booking.findUnique as any).mockResolvedValue(makeBooking({ adults: 4, childrenAges: '[]' }));
    (hospedinV3.isRoomFree as any).mockResolvedValue(true);
    // 20181 (Térreo 6) recebe 4, mas a reserva é de Chalé: nunca pode ir para lá.
    await pushBookingToHospedin('b1', { ...config, fourGuestPlaceIds: [20181] });
    expect(hospedinV3.listRoomIds).toHaveBeenCalledWith(49047);
    expect((hospedinV3.isRoomFree as any).mock.calls.map((call: any[]) => call[0])).not.toContain(20181);
    expect((hospedinV3.createBooking as any).mock.calls[0][0].units[0].place_id).toBe(20205);
  });

  it('keeps the booking and alerts the team when Hospedin uses another room type', async () => {
    (prisma.booking.findUnique as any).mockResolvedValue(makeBooking());
    (hospedinV3.createBooking as any).mockResolvedValue({ id: 'r_bad', units: [{ unit_id: 1, place_id: 20181, place_type_id: 3020 }] });

    const result = await pushBookingToHospedin('b1', config);

    // O quarto segurado vale mais que um cancelamento: fica, e a equipe move no mapa.
    expect(result).toEqual({ status: 'pushed', hospedinReservationId: 'r_bad' });
    expect(hospedinV3.cancelBooking).not.toHaveBeenCalled();
    expect(prisma.booking.update).toHaveBeenCalledWith({
      where: { id: expect.any(String) },
      data: { hospedinReservationId: 'r_bad', hospedinRegisteredAt: expect.any(Date), hospedinPushFailedAt: null, hospedinPushAlertedAt: null },
    });
    expect(sendDifficultyAlertEmail).toHaveBeenCalledWith(expect.objectContaining({
      step: 'Reserva criada no Hospedin em outro tipo de quarto',
      bookingId: 'abcdef12-0000-0000-0000-000000000000',
    }));
  });

  it('tries the 4-guest rooms first for 4-guest bookings', async () => {
    (prisma.booking.findUnique as any).mockResolvedValue(makeBooking({ adults: 4, childrenAges: '[]' }));
    (hospedinV3.isRoomFree as any).mockResolvedValue(true);
    await pushBookingToHospedin('b1', { ...config, fourGuestPlaceIds: [20204] });
    expect((hospedinV3.isRoomFree as any).mock.calls[0][0]).toBe(20204);
    expect((hospedinV3.createBooking as any).mock.calls[0][0].units[0].place_id).toBe(20204);
  });

  it('fails and releases the lock when no room is free (overbooking to check by hand)', async () => {
    (prisma.booking.findUnique as any).mockResolvedValue(makeBooking());
    (hospedinV3.isRoomFree as any).mockResolvedValue(false);

    expect(await pushBookingToHospedin('b1', config)).toEqual({ status: 'failed', error: 'no_free_room_in_hospedin' });
    expect(hospedinV3.createBooking).not.toHaveBeenCalled();
    expect(prisma.booking.updateMany).toHaveBeenLastCalledWith({
      where: { id: expect.any(String), hospedinReservationId: { startsWith: 'pending:' } },
      data: { hospedinReservationId: null },
    });
  });

  it('keeps the booking registered when only the payment entry fails', async () => {
    (prisma.booking.findUnique as any).mockResolvedValue(makeBooking());
    (hospedinV3.addPayment as any).mockRejectedValue(new Error('422'));
    expect(await pushBookingToHospedin('b1', config)).toEqual({ status: 'pushed', hospedinReservationId: 'r_9001' });
  });

  it('does not post a payment that is not approved', async () => {
    (prisma.booking.findUnique as any).mockResolvedValue(makeBooking({ payment: null }));
    await pushBookingToHospedin('b1', config);
    expect(hospedinV3.addPayment).not.toHaveBeenCalled();
  });

  it('does not push bookings created before the cutoff (already typed in by hand)', async () => {
    (prisma.booking.findUnique as any).mockResolvedValue(makeBooking({ createdAt: new Date('2026-11-01T00:00:00Z') }));
    expect(await pushBookingToHospedin('b1', config)).toEqual({ status: 'skipped', reason: 'before_cutoff' });
    expect(hospedinV3.createBooking).not.toHaveBeenCalled();
  });

  it('does not push twice when another run holds the lock', async () => {
    (prisma.booking.findUnique as any).mockResolvedValue(makeBooking());
    (prisma.booking.updateMany as any).mockResolvedValue({ count: 0 });
    expect(await pushBookingToHospedin('b1', config)).toEqual({ status: 'skipped', reason: 'already_sent' });
    expect(hospedinV3.listRoomIds).not.toHaveBeenCalled();
  });

  it('skips pending, already-sent and in-flight bookings', async () => {
    (prisma.booking.findUnique as any).mockResolvedValueOnce(makeBooking({ status: 'PENDING' }));
    expect(await pushBookingToHospedin('b1', config)).toEqual({ status: 'skipped', reason: 'not_confirmed' });
    (prisma.booking.findUnique as any).mockResolvedValueOnce(makeBooking({ hospedinRegisteredAt: new Date() }));
    expect(await pushBookingToHospedin('b1', config)).toEqual({ status: 'skipped', reason: 'already_sent' });
    (prisma.booking.findUnique as any).mockResolvedValueOnce(makeBooking({ hospedinReservationId: 'pending:x' }));
    expect(await pushBookingToHospedin('b1', config)).toEqual({ status: 'skipped', reason: 'already_sent' });
    expect(hospedinV3.createBooking).not.toHaveBeenCalled();
  });

  it('creates a new reservation when one cancelled in Hospedin is confirmed again on the site', async () => {
    (prisma.booking.findUnique as any).mockResolvedValue(makeBooking({ hospedinReservationId: 'r_old' }));
    expect(await pushBookingToHospedin('b1', config)).toEqual({ status: 'pushed', hospedinReservationId: 'r_9001' });
    expect(prisma.booking.updateMany).toHaveBeenCalledWith({
      where: { id: expect.any(String), hospedinReservationId: 'r_old', hospedinRegisteredAt: null },
      data: { hospedinReservationId: expect.stringMatching(/^pending:/) },
    });
  });

  it('cancels in Hospedin and clears hospedinRegisteredAt (keeps the id)', async () => {
    (prisma.booking.findUnique as any).mockResolvedValue(
      makeBooking({ status: 'CANCELLED', hospedinReservationId: 'r_9001', hospedinRegisteredAt: new Date() }),
    );
    expect(await cancelBookingInHospedin('b1', config)).toEqual({ status: 'pushed', hospedinReservationId: 'r_9001' });
    expect(hospedinV3.cancelBooking).toHaveBeenCalledWith('r_9001');
    expect(prisma.booking.update).toHaveBeenCalledWith({ where: { id: expect.any(String) }, data: { hospedinRegisteredAt: null } });
  });

  it('keeps the booking marked when the cancellation fails', async () => {
    (prisma.booking.findUnique as any).mockResolvedValue(
      makeBooking({ status: 'EXPIRED', hospedinReservationId: 'r_9001', hospedinRegisteredAt: new Date() }),
    );
    (hospedinV3.cancelBooking as any).mockRejectedValue(new Error('422'));
    expect(await cancelBookingInHospedin('b1', config)).toMatchObject({ status: 'failed' });
    expect(prisma.booking.update).not.toHaveBeenCalled();
  });

  it('reconcile does nothing when disabled', async () => {
    vi.stubEnv('HOSPEDIN_PUSH_ENABLED', 'false');
    expect(await reconcileBookingsWithHospedin()).toEqual({ enabled: false });
    expect(prisma.booking.findMany).not.toHaveBeenCalled();
  });

  it('reconcile pushes, cancels and reports stuck locks without resyncing per booking', async () => {
    vi.stubEnv('HOSPEDIN_PUSH_ENABLED', 'true');
    vi.stubEnv('HOSPEDIN_PUSH_SINCE', '2026-11-20');
    vi.stubEnv('HOSPEDIN_SITE_SALE_CHANNEL_ID', '222289');
    (prisma.booking.findMany as any)
      .mockResolvedValueOnce([{ id: 'push-1' }])
      .mockResolvedValueOnce([{ id: 'cancel-1' }])
      .mockResolvedValueOnce([{ id: 'stuck-1' }])
      .mockResolvedValueOnce([]);
    (prisma.booking.findUnique as any)
      .mockResolvedValueOnce(makeBooking({ id: 'push-1' }))
      .mockResolvedValueOnce(makeBooking({ id: 'cancel-1', status: 'CANCELLED', hospedinReservationId: 'r_77', hospedinRegisteredAt: new Date() }));

    const result = await reconcileBookingsWithHospedin();

    expect(result).toMatchObject({
      enabled: true,
      pushed: [{ bookingId: 'push-1', status: 'pushed' }],
      cancelled: [{ bookingId: 'cancel-1', status: 'pushed' }],
      stuck: ['stuck-1'],
      alerted: [],
    });
    expect(syncHospedinAvailability).not.toHaveBeenCalled();
  });

  describe('escolha do quarto', () => {
    const fourRoom = 20204;
    const otherRoom = 20205;

    it('reserva de menos de 4 tenta antes os quartos que NÃO recebem 4', async () => {
      (hospedinV3.listRoomIds as any).mockResolvedValue([fourRoom, otherRoom]);
      (hospedinV3.isRoomFree as any).mockResolvedValue(true);
      (prisma.booking.findUnique as any).mockResolvedValue(makeBooking());
      await pushBookingToHospedin('b1', { ...config, fourGuestPlaceIds: [fourRoom] });
      expect((hospedinV3.createBooking as any).mock.calls[0][0].units[0].place_id).toBe(otherRoom);
    });

    it('reserva de menos de 4 usa um quarto de 4 só se não houver outro livre', async () => {
      (hospedinV3.listRoomIds as any).mockResolvedValue([fourRoom, otherRoom]);
      (hospedinV3.isRoomFree as any).mockImplementation(async (placeId: number) => placeId === fourRoom);
      (prisma.booking.findUnique as any).mockResolvedValue(makeBooking());
      await pushBookingToHospedin('b1', { ...config, fourGuestPlaceIds: [fourRoom] });
      expect((hospedinV3.createBooking as any).mock.calls[0][0].units[0].place_id).toBe(fourRoom);
    });
  });

  describe('aviso à recepção quando o envio não se recupera', () => {
    const NOW_BOOKING = {
      id: 'late-1',
      checkIn: new Date('2099-12-24T00:00:00Z'),
      checkOut: new Date('2099-12-27T00:00:00Z'),
      totalPrice: 1500,
      hospedinReservationId: null,
      guest: { name: 'Maria Teste', email: 'maria@example.com', phone: '11999990000' },
      roomType: { name: 'Chalé' },
    };
    const reconcileWith = async (candidates: unknown[], stuck: unknown[] = []) => {
      vi.stubEnv('HOSPEDIN_PUSH_ENABLED', 'true');
      vi.stubEnv('HOSPEDIN_PUSH_SINCE', '2026-11-20');
      vi.stubEnv('HOSPEDIN_SITE_SALE_CHANNEL_ID', '222289');
      (prisma.booking.findMany as any)
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce(stuck)
        .mockResolvedValueOnce(candidates);
      return reconcileBookingsWithHospedin();
    };

    it('falha anotada: guarda quando começou, só na primeira vez', async () => {
      (prisma.booking.findUnique as any).mockResolvedValue(makeBooking());
      (hospedinV3.isRoomFree as any).mockResolvedValue(false);
      await pushBookingToHospedin('b1', config);
      expect(prisma.booking.updateMany).toHaveBeenCalledWith({
        where: { id: expect.any(String), hospedinPushFailedAt: null },
        data: { hospedinPushFailedAt: expect.any(Date) },
      });
    });

    it('só procura reservas cuja falha já dura 60 minutos ou que ficaram travadas, e ainda não avisadas', async () => {
      await reconcileWith([]);
      const where = (prisma.booking.findMany as any).mock.calls[3][0].where;
      expect(where).toMatchObject({ hospedinRegisteredAt: null, hospedinPushAlertedAt: null });
      const cutoff = where.OR[0].hospedinPushFailedAt.lt as Date;
      expect(Date.now() - cutoff.getTime()).toBeGreaterThanOrEqual(60 * 60_000 - 5_000);
      expect(Date.now() - cutoff.getTime()).toBeLessThan(60 * 60_000 + 5_000);
    });

    it('envia UM e-mail com hóspede, quarto, datas e valor, e marca como avisada', async () => {
      const result = await reconcileWith([NOW_BOOKING]);
      expect(result).toMatchObject({ alerted: ['late-1'] });
      expect(prisma.booking.updateMany).toHaveBeenCalledWith({
        where: { id: 'late-1', hospedinPushAlertedAt: null },
        data: { hospedinPushAlertedAt: expect.any(Date) },
      });
      expect(sendDifficultyAlertEmail).toHaveBeenCalledTimes(1);
      expect(sendDifficultyAlertEmail).toHaveBeenCalledWith(expect.objectContaining({
        step: 'Reserva do site não entrou no Hospedin',
        bookingId: 'late-1',
        guestName: 'Maria Teste',
        roomName: 'Chalé',
        totalPrice: 1500,
        reason: expect.stringContaining('24/12/2099 a 27/12/2099'),
      }));
    });

    it('reserva travada (pending:) avisa para conferir antes de lançar à mão', async () => {
      await reconcileWith([{ ...NOW_BOOKING, hospedinReservationId: 'pending:2026-12-01T10:00:00Z' }], [{ id: 'late-1' }]);
      expect(sendDifficultyAlertEmail).toHaveBeenCalledWith(expect.objectContaining({
        reason: expect.stringContaining('travou'),
      }));
    });

    it('outra rodada já marcou (corrida): não manda e-mail de novo', async () => {
      (prisma.booking.updateMany as any).mockResolvedValue({ count: 0 });
      const result = await reconcileWith([NOW_BOOKING]);
      expect(result).toMatchObject({ alerted: [] });
      expect(sendDifficultyAlertEmail).not.toHaveBeenCalled();
    });

    it('e-mail que falha solta a marca para a próxima rodada tentar de novo', async () => {
      (sendDifficultyAlertEmail as any).mockRejectedValueOnce(new Error('smtp fora'));
      const result = await reconcileWith([NOW_BOOKING]);
      expect(result).toMatchObject({ alerted: [] });
      expect(prisma.booking.updateMany).toHaveBeenLastCalledWith({
        where: { id: 'late-1', hospedinPushAlertedAt: expect.any(Date) },
        data: { hospedinPushAlertedAt: null },
      });
    });
  });
});

describe('buildHospedinGuestDetails', () => {
  it('sends the guest CPF and phone to Hospedin', async () => {
    const { buildHospedinGuestDetails } = await import('./hospedin-push');
    expect(buildHospedinGuestDetails({ phone: '11999990000', cpfCnpj: '12345678909' })).toEqual({
      ssn: '123.456.789-09', contact_attributes: { ddi: 'BR', phone: '11999990000' },
    });
    expect(buildHospedinGuestDetails({ phone: '', cpfCnpj: null })).toEqual({});
  });
});
