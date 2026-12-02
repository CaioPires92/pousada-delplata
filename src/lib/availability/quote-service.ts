import { createHash } from "node:crypto";

import { calculateBookingPrice, type BookingPriceBreakdown } from "@/lib/booking-price";
import { roomAcceptsPets } from "@/lib/pet-policy";
import { compareDayKey, eachDayKeyInclusive, isDayKey, prevDayKey } from "@/lib/day-key";
import { getEffectiveGuestCounts, requiresFourGuestInventory } from "@/lib/guest-capacity";
import { bookingCountsAgainstFourGuestStock } from "@/lib/four-guest-stock";
import prisma from "@/lib/prisma";
import { resolveBestPromotion, todayDayKey, type PromotionRule, type ResolvedPromotion } from "@/lib/promotions/engine";
import { loadActivePromotionRules } from "@/lib/promotions/store";
import { occupyingBookingWhere } from '@/lib/booking-payment-window';

type PrismaClientLike = typeof prisma;

type NormalizedRate = {
  dayStart: string;
  dayEnd: string;
  price: number;
  minLos: number;
  stopSell: boolean;
  cta: boolean;
  ctd: boolean;
};

export type AvailabilityQuoteInput = {
  checkin: string;
  checkout: string;
  adults: number;
  childrenAges?: number[];
  pets?: number;
  isMobile?: boolean;
  includeRoomDetails?: boolean;
};

export type AvailabilityQuoteOption = {
  roomTypeId: string;
  roomTypeName: string;
  maxGuests: number;
  remainingUnits: number;
  minLos: number;
  /** Preço cheio (sem promoção e sem cupom). */
  totalPrice: number;
  priceBreakdown: BookingPriceBreakdown;
  /** Melhor promoção automática elegível, já calculada sobre (total - taxa de pet). */
  promotion: ResolvedPromotion | null;
  roomDetails?: Record<string, unknown>;
};

export type AvailabilityQuoteResult =
  | {
      ok: true;
      checkin: string;
      checkout: string;
      nights: number;
      quoteId: string;
      quoteVersion: 1;
      calculatedAt: string;
      expiresAt: string;
      quoteHash: string;
      options: AvailabilityQuoteOption[];
    }
  | {
      ok: false;
      error: "invalid_date_range" | "invalid_guest_count" | "min_stay_required";
      minLos?: number;
    };

function dateFromDayKey(dayKey: string) {
  return new Date(`${dayKey}T00:00:00Z`);
}

function normalizeRate(rate: {
  startDate: Date | string;
  endDate: Date | string;
  price: unknown;
  minLos: unknown;
  stopSell: boolean;
  cta: boolean;
  ctd: boolean;
}): NormalizedRate {
  return {
    dayStart: rate.startDate instanceof Date
      ? rate.startDate.toISOString().split("T")[0]
      : String(rate.startDate).slice(0, 10),
    dayEnd: rate.endDate instanceof Date
      ? rate.endDate.toISOString().split("T")[0]
      : String(rate.endDate).slice(0, 10),
    price: Number(rate.price),
    minLos: Number(rate.minLos ?? 1),
    stopSell: Boolean(rate.stopSell),
    cta: Boolean(rate.cta),
    ctd: Boolean(rate.ctd),
  };
}

export async function queryAvailabilityQuote(
  input: AvailabilityQuoteInput,
  client: PrismaClientLike = prisma
): Promise<AvailabilityQuoteResult> {
  if (!isDayKey(input.checkin) || !isDayKey(input.checkout) || compareDayKey(input.checkin, input.checkout) >= 0) {
    return { ok: false, error: "invalid_date_range" };
  }

  const requestedGuestCounts = getEffectiveGuestCounts({
    adults: input.adults,
    childrenAges: input.childrenAges ?? [],
  });

  if (requestedGuestCounts.effectiveAdults < 1) {
    return { ok: false, error: "invalid_guest_count" };
  }

  const calculatedAtDate = new Date();
  const calculatedAt = calculatedAtDate.toISOString();
  const quoteTtlMinutes = Math.max(
    1,
    Number.parseInt(process.env.AVAILABILITY_QUOTE_TTL_MINUTES || "15", 10) || 15
  );
  const expiresAt = new Date(calculatedAtDate.getTime() + quoteTtlMinutes * 60 * 1000).toISOString();
  const nightKeys = eachDayKeyInclusive(input.checkin, prevDayKey(input.checkout));
  const nights = nightKeys.length;
  const roomTypes = await client.roomType.findMany({
    include: {
      photos: { orderBy: { position: "asc" } },
      rates: { orderBy: { createdAt: "desc" } },
    },
  });
  const roomTypeIds = roomTypes.map(room => room.id);
  const [activeBookings, inventoryAdjustments, fourGuestInventoryAdjustments] = await Promise.all([
    client.booking.findMany({
      where: {
        roomTypeId: { in: roomTypeIds },
        checkIn: { lt: dateFromDayKey(input.checkout) },
        checkOut: { gt: dateFromDayKey(input.checkin) },
        ...occupyingBookingWhere(),
      },
      select: {
        roomTypeId: true,
        checkIn: true,
        checkOut: true,
        adults: true,
        childrenAges: true,
        hospedinRegisteredAt: true,
      },
    }),
    client.inventoryAdjustment.findMany({
      where: {
        roomTypeId: { in: roomTypeIds },
        dateKey: { in: nightKeys },
      },
    }),
    client.fourGuestInventoryAdjustment.findMany({
      where: {
        roomTypeId: { in: roomTypeIds },
        dateKey: { in: nightKeys },
      },
    }),
  ]);
  const bookingsByRoom = new Map<string, typeof activeBookings>();
  const adjustmentsByRoom = new Map<string, typeof inventoryAdjustments>();
  const fourGuestAdjustmentsByRoom = new Map<string, typeof fourGuestInventoryAdjustments>();

  for (const booking of activeBookings) {
    const roomTypeId = booking.roomTypeId ?? (roomTypes.length === 1 ? roomTypes[0].id : undefined);
    if (!roomTypeId) continue;
    const roomBookings = bookingsByRoom.get(roomTypeId) ?? [];
    roomBookings.push(booking);
    bookingsByRoom.set(roomTypeId, roomBookings);
  }
  for (const adjustment of inventoryAdjustments) {
    const roomTypeId = adjustment.roomTypeId ?? (roomTypes.length === 1 ? roomTypes[0].id : undefined);
    if (!roomTypeId) continue;
    const roomAdjustments = adjustmentsByRoom.get(roomTypeId) ?? [];
    roomAdjustments.push(adjustment);
    adjustmentsByRoom.set(roomTypeId, roomAdjustments);
  }
  for (const adjustment of fourGuestInventoryAdjustments) {
    const roomTypeId = adjustment.roomTypeId ?? (roomTypes.length === 1 ? roomTypes[0].id : undefined);
    if (!roomTypeId) continue;
    const roomAdjustments = fourGuestAdjustmentsByRoom.get(roomTypeId) ?? [];
    roomAdjustments.push(adjustment);
    fourGuestAdjustmentsByRoom.set(roomTypeId, roomAdjustments);
  }
  let promotionRules: PromotionRule[] = [];
  try {
    promotionRules = await loadActivePromotionRules(client);
  } catch (error) {
    // Falha em promoções nunca deve impedir a cotação: segue com preço cheio.
    console.error("[quote-service] failed to load promotions", error);
  }
  const bookingDayKey = todayDayKey(calculatedAtDate);
  const options: AvailabilityQuoteOption[] = [];
  let minRequiredAcrossRooms = Infinity;
  let eligibleMinLosCount = 0;

  for (const room of roomTypes) {
    if ((input.pets ?? 0) > 0 && !roomAcceptsPets(room.name)) continue;

    const bookingsCountByDay = new Map<string, number>();
    const bookingsFor4GuestsByDay = new Map<string, number>();
    const fourGuestRowByDay = new Map((fourGuestAdjustmentsByRoom.get(room.id) ?? []).map(row => [row.dateKey, row]));
    const firstNight = nightKeys[0];
    const lastNight = nightKeys[nightKeys.length - 1];

    for (const booking of bookingsByRoom.get(room.id) ?? []) {
      const bookingStart = booking.checkIn.toISOString().split("T")[0];
      const bookingEndInclusive = prevDayKey(booking.checkOut.toISOString().split("T")[0]);
      const bookingGuestCounts = getEffectiveGuestCounts({
        adults: booking.adults,
        childrenAges: booking.childrenAges,
      });
      const rangeStart = compareDayKey(bookingStart, firstNight) < 0 ? firstNight : bookingStart;
      const rangeEnd = compareDayKey(bookingEndInclusive, lastNight) > 0 ? lastNight : bookingEndInclusive;

      if (compareDayKey(rangeStart, rangeEnd) > 0) continue;

      // Já lançada no Hospedin: o estoque vindo de lá já a desconta. No estoque de 4 hóspedes vale
      // a regra de four-guest-stock.ts (só desconta de novo se o valor do dia é do site, não do Hospedin).
      const countedByHospedin = Boolean(booking.hospedinRegisteredAt);
      for (const dayKey of eachDayKeyInclusive(rangeStart, rangeEnd)) {
        if (!countedByHospedin) bookingsCountByDay.set(dayKey, (bookingsCountByDay.get(dayKey) || 0) + 1);
        if (
          requiresFourGuestInventory(bookingGuestCounts.effectiveGuests) &&
          bookingCountsAgainstFourGuestStock(booking, fourGuestRowByDay.get(dayKey))
        ) {
          bookingsFor4GuestsByDay.set(dayKey, (bookingsFor4GuestsByDay.get(dayKey) || 0) + 1);
        }
      }
    }

    const rates = room.rates
      .slice()
      .sort((a, b) => {
        const aTimestamp = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const bTimestamp = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return bTimestamp - aTimestamp;
      })
      .map(normalizeRate);
    const findRateForDay = (dayKey: string) => rates.find(rate => dayKey >= rate.dayStart && dayKey <= rate.dayEnd);

    if (nightKeys.some(dayKey => Boolean(findRateForDay(dayKey)?.stopSell))) continue;
    if (findRateForDay(input.checkin)?.cta) continue;
    if (findRateForDay(input.checkout)?.ctd) continue;

    const adjustments = adjustmentsByRoom.get(room.id) ?? [];
    const fourGuestAdjustments = fourGuestAdjustmentsByRoom.get(room.id) ?? [];
    const adjustmentByDay = new Map(adjustments.map(adjustment => [adjustment.dateKey, adjustment.totalUnits]));
    const fourGuestAdjustmentByDay = new Map(fourGuestAdjustments.map(adjustment => [adjustment.dateKey, adjustment.totalUnits]));
    const capacityTotal = Number(room.totalUnits || 1);
    const inventoryFor4Guests = Math.max(0, Math.min(capacityTotal, Number(room.inventoryFor4Guests || 0)));
    const remainingUnits = nightKeys.reduce((min, dayKey) => {
      const adjustedValue = adjustmentByDay.has(dayKey) ? Number(adjustmentByDay.get(dayKey)) : null;
      const dayTotalUnits = adjustedValue !== null ? Math.max(0, Math.min(capacityTotal, adjustedValue)) : capacityTotal;
      const bookedUnits = bookingsCountByDay.get(dayKey) || 0;

      return Math.min(min, Math.max(0, dayTotalUnits - bookedUnits));
    }, Number.POSITIVE_INFINITY);

    if (!Number.isFinite(remainingUnits) || remainingUnits <= 0) continue;

    if (requiresFourGuestInventory(requestedGuestCounts.effectiveGuests)) {
      const remainingFourGuestUnits = nightKeys.reduce((min, dayKey) => {
        const adjustedValue = fourGuestAdjustmentByDay.has(dayKey) ? Number(fourGuestAdjustmentByDay.get(dayKey)) : null;
        const dayTotalUnits = adjustedValue !== null
          ? Math.max(0, Math.min(inventoryFor4Guests, adjustedValue))
          : inventoryFor4Guests;
        const bookedUnits = bookingsFor4GuestsByDay.get(dayKey) || 0;

        return Math.min(min, Math.max(0, dayTotalUnits - bookedUnits));
      }, Number.POSITIVE_INFINITY);

      if (!Number.isFinite(remainingFourGuestUnits) || remainingFourGuestUnits <= 0) continue;
    }

    let baseTotalForStay = 0;
    const nightBaseAmounts: number[] = [];
    let requiredMinLos = 1;
    for (const dayKey of nightKeys) {
      const rate = findRateForDay(dayKey);
      const nightBaseAmount = rate ? rate.price : Number(room.basePrice);
      nightBaseAmounts.push(nightBaseAmount);
      baseTotalForStay += nightBaseAmount;
      requiredMinLos = Math.max(requiredMinLos, rate ? rate.minLos : 1);
    }

    minRequiredAcrossRooms = Math.min(minRequiredAcrossRooms, requiredMinLos);
    if (nights < requiredMinLos) continue;
    eligibleMinLosCount += 1;

    try {
      const priceBreakdown = calculateBookingPrice({
        nights,
        baseTotalForStay,
        adults: input.adults,
        childrenAges: input.childrenAges ?? [],
        includedAdults: Number(room.includedAdults ?? 2),
        maxGuests: Number(room.maxGuests),
        standardCapacity: Number(room.capacity || room.maxGuests),
        extraAdultFee: Number(room.extraAdultFee || 0),
        child6To11Fee: Number(room.child6To11Fee || 0),
        pets: input.pets ?? 0,
      });

      const promotion = resolveBestPromotion({
        promotions: promotionRules,
        bookingDayKey,
        checkIn: input.checkin,
        checkOut: input.checkout,
        roomTypeId: room.id,
        isMobile: input.isMobile,
        // Pet é taxa avulsa: fica fora da base do desconto.
        eligibleAmount: priceBreakdown.total - priceBreakdown.petTotal,
        nightAmounts: nightKeys.map((day, index) => ({
          day,
          amount: nightBaseAmounts[index] + priceBreakdown.extrasPerNight,
        })),
      });

      options.push({
        roomTypeId: room.id,
        roomTypeName: room.name,
        maxGuests: Number(room.maxGuests),
        remainingUnits,
        minLos: requiredMinLos,
        totalPrice: priceBreakdown.total,
        priceBreakdown,
        promotion,
        roomDetails: input.includeRoomDetails
          ? Object.fromEntries(Object.entries(room).filter(([key]) => key !== "rates"))
          : undefined,
      });
    } catch {
      // Ignore rooms whose pricing/capacity configuration rejects this guest mix.
    }
  }

  if (options.length === 0 && eligibleMinLosCount === 0 && Number.isFinite(minRequiredAcrossRooms)) {
    return { ok: false, error: "min_stay_required", minLos: minRequiredAcrossRooms };
  }

  const sortedOptions = options.sort((a, b) => a.totalPrice - b.totalPrice);
  const quoteHash = createHash("sha256")
    .update(JSON.stringify({
      quoteVersion: 1,
      calculatedAt,
      expiresAt,
      checkin: input.checkin,
      checkout: input.checkout,
      nights,
      adults: input.adults,
      childrenAges: input.childrenAges ?? [],
      pets: input.pets ?? 0,
      options: sortedOptions.map(option => ({
        roomTypeId: option.roomTypeId,
        maxGuests: option.maxGuests,
        remainingUnits: option.remainingUnits,
        minLos: option.minLos,
        totalPrice: option.totalPrice,
        priceBreakdown: option.priceBreakdown,
        promotion: option.promotion
          ? { id: option.promotion.items.map((item) => item.id).join("+"), discountAmount: option.promotion.discountAmount }
          : null,
      })),
    }))
    .digest("hex");

  return {
    ok: true,
    checkin: input.checkin,
    checkout: input.checkout,
    nights,
    quoteId: `quote_${quoteHash.slice(0, 24)}`,
    quoteVersion: 1,
    calculatedAt,
    expiresAt,
    quoteHash,
    options: sortedOptions,
  };
}
