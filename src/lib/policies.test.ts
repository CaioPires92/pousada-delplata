import { describe, expect, it, vi } from 'vitest';

import { clientIpFrom, recordPolicyAcceptance, userAgentFrom } from './policies';

type DocRow = { id: string; slug: string; version: string; hash: string; publishedAt: string };

/**
 * Banco de mentira com o pouco que `recordPolicyAcceptance` usa, imitando as travas reais:
 * `findMany` devolve na mesma ordem do banco (slug asc, publishedAt desc) e `create` estoura
 * se o par bookingId+documentId repetir, como o índice único faria.
 */
function fakeDb(documentos: DocRow[]) {
    const aceites: Array<{ bookingId: string; documentId: string; ip: string | null; userAgent: string | null }> = [];
    const achar = (bookingId: string, documentId: string) =>
        aceites.find((a) => a.bookingId === bookingId && a.documentId === documentId) ?? null;
    return {
        aceites,
        policyDocument: {
            findMany: vi.fn(async () =>
                [...documentos].sort((a, b) =>
                    a.slug === b.slug ? b.publishedAt.localeCompare(a.publishedAt) : a.slug.localeCompare(b.slug),
                ),
            ),
        },
        policyAcceptance: {
            findUnique: vi.fn(async ({ where }: any) =>
                achar(where.bookingId_documentId.bookingId, where.bookingId_documentId.documentId),
            ),
            create: vi.fn(async ({ data }: any) => {
                if (achar(data.bookingId, data.documentId)) {
                    throw new Error('UNIQUE constraint failed: PolicyAcceptance.bookingId, PolicyAcceptance.documentId');
                }
                aceites.push(data);
                return data;
            }),
        },
    };
}

const DOCS_VIGENTES: DocRow[] = [
    { id: 'doc-termos-v2', slug: 'termos-e-condicoes', version: '2026-12-05', hash: 'h2', publishedAt: '2026-12-05' },
    { id: 'doc-termos-v1', slug: 'termos-e-condicoes', version: '2026-10-01', hash: 'h1', publishedAt: '2026-10-01' },
    { id: 'doc-cancel', slug: 'politica-de-cancelamento', version: '2026-12-05', hash: 'h3', publishedAt: '2026-12-05' },
    { id: 'doc-privac', slug: 'politica-de-privacidade', version: '2026-10-01', hash: 'h4', publishedAt: '2026-10-01' },
];

describe('recordPolicyAcceptance', () => {
    it('grava um aceite por documento vigente, com IP e navegador, e ignora a versão antiga', async () => {
        const db = fakeDb(DOCS_VIGENTES);

        const gravados = await recordPolicyAcceptance(db as any, 'booking-1', {
            ip: '203.0.113.9',
            userAgent: 'Mozilla/5.0 (teste)',
        });

        expect(gravados).toBe(3);
        expect(db.aceites.map((a) => a.documentId).sort()).toEqual(['doc-cancel', 'doc-privac', 'doc-termos-v2']);
        expect(db.aceites.every((a) => a.ip === '203.0.113.9' && a.userAgent === 'Mozilla/5.0 (teste)')).toBe(true);
    });

    it('repetir na mesma reserva não duplica (reserva pendente reaproveitada)', async () => {
        const db = fakeDb(DOCS_VIGENTES);

        await recordPolicyAcceptance(db as any, 'booking-1', { ip: '203.0.113.9', userAgent: 'nav' });
        const segunda = await recordPolicyAcceptance(db as any, 'booking-1', { ip: '198.51.100.7', userAgent: 'outro' });

        expect(segunda).toBe(0);
        expect(db.aceites).toHaveLength(3);
        // O registro continua sendo o do primeiro aceite: nada é reescrito.
        expect(db.aceites.every((a) => a.ip === '203.0.113.9')).toBe(true);
    });

    it('sem documento no banco devolve 0 e não derruba a reserva', async () => {
        const db = fakeDb([]);
        const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});

        await expect(recordPolicyAcceptance(db as any, 'booking-1', { ip: null, userAgent: null })).resolves.toBe(0);

        expect(db.policyAcceptance.create).not.toHaveBeenCalled();
        expect(aviso).toHaveBeenCalled();
        aviso.mockRestore();
    });
});

describe('contexto do aceite', () => {
    it('pega o primeiro IP da cadeia do x-forwarded-for', () => {
        const headers = new Headers({ 'x-forwarded-for': '203.0.113.9, 70.41.3.18, 150.172.238.178' });
        expect(clientIpFrom(headers)).toBe('203.0.113.9');
    });

    it('cai no x-real-ip quando não há cadeia, e aceita não ter IP', () => {
        expect(clientIpFrom(new Headers({ 'x-real-ip': '198.51.100.7' }))).toBe('198.51.100.7');
        expect(clientIpFrom(new Headers())).toBeNull();
    });

    it('corta o user agent em 500 caracteres', () => {
        const headers = new Headers({ 'user-agent': 'a'.repeat(900) });
        expect(userAgentFrom(headers)).toHaveLength(500);
    });
});
