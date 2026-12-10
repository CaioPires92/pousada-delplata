/**
 * Registro do aceite dos documentos legais no momento da reserva.
 *
 * Por que isto existe: a caixinha "li e aceito" da tela de reserva era só validação de tela —
 * nada disso chegava ao servidor. Se um hóspede contestasse uma cobrança, não havia como provar
 * que ele aceitou, quando aceitou, nem qual texto estava no ar naquele dia. E os próprios termos
 * dizem que vale a versão "vigente no momento da reserva".
 *
 * Como funciona: o texto de cada página é congelado em `PolicyDocument` (uma linha por versão,
 * com o hash do conteúdo). Ao criar a reserva, grava-se uma `PolicyAcceptance` por documento
 * vigente, com data, IP e navegador. O texto nunca é reescrito: mudou a página, publica-se uma
 * versão nova com `scripts/reservas/db/capturar-politicas.js`.
 */
import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';

export const POLICY_SLUGS = ['termos-e-condicoes', 'politica-de-cancelamento', 'politica-de-privacidade'] as const;
export type PolicySlug = (typeof POLICY_SLUGS)[number];

type Db = PrismaClient | Prisma.TransactionClient;

export function hashPolicyContent(content: string) {
    return createHash('sha256').update(content, 'utf8').digest('hex');
}

/** O IP do hóspede atrás do proxy da Vercel. Pega só o primeiro da cadeia, que é o do cliente. */
export function clientIpFrom(headers: Headers) {
    const encadeado = headers.get('x-forwarded-for') ?? '';
    const primeiro = encadeado.split(',')[0]?.trim();
    return primeiro || headers.get('x-real-ip') || null;
}

export function userAgentFrom(headers: Headers) {
    return headers.get('user-agent')?.slice(0, 500) || null;
}

/** A versão mais recente de cada documento. Vazio = nenhuma política capturada ainda. */
export async function currentPolicyDocuments(db: Db) {
    const todos = await db.policyDocument.findMany({
        where: { slug: { in: [...POLICY_SLUGS] } },
        orderBy: [{ slug: 'asc' }, { publishedAt: 'desc' }, { capturedAt: 'desc' }],
        select: { id: true, slug: true, version: true, hash: true },
    });
    const porSlug = new Map<string, (typeof todos)[number]>();
    for (const doc of todos) if (!porSlug.has(doc.slug)) porSlug.set(doc.slug, doc);
    return [...porSlug.values()];
}

/**
 * Grava o aceite de todos os documentos vigentes para esta reserva.
 * Idempotente: repetir não duplica (o par bookingId+documentId é único), o que importa porque
 * uma reserva pendente pode ser reaproveitada.
 *
 * Nunca derruba a reserva: se não houver política capturada, devolve 0 e segue. Perder a venda
 * por causa do registro seria pior que o registro faltando — mas o aviso fica no log.
 */
export async function recordPolicyAcceptance(
    db: Db,
    bookingId: string,
    contexto: { ip?: string | null; userAgent?: string | null },
) {
    const documentos = await currentPolicyDocuments(db);
    if (documentos.length === 0) {
        console.warn('[policies] nenhuma versão de política no banco — aceite da reserva %s não registrado', bookingId);
        return 0;
    }
    if (documentos.length < POLICY_SLUGS.length) {
        console.warn('[policies] só %d de %d documentos têm versão no banco', documentos.length, POLICY_SLUGS.length);
    }
    const agora = new Date();
    let gravados = 0;
    for (const doc of documentos) {
        const existente = await db.policyAcceptance.findUnique({
            where: { bookingId_documentId: { bookingId, documentId: doc.id } },
            select: { id: true },
        });
        if (existente) continue;
        await db.policyAcceptance.create({
            data: {
                bookingId,
                documentId: doc.id,
                acceptedAt: agora,
                ip: contexto.ip ?? null,
                userAgent: contexto.userAgent ?? null,
            },
        });
        gravados += 1;
    }
    return gravados;
}
