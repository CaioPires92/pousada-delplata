import { NextResponse } from 'next/server';
import { requireAdminAuth } from '@/lib/admin-auth';
import prisma from '@/lib/prisma';
import { describeStatusDetail, summarizePaymentFunnel } from '@/lib/payment-funnel';

const ALLOWED_DAYS = new Set([7, 30, 90]);

/** Funil de pagamento e tentativas recusadas/aprovadas no Mercado Pago, só leitura. */
export async function GET(request: Request) {
    const auth = await requireAdminAuth();
    if (auth instanceof Response) return auth;

    const requested = Number(new URL(request.url).searchParams.get('days') || 30);
    const days = ALLOWED_DAYS.has(requested) ? requested : 30;
    const since = new Date(Date.now() - days * 86_400_000);

    const [bookings, attempts] = await Promise.all([
        prisma.booking.findMany({
            where: { createdAt: { gte: since } },
            select: {
                id: true,
                status: true,
                createdAt: true,
                payment: { select: { providerId: true } },
            },
        }),
        prisma.paymentAttempt.findMany({
            where: { createdAt: { gte: since } },
            orderBy: { createdAt: 'desc' },
            select: {
                bookingId: true,
                status: true,
                statusDetail: true,
                installments: true,
                method: true,
                cardBrand: true,
                amount: true,
                createdAt: true,
                booking: { select: { guest: { select: { name: true } }, roomType: { select: { name: true } } } },
            },
        }),
    ]);

    const funnelAttempts = attempts.map((a) => ({
        bookingId: a.bookingId,
        status: a.status,
        statusDetail: a.statusDetail,
        installments: a.installments,
        method: a.method,
        cardBrand: a.cardBrand,
        amount: a.amount == null ? null : Number(a.amount),
        createdAt: a.createdAt,
    }));

    const summary = summarizePaymentFunnel(
        bookings.map((b) => ({
            id: b.id,
            status: b.status,
            createdAt: b.createdAt,
            hasPaymentOpened: Boolean(b.payment?.providerId),
        })),
        funnelAttempts,
    );

    return NextResponse.json({
        days,
        summary,
        attempts: attempts.slice(0, 200).map((a, index) => ({
            ...funnelAttempts[index],
            bookingShortId: a.bookingId.slice(0, 8).toUpperCase(),
            guestName: a.booking?.guest?.name ?? null,
            roomName: a.booking?.roomType?.name ?? null,
            reason: describeStatusDetail(a.statusDetail, a.status),
        })),
    }, { headers: { 'Cache-Control': 'no-store' } });
}
