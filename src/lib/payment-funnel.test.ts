import { describe, expect, it } from 'vitest';
import { describeStatusDetail, summarizePaymentFunnel } from './payment-funnel';

const at = new Date('2026-12-01T12:00:00Z');
const attempt = (bookingId: string, status: string, statusDetail: string | null, installments = 1) => ({
    bookingId, status, statusDetail, installments, method: 'credit_card', cardBrand: 'visa', amount: 500, createdAt: at,
});

describe('summarizePaymentFunnel', () => {
    it('counts each step and where guests stop', () => {
        const summary = summarizePaymentFunnel(
            [
                { id: 'a', status: 'EXPIRED', createdAt: at, hasPaymentOpened: false },
                { id: 'b', status: 'EXPIRED', createdAt: at, hasPaymentOpened: true },
                { id: 'c', status: 'EXPIRED', createdAt: at, hasPaymentOpened: true },
                { id: 'd', status: 'CONFIRMED', createdAt: at, hasPaymentOpened: true },
            ],
            [
                attempt('c', 'rejected', 'cc_rejected_high_risk', 12),
                attempt('c', 'rejected', 'cc_rejected_high_risk', 12),
                attempt('d', 'rejected', 'cc_rejected_insufficient_amount', 3),
                attempt('d', 'approved', 'accredited', 3),
            ],
        );
        expect(summary).toMatchObject({
            created: 4, opened: 3, tried: 2, paid: 1, openedWithoutTrying: 1, triedWithoutPaying: 1, rejectedTotal: 3,
        });
        expect(summary.rejectionReasons[0]).toEqual({
            code: 'cc_rejected_high_risk', label: 'Recusado pelo antifraude do Mercado Pago (alto risco)', count: 2,
        });
        expect(summary.byInstallments).toEqual([
            { installments: '2 a 3x', approved: 1, rejected: 1 },
            { installments: '7 a 12x', approved: 0, rejected: 2 },
        ]);
    });

    it('translates known codes and keeps unknown ones', () => {
        expect(describeStatusDetail('cc_rejected_call_for_authorize')).toMatch(/ligar para o banco/);
        expect(describeStatusDetail('algo_novo')).toBe('algo_novo');
        expect(describeStatusDetail(null, 'rejected')).toBe('rejected');
    });
});
