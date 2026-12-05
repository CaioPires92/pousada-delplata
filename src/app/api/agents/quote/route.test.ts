import { describe, expect, it, vi, beforeEach } from "vitest";

import { GET, POST } from "./route";
import { queryAvailabilityQuote } from "@/lib/availability/quote-service";

vi.mock("@/lib/availability/quote-service", () => ({
  queryAvailabilityQuote: vi.fn(),
}));

const mockedQueryAvailabilityQuote = vi.mocked(queryAvailabilityQuote);

const priceBreakdown = {
  nights: 2,
  baseTotal: 840,
  effectiveAdults: 2,
  childrenUnder12: 0,
  extraAdults: 0,
  children6To11: 0,
  extrasPerNight: 0,
  extraAdultTotal: 0,
  childTotal: 0,
  pets: 0,
  petFeePerNight: 0,
  petTotal: 0,
  total: 840,
};

describe("/api/agents/quote", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns an agent-friendly quote with booking links", async () => {
    mockedQueryAvailabilityQuote.mockResolvedValue({
      ok: true,
      checkin: "2026-10-10",
      checkout: "2026-10-12",
      nights: 2,
      quoteId: "quote_test",
      quoteVersion: 1,
      calculatedAt: "2026-10-05T12:00:00.000Z",
      expiresAt: "2026-10-05T12:15:00.000Z",
      quoteHash: "hash",
      options: [
        {
          roomTypeId: "room-1",
          roomTypeName: "Apartamento terreo triplo",
          maxGuests: 3,
          remainingUnits: 2,
          minLos: 1,
          totalPrice: 840,
          priceBreakdown,
          promotion: null,
        },
      ],
    });

    const response = await POST(new Request("https://www.pousadadelplata.com.br/api/agents/quote", {
      method: "POST",
      body: JSON.stringify({
        checkIn: "2026-10-10",
        checkOut: "2026-10-12",
        adults: 2,
        childrenAges: [],
      }),
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toMatchObject({
      ok: true,
      available: true,
      nights: 2,
      currency: "BRL",
      options: [
        {
          roomTypeName: "Apartamento terreo triplo",
          totalPrice: 840,
          dailyAverage: 420,
        },
      ],
    });
    expect(data.options[0].bookingUrl).toContain("/reservar?");
    expect(data.options[0].bookingUrl).toContain("roomTypeId=room-1");
    expect(mockedQueryAvailabilityQuote).toHaveBeenCalledWith({
      checkin: "2026-10-10",
      checkout: "2026-10-12",
      adults: 2,
      childrenAges: [],
      includeRoomDetails: false,
    });
  });

  it("accepts GET query params and room type filtering", async () => {
    mockedQueryAvailabilityQuote.mockResolvedValue({
      ok: true,
      checkin: "2026-10-10",
      checkout: "2026-10-12",
      nights: 2,
      quoteId: "quote_test",
      quoteVersion: 1,
      calculatedAt: "2026-10-05T12:00:00.000Z",
      expiresAt: "2026-10-05T12:15:00.000Z",
      quoteHash: "hash",
      options: [
        {
          roomTypeId: "room-1",
          roomTypeName: "Chale triplo",
          maxGuests: 3,
          remainingUnits: 1,
          minLos: 1,
          totalPrice: 700,
          priceBreakdown: { ...priceBreakdown, baseTotal: 700, total: 700 },
          promotion: null,
        },
        {
          roomTypeId: "room-2",
          roomTypeName: "Apartamento superior",
          maxGuests: 3,
          remainingUnits: 1,
          minLos: 1,
          totalPrice: 800,
          priceBreakdown: { ...priceBreakdown, baseTotal: 800, total: 800 },
          promotion: null,
        },
      ],
    });

    const response = await GET(new Request(
      "https://www.pousadadelplata.com.br/api/agents/quote?checkIn=2026-10-10&checkOut=2026-10-12&adults=2&childrenAges=6&roomType=chale"
    ));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.options).toHaveLength(1);
    expect(data.options[0].bookingUrl).toContain("childrenAges=6");
    expect(data.options[0].roomTypeName).toBe("Chale triplo");
  });

  it("devolve o preco com a promocao aplicada e o preco cheio ao lado", async () => {
    // Regressao do caso real de 30/11/2026: a rota devolvia o preco riscado do site.
    mockedQueryAvailabilityQuote.mockResolvedValue({
      ok: true,
      checkin: "2026-12-16",
      checkout: "2026-12-22",
      nights: 6,
      quoteId: "quote_test",
      quoteVersion: 1,
      calculatedAt: "2026-12-01T12:00:00.000Z",
      expiresAt: "2026-12-01T12:15:00.000Z",
      quoteHash: "hash",
      options: [
        {
          roomTypeId: "room-anexo",
          roomTypeName: "Apartamento Anexo",
          maxGuests: 3,
          remainingUnits: 1,
          minLos: 1,
          totalPrice: 2394,
          priceBreakdown: { ...priceBreakdown, nights: 6, baseTotal: 2394, total: 2394 },
          promotion: {
            id: "promo-site",
            name: "Exclusivo do site",
            type: "CUSTOM",
            badgeLabel: "EXCLUSIVO DO SITE",
            discountPercent: 25.4,
            discountAmount: 607.09,
            stackWithCoupons: false,
            allowedCouponIds: null,
            exclusive: true,
            eligibleAmount: 2394,
            items: [
              {
                id: "promo-site",
                name: "Exclusivo do site",
                showBadge: true,
                type: "CUSTOM",
                badgeLabel: "EXCLUSIVO DO SITE",
                discountPercent: 25.4,
                discountAmount: 607.09,
              },
            ],
          },
        },
      ],
    });

    const response = await GET(new Request(
      "https://www.pousadadelplata.com.br/api/agents/quote?checkIn=2026-12-16&checkOut=2026-12-22&adults=1"
    ));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.options[0]).toMatchObject({
      roomTypeName: "Apartamento Anexo",
      totalPrice: 1786.91,
      listPrice: 2394,
      discountAmount: 607.09,
    });
    expect(data.options[0].dailyAverage).toBeCloseTo(297.82, 2);
    expect(data.options[0].discountLabel).toBe("💻 Exclusivo do site: 25,4% OFF");
  });

  it("nao corta acomodacao disponivel da lista", async () => {
    // A rota devolvia so as 3 mais baratas e escondia o Apartamento Superior da Delplata.
    mockedQueryAvailabilityQuote.mockResolvedValue({
      ok: true,
      checkin: "2026-12-13",
      checkout: "2026-12-14",
      nights: 1,
      quoteId: "quote_test",
      quoteVersion: 1,
      calculatedAt: "2026-12-01T12:00:00.000Z",
      expiresAt: "2026-12-01T12:15:00.000Z",
      quoteHash: "hash",
      options: [349, 359, 369, 379].map((preco, i) => ({
        roomTypeId: `room-${i}`,
        roomTypeName: `Acomodacao ${i}`,
        maxGuests: 3,
        remainingUnits: 1,
        minLos: 1,
        totalPrice: preco,
        priceBreakdown: { ...priceBreakdown, nights: 1, baseTotal: preco, total: preco },
        promotion: null,
      })),
    });

    const response = await GET(new Request(
      "https://www.pousadadelplata.com.br/api/agents/quote?checkIn=2026-12-13&checkOut=2026-12-14&adults=2"
    ));
    const data = await response.json();

    expect(data.options).toHaveLength(4);
    expect(data.options.map((o: { totalPrice: number }) => o.totalPrice)).toEqual([349, 359, 369, 379]);
    expect(data.options[0].listPrice).toBeUndefined();
  });

  it("rejects missing or invalid dates before querying availability", async () => {
    const response = await POST(new Request("https://www.pousadadelplata.com.br/api/agents/quote", {
      method: "POST",
      body: JSON.stringify({ checkIn: "10/10/2026", checkOut: "", adults: 2 }),
    }));
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe("invalid_or_missing_dates");
    expect(mockedQueryAvailabilityQuote).not.toHaveBeenCalled();
  });

  it("returns min stay errors in a readable shape", async () => {
    mockedQueryAvailabilityQuote.mockResolvedValue({
      ok: false,
      error: "min_stay_required",
      minLos: 3,
    });

    const response = await POST(new Request("https://www.pousadadelplata.com.br/api/agents/quote", {
      method: "POST",
      body: JSON.stringify({ checkIn: "2026-10-10", checkOut: "2026-10-12", adults: 2 }),
    }));
    const data = await response.json();

    expect(response.status).toBe(422);
    expect(data).toMatchObject({
      ok: false,
      error: "min_stay_required",
      minLos: 3,
    });
  });
});
