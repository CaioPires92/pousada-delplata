import { NextResponse } from "next/server";

import { queryAvailabilityQuote } from "@/lib/availability/quote-service";
import { isDayKey } from "@/lib/day-key";
import { toPublicPromotion } from "@/lib/promotions/engine";
import { resolveStayPricing } from "@/lib/promotions/stacking";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type QuotePayload = {
  checkIn?: unknown;
  checkOut?: unknown;
  adults?: unknown;
  childrenAges?: unknown;
  roomType?: unknown;
};

function asTrimmedString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function asPositiveInteger(value: unknown, fallback: number) {
  const parsed = typeof value === "number"
    ? value
    : Number.parseInt(String(value ?? ""), 10);

  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function parseChildrenAges(value: unknown) {
  if (Array.isArray(value)) {
    return value
      .map((age) => Number.parseInt(String(age), 10))
      .filter((age) => Number.isFinite(age) && age >= 0 && age <= 17);
  }

  if (typeof value === "string" && value.trim()) {
    return value
      .split(",")
      .map((age) => Number.parseInt(age.trim(), 10))
      .filter((age) => Number.isFinite(age) && age >= 0 && age <= 17);
  }

  return [];
}

function getBaseUrl(request: Request) {
  const configuredUrl = process.env.AGENT_QUOTE_PUBLIC_BASE_URL
    || process.env.NEXT_PUBLIC_SITE_URL
    || process.env.VERCEL_PROJECT_PRODUCTION_URL;

  if (configuredUrl) {
    const normalized = configuredUrl.startsWith("http") ? configuredUrl : `https://${configuredUrl}`;
    return normalized.replace(/\/$/, "");
  }

  return new URL(request.url).origin;
}

function buildBookingUrl(request: Request, params: {
  checkIn: string;
  checkOut: string;
  adults: number;
  childrenAges: number[];
  roomTypeId: string;
}) {
  const url = new URL("/reservar", getBaseUrl(request));
  url.searchParams.set("checkIn", params.checkIn);
  url.searchParams.set("checkOut", params.checkOut);
  url.searchParams.set("adults", String(params.adults));
  url.searchParams.set("children", String(params.childrenAges.length));
  if (params.childrenAges.length > 0) {
    url.searchParams.set("childrenAges", params.childrenAges.join(","));
  }
  url.searchParams.set("roomTypeId", params.roomTypeId);
  return url.toString();
}

function normalizeRoomTypeFilter(value: unknown) {
  return asTrimmedString(value).toLowerCase();
}

async function readPayload(request: Request): Promise<QuotePayload> {
  if (request.method === "GET") {
    const params = new URL(request.url).searchParams;
    return {
      checkIn: params.get("checkIn"),
      checkOut: params.get("checkOut"),
      adults: params.get("adults"),
      childrenAges: params.get("childrenAges"),
      roomType: params.get("roomType"),
    };
  }

  try {
    return await request.json();
  } catch {
    return {};
  }
}

async function handleQuote(request: Request) {
  try {
    const payload = await readPayload(request);
    const checkIn = asTrimmedString(payload.checkIn);
    const checkOut = asTrimmedString(payload.checkOut);

    if (!isDayKey(checkIn) || !isDayKey(checkOut)) {
      return NextResponse.json({
        ok: false,
        error: "invalid_or_missing_dates",
        message: "Informe checkIn e checkOut no formato YYYY-MM-DD.",
      }, { status: 400 });
    }

    const adults = asPositiveInteger(payload.adults, 2);
    const childrenAges = parseChildrenAges(payload.childrenAges);
    const roomTypeFilter = normalizeRoomTypeFilter(payload.roomType);
    const quote = await queryAvailabilityQuote({
      checkin: checkIn,
      checkout: checkOut,
      adults,
      childrenAges,
      includeRoomDetails: false,
    });

    if (!quote.ok) {
      return NextResponse.json({
        ok: false,
        error: quote.error,
        message: quote.error === "min_stay_required" && quote.minLos
          ? `Estadia minima de ${quote.minLos} noite(s) para as datas selecionadas.`
          : "Nao foi possivel calcular a cotacao com os dados informados.",
        minLos: quote.minLos,
      }, { status: quote.error === "invalid_date_range" || quote.error === "invalid_guest_count" ? 400 : 422 });
    }

    const filteredOptions = roomTypeFilter
      ? quote.options.filter((option) => option.roomTypeName.toLowerCase().includes(roomTypeFilter))
      : quote.options;

    // `option.totalPrice` do quote-service e o preco CHEIO, antes das promocoes automaticas. A pagina
    // /reservar passa por resolveStayPricing antes de mostrar o valor, e esta rota nao passava: o agente
    // repassava ao hospede o preco riscado do site. Caso real de 30/11/2026 (conversa 89 da secretaria):
    // cotou R$ 2.394,00 para 16-22/12 enquanto o site cobrava R$ 1.786,91 (25,4% OFF), e a hospede
    // reservou pelo Booking. Aqui nao ha cupom (o agente nao digita codigo), so a promocao automatica.
    const options = await Promise.all([...filteredOptions]
      .sort((a, b) => a.totalPrice - b.totalPrice)
      .map(async (option) => {
        const pricing = await resolveStayPricing({
          fullTotal: option.totalPrice,
          promotion: option.promotion,
          evaluateCoupon: null,
        });
        const publicPromotion = pricing.promotion ? toPublicPromotion(pricing.promotion) : null;
        return {
          roomTypeName: option.roomTypeName,
          available: option.remainingUnits > 0,
          // totalPrice = o que o hospede paga no site, promocao ja aplicada.
          totalPrice: pricing.finalTotal,
          dailyAverage: Math.round((pricing.finalTotal / quote.nights) * 100) / 100,
          // Preco cheio e desconto so aparecem quando ha promocao, para o agente poder dizer
          // "R$ 1.786,91, ja com 25,4% de desconto" em vez de inventar a conta.
          ...(pricing.promotionDiscount > 0
            ? {
                listPrice: pricing.fullTotal,
                discountAmount: pricing.promotionDiscount,
                discountPercent: publicPromotion?.discountPercent ?? null,
                discountLabel: publicPromotion?.badgeLabel ?? publicPromotion?.name ?? null,
              }
            : {}),
          bookingUrl: buildBookingUrl(request, {
            checkIn,
            checkOut,
            adults,
            childrenAges,
            roomTypeId: option.roomTypeId,
          }),
        };
      }));
    const hasAvailableOptions = options.some((option) => option.available);

    return NextResponse.json({
      ok: true,
      checkIn: quote.checkin,
      checkOut: quote.checkout,
      nights: quote.nights,
      currency: "BRL",
      available: hasAvailableOptions,
      options,
      message: hasAvailableOptions
        ? "Cotacao calculada com disponibilidade no motor de reservas."
        : "Nao ha acomodacoes disponiveis para os filtros informados.",
    });
  } catch {
    return NextResponse.json({
      ok: false,
      error: "internal_error",
      message: "Erro interno ao consultar cotacao.",
    }, { status: 500 });
  }
}

export async function GET(request: Request) {
  return handleQuote(request);
}

export async function POST(request: Request) {
  return handleQuote(request);
}
