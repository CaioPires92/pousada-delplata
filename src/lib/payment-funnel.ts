/**
 * Funil de pagamento e recusas do Mercado Pago, só leitura, para /admin/pagamentos.
 *
 * Etapas (reservas criadas no período):
 * 1. criadas → 2. abriram o pagamento (preferência ou link do MP gerado) → 3. tentaram pagar (o MP
 * registrou ao menos uma tentativa, gravada em PaymentAttempt pelo webhook) → 4. pagas.
 * Quem para entre 2 e 3 desistiu na tela do Mercado Pago sem nem tentar; quem para entre 3 e 4 foi recusado.
 */

export const STATUS_DETAIL_LABELS: Record<string, string> = {
    accredited: 'Aprovado',
    pending_contingency: 'Em análise pelo Mercado Pago',
    pending_review_manual: 'Em revisão manual do Mercado Pago',
    pending_waiting_payment: 'Aguardando pagamento (Pix/boleto gerado)',
    pending_waiting_transfer: 'Aguardando transferência',
    cc_rejected_high_risk: 'Recusado pelo antifraude do Mercado Pago (alto risco)',
    cc_rejected_insufficient_amount: 'Saldo/limite insuficiente',
    cc_rejected_bad_filled_security_code: 'CVV errado',
    cc_rejected_bad_filled_date: 'Validade do cartão errada',
    cc_rejected_bad_filled_card_number: 'Número do cartão errado',
    cc_rejected_bad_filled_other: 'Dado do cartão errado',
    cc_rejected_call_for_authorize: 'Banco pediu autorização (cliente precisa ligar para o banco)',
    cc_rejected_card_disabled: 'Cartão desativado',
    cc_rejected_card_error: 'Erro no cartão',
    cc_rejected_duplicated_payment: 'Pagamento duplicado',
    cc_rejected_blacklist: 'Cartão em lista de bloqueio',
    cc_rejected_max_attempts: 'Tentativas demais com o cartão',
    cc_rejected_invalid_installments: 'Parcelamento não aceito pelo cartão',
    cc_rejected_other_reason: 'Recusado pelo banco (sem motivo informado)',
    cc_rejected_card_type_not_allowed: 'Tipo de cartão não aceito',
    cc_amount_rate_limit_exceeded: 'Limite de valor do meio de pagamento excedido',
    rejected_high_risk: 'Recusado por alto risco',
    rejected_by_bank: 'Recusado pelo banco',
    rejected_insufficient_data: 'Dados insuficientes do pagador',
    rejected_by_regulations: 'Recusado por regras do Mercado Pago',
    expired: 'Expirou sem pagar',
    by_collector: 'Cancelado pela pousada',
    by_payer: 'Cancelado pelo pagador',
    refunded: 'Estornado',
};

export function describeStatusDetail(statusDetail: string | null | undefined, status?: string | null) {
    const key = String(statusDetail || '').trim().toLowerCase();
    if (key && STATUS_DETAIL_LABELS[key]) return STATUS_DETAIL_LABELS[key];
    if (key) return key;
    return status ? String(status) : 'sem detalhe';
}

export type FunnelBooking = {
    id: string;
    status: string;
    createdAt: Date;
    hasPaymentOpened: boolean;
};

export type FunnelAttempt = {
    bookingId: string;
    status: string;
    statusDetail: string | null;
    installments: number | null;
    method: string | null;
    cardBrand: string | null;
    amount: number | null;
    createdAt: Date;
};

const PAID_BOOKING_STATUSES = new Set(['CONFIRMED', 'PAID']);

export function summarizePaymentFunnel(bookings: FunnelBooking[], attempts: FunnelAttempt[]) {
    const attemptsByBooking = new Map<string, FunnelAttempt[]>();
    for (const attempt of attempts) {
        const list = attemptsByBooking.get(attempt.bookingId) ?? [];
        list.push(attempt);
        attemptsByBooking.set(attempt.bookingId, list);
    }

    let opened = 0;
    let tried = 0;
    let paid = 0;
    let openedWithoutTrying = 0;
    let triedWithoutPaying = 0;
    for (const booking of bookings) {
        const bookingAttempts = attemptsByBooking.get(booking.id) ?? [];
        const isPaid = PAID_BOOKING_STATUSES.has(String(booking.status).toUpperCase())
            || bookingAttempts.some((a) => String(a.status).toLowerCase() === 'approved');
        const hasTried = bookingAttempts.length > 0;
        const hasOpened = booking.hasPaymentOpened || hasTried;
        if (hasOpened) opened += 1;
        if (hasTried) tried += 1;
        if (isPaid) paid += 1;
        if (hasOpened && !hasTried && !isPaid) openedWithoutTrying += 1;
        if (hasTried && !isPaid) triedWithoutPaying += 1;
    }

    const rejected = attempts.filter((a) => String(a.status).toLowerCase() === 'rejected');
    const reasons = new Map<string, { label: string; count: number }>();
    for (const attempt of rejected) {
        const key = String(attempt.statusDetail || 'sem_detalhe').toLowerCase();
        const entry = reasons.get(key) ?? { label: describeStatusDetail(attempt.statusDetail, attempt.status), count: 0 };
        entry.count += 1;
        reasons.set(key, entry);
    }

    const byInstallments = new Map<string, { approved: number; rejected: number }>();
    for (const attempt of attempts) {
        const status = String(attempt.status).toLowerCase();
        if (status !== 'approved' && status !== 'rejected') continue;
        const n = attempt.installments && attempt.installments > 1 ? attempt.installments : 1;
        const key = n === 1 ? 'à vista' : n <= 3 ? '2 a 3x' : n <= 6 ? '4 a 6x' : '7 a 12x';
        const entry = byInstallments.get(key) ?? { approved: 0, rejected: 0 };
        if (status === 'approved') entry.approved += 1;
        else entry.rejected += 1;
        byInstallments.set(key, entry);
    }

    return {
        created: bookings.length,
        opened,
        tried,
        paid,
        openedWithoutTrying,
        triedWithoutPaying,
        attemptsTotal: attempts.length,
        rejectedTotal: rejected.length,
        rejectionReasons: [...reasons.entries()]
            .map(([code, value]) => ({ code, ...value }))
            .sort((a, b) => b.count - a.count),
        byInstallments: ['à vista', '2 a 3x', '4 a 6x', '7 a 12x']
            .filter((key) => byInstallments.has(key))
            .map((key) => ({ installments: key, ...byInstallments.get(key)! })),
    };
}
