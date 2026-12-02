import { describe, expect, it, vi } from "vitest";

import { queryAvailabilityQuote } from "./quote-service";

function fakeClient(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    roomType: {
      findMany: vi.fn(),
    },
    booking: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    inventoryAdjustment: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    fourGuestInventoryAdjustment: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    ...overrides,
  } as any;
}

function room(overrides: Record<string, unknown> = {}) {
  return {
    id: "room-1",
    name: "Apartamento Teste",
    basePrice: 200,
    totalUnits: 2,
    inventoryFor4Guests: 1,
    includedAdults: 2,
    maxGuests: 4,
    extraAdultFee: 80,
    child6To11Fee: 50,
    rates: [],
    ...overrides,
  };
}

describe("queryAvailabilityQuote", () => {
  it("returns sorted available options with booking price breakdown", async () => {
    const client = fakeClient();
    client.roomType.findMany.mockResolvedValue([
      room({ id: "room-expensive", name: "Mais caro", basePrice: 300 }),
      room({ id: "room-cheap", name: "Mais barato", basePrice: 200 }),
    ]);

    const result = await queryAvailabilityQuote({
      checkin: "2026-06-15",
      checkout: "2026-06-17",
      adults: 2,
      childrenAges: [],
    }, client);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.nights).toBe(2);
    expect(result.options.map(option => option.roomTypeId)).toEqual(["room-cheap", "room-expensive"]);
    expect(result.options[0].totalPrice).toBe(400);
    expect(result.options[0].priceBreakdown.baseTotal).toBe(400);
  });

  it("só oferece térreos, chalés e anexos quando há pets", async () => {
    const client = fakeClient();
    client.roomType.findMany.mockResolvedValue([
      room({ id: "superior", name: "Apartamento Superior", basePrice: 200 }),
      room({ id: "chale", name: "Chalé", basePrice: 200 }),
    ]);

    const result = await queryAvailabilityQuote({
      checkin: "2026-06-15",
      checkout: "2026-06-17",
      adults: 2,
      childrenAges: [],
      pets: 1,
    }, client);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.options.map((option) => option.roomTypeId)).toEqual(["chale"]);
  });

  it("adds R$ 20 per pet for every night", async () => {
    const client = fakeClient();
    client.roomType.findMany.mockResolvedValue([room({ name: "Apartamento Térreo", basePrice: 200 })]);

    const result = await queryAvailabilityQuote({
      checkin: "2026-06-15",
      checkout: "2026-06-17",
      adults: 2,
      childrenAges: [],
      pets: 2,
    }, client);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.options[0].priceBreakdown.petTotal).toBe(80);
    expect(result.options[0].totalPrice).toBe(480);
  });

  it("excludes rooms with no remaining inventory during the requested range", async () => {
    const client = fakeClient();
    client.roomType.findMany.mockResolvedValue([room()]);
    client.inventoryAdjustment.findMany.mockResolvedValue([
      { dateKey: "2026-06-15", totalUnits: 0 },
    ]);

    const result = await queryAvailabilityQuote({
      checkin: "2026-06-15",
      checkout: "2026-06-17",
      adults: 2,
      childrenAges: [],
    }, client);

    expect(result).toMatchObject({
      ok: true,
      checkin: "2026-06-15",
      checkout: "2026-06-17",
      nights: 2,
      options: [],
    });
  });

  it("returns min stay error when all rooms require a longer stay", async () => {
    const client = fakeClient();
    client.roomType.findMany.mockResolvedValue([
      room({
        rates: [
          {
            startDate: new Date("2026-06-15T00:00:00.000Z"),
            endDate: new Date("2026-06-16T00:00:00.000Z"),
            price: 200,
            minLos: 3,
            stopSell: false,
            cta: false,
            ctd: false,
          },
        ],
      }),
    ]);

    const result = await queryAvailabilityQuote({
      checkin: "2026-06-15",
      checkout: "2026-06-17",
      adults: 2,
      childrenAges: [],
    }, client);

    expect(result).toEqual({
      ok: false,
      error: "min_stay_required",
      minLos: 3,
    });
  });

  it("validates date range and guest count before querying inventory", async () => {
    const client = fakeClient();

    await expect(queryAvailabilityQuote({
      checkin: "2026-06-17",
      checkout: "2026-06-15",
      adults: 2,
      childrenAges: [],
    }, client)).resolves.toEqual({ ok: false, error: "invalid_date_range" });

    await expect(queryAvailabilityQuote({
      checkin: "2026-06-15",
      checkout: "2026-06-17",
      adults: 0,
      childrenAges: [],
    }, client)).resolves.toEqual({ ok: false, error: "invalid_guest_count" });

    expect(client.roomType.findMany).not.toHaveBeenCalled();
  });

  it("returns deterministic identity, version, calculation time, expiry and hash", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-01T10:00:00.000Z"));
    const previousTtl = process.env.AVAILABILITY_QUOTE_TTL_MINUTES;
    process.env.AVAILABILITY_QUOTE_TTL_MINUTES = "10";

    try {
      const client = fakeClient();
      client.roomType.findMany.mockResolvedValue([room()]);

      const result = await queryAvailabilityQuote({
        checkin: "2026-06-15",
        checkout: "2026-06-17",
        adults: 2,
        childrenAges: [],
      }, client);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result).toMatchObject({
        quoteVersion: 1,
        calculatedAt: "2026-06-01T10:00:00.000Z",
        expiresAt: "2026-06-01T10:10:00.000Z",
      });
      expect(result.quoteId).toMatch(/^quote_[a-f0-9]{24}$/);
      expect(result.quoteHash).toMatch(/^[a-f0-9]{64}$/);
    } finally {
      if (previousTtl === undefined) {
        delete process.env.AVAILABILITY_QUOTE_TTL_MINUTES;
      } else {
        process.env.AVAILABILITY_QUOTE_TTL_MINUTES = previousTtl;
      }
      vi.useRealTimers();
    }
  });

  it("loads bookings and inventory in constant queries instead of one set per room", async () => {
    const client = fakeClient();
    client.roomType.findMany.mockResolvedValue([
      room({ id: "room-1" }),
      room({ id: "room-2" }),
      room({ id: "room-3" }),
    ]);

    const result = await queryAvailabilityQuote({
      checkin: "2026-06-15",
      checkout: "2026-06-17",
      adults: 2,
      childrenAges: [],
    }, client);

    expect(result.ok).toBe(true);
    expect(client.roomType.findMany).toHaveBeenCalledTimes(1);
    expect(client.booking.findMany).toHaveBeenCalledTimes(1);
    expect(client.inventoryAdjustment.findMany).toHaveBeenCalledTimes(1);
    expect(client.fourGuestInventoryAdjustment.findMany).toHaveBeenCalledTimes(1);
    expect(client.booking.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        roomTypeId: { in: ["room-1", "room-2", "room-3"] },
      }),
    }));
  });

  it("booking already in Hospedin frees the general stock but still uses the 4-guest stock", async () => {
    const registered = {
      roomTypeId: "room-1",
      checkIn: new Date("2026-06-15T00:00:00Z"),
      checkOut: new Date("2026-06-17T00:00:00Z"),
      adults: 4,
      childrenAges: "[]",
      hospedinRegisteredAt: new Date("2026-06-01T00:00:00Z"),
    };
    const query = (adults: number) => {
      const client = fakeClient();
      client.roomType.findMany.mockResolvedValue([room({ totalUnits: 1, inventoryFor4Guests: 1 })]);
      client.booking.findMany.mockResolvedValue([registered]);
      return queryAvailabilityQuote({ checkin: "2026-06-15", checkout: "2026-06-17", adults, childrenAges: [] }, client);
    };

    // Estoque geral: o Hospedin já descontou, então o site não conta de novo.
    const couple = await query(2);
    expect(couple.ok && couple.options.map(option => option.remainingUnits)).toEqual([1]);
    // Estoque de 4 (só do site): continua ocupado.
    const family = await query(4);
    expect(family.ok && family.options).toEqual([]);
  });

  describe("estoque de 4 vindo do Hospedin: vende livres − 1, sem descontar duas vezes", () => {
    const booking4 = (hospedinRegisteredAt: Date | null) => ({
      roomTypeId: "room-1",
      checkIn: new Date("2026-06-15T00:00:00Z"),
      checkOut: new Date("2026-06-17T00:00:00Z"),
      adults: 4,
      childrenAges: "[]",
      hospedinRegisteredAt,
    });
    const sentAt = new Date("2026-06-01T00:00:00Z");
    const rows = (extra: Record<string, unknown>) =>
      ["2026-06-15", "2026-06-16"].map(dateKey => ({ roomTypeId: "room-1", dateKey, totalUnits: 1, ...extra }));
    const family = (bookings: unknown[], fourGuestRows: unknown[]) => {
      const client = fakeClient();
      client.roomType.findMany.mockResolvedValue([room({ totalUnits: 3, inventoryFor4Guests: 3 })]);
      client.booking.findMany.mockResolvedValue(bookings);
      client.fourGuestInventoryAdjustment.findMany.mockResolvedValue(fourGuestRows);
      return queryAvailabilityQuote({ checkin: "2026-06-15", checkout: "2026-06-17", adults: 4, childrenAges: [] }, client);
    };

    it("reserva já enviada não desconta de novo: o Hospedin informa 2 livres (guardados 1) e 1 pode ser vendido", async () => {
      const result = await family([booking4(sentAt)], rows({ hospedinUnits: 2, manualOverrideUnits: null }));
      expect(result.ok && result.options.length).toBe(1);
    });

    it("reserva ainda fora do Hospedin desconta: o site é o único que a conhece", async () => {
      const result = await family([booking4(null)], rows({ hospedinUnits: 2, manualOverrideUnits: null }));
      expect(result.ok && result.options).toEqual([]);
    });

    it("com ajuste manual (valor do site), a reserva enviada continua descontando", async () => {
      const result = await family([booking4(sentAt)], rows({ hospedinUnits: 2, manualOverrideUnits: 1 }));
      expect(result.ok && result.options).toEqual([]);
    });
  });
});
