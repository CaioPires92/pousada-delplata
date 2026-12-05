import { NextResponse } from 'next/server';

import { requireAdminAuth } from '@/lib/admin-auth';
import { isInstagramConfigured, isInstagramPublishEnabled } from '@/lib/instagram';
import prisma from '@/lib/prisma';
import {
    MAX_CAPTION_LENGTH,
    publishPost,
    publishabilityProblems,
    resolveMediaUrl,
    validateDraft,
    type SocialPostKind,
} from '@/lib/social-queue';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const LIST_LIMIT = 100;

/** P2002 do Prisma: violação de índice único. */
function isUniqueConstraintError(error: unknown) {
    return Boolean(error && typeof error === 'object' && 'code' in error && (error as { code?: string }).code === 'P2002');
}

/** Lista a fila (mais recentes primeiro) e o estado da configuração. */
export async function GET() {
    const auth = await requireAdminAuth();
    if (auth instanceof Response) return auth;

    const posts = await prisma.socialPost.findMany({
        orderBy: [{ scheduledAt: 'desc' }],
        take: LIST_LIMIT,
    });

    return NextResponse.json(
        {
            configured: isInstagramConfigured(),
            publishEnabled: isInstagramPublishEnabled(),
            posts,
        },
        { headers: { 'Cache-Control': 'no-store' } },
    );
}

type CreateBody = {
    kind?: string;
    caption?: string;
    firstComment?: string;
    mediaUrls?: unknown;
    scheduledAt?: string;
    source?: string;
    sourceUrl?: string;
    sourceKey?: string;
    status?: string;
};

/** Cria um post na fila. Nasce DRAFT: aprovar é um segundo passo, sempre humano. */
export async function POST(request: Request) {
    const auth = await requireAdminAuth();
    if (auth instanceof Response) return auth;

    let body: CreateBody;
    try {
        body = (await request.json()) as CreateBody;
    } catch {
        return NextResponse.json({ error: 'json_invalido' }, { status: 400 });
    }

    const kind = String(body.kind || '').toUpperCase() as SocialPostKind;
    const rawUrls = Array.isArray(body.mediaUrls) ? body.mediaUrls.map((item) => String(item)) : [];

    let mediaUrls: string[];
    try {
        mediaUrls = rawUrls.map((url) => resolveMediaUrl(url));
    } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : 'media_invalida' }, { status: 400 });
    }

    const caption = body.caption ? String(body.caption).slice(0, MAX_CAPTION_LENGTH) : null;
    const problems = validateDraft({ kind, mediaUrls, caption });
    if (problems.length > 0) return NextResponse.json({ error: 'rascunho_invalido', problems }, { status: 400 });

    const scheduledAt = body.scheduledAt ? new Date(body.scheduledAt) : new Date();
    if (Number.isNaN(scheduledAt.getTime())) return NextResponse.json({ error: 'data_invalida' }, { status: 400 });

    try {
        const post = await prisma.socialPost.create({
            data: {
                kind,
                caption,
                firstComment: body.firstComment ? String(body.firstComment).slice(0, 2200) : null,
                // Guarda o caminho como veio: a URL completa é montada na hora de publicar.
                mediaUrls: JSON.stringify(rawUrls),
                scheduledAt,
                status: 'DRAFT',
                source: body.source ? String(body.source).slice(0, 60) : 'manual',
                sourceUrl: body.sourceUrl ? String(body.sourceUrl).slice(0, 500) : null,
                sourceKey: body.sourceKey ? String(body.sourceKey).slice(0, 200) : null,
            },
        });
        return NextResponse.json({ post }, { status: 201 });
    } catch (error) {
        // `sourceKey` é único: chave repetida é conflito, não erro do servidor.
        if (isUniqueConstraintError(error)) {
            return NextResponse.json({ error: 'source_key_ja_existe' }, { status: 409 });
        }
        throw error;
    }
}

type PatchBody = {
    id?: string;
    action?: 'approve' | 'cancel' | 'back-to-draft' | 'publish-now' | 'reschedule' | 'edit';
    scheduledAt?: string;
    caption?: string;
    firstComment?: string;
};

/** Aprova, cancela, reagenda, edita a legenda ou publica na hora. */
export async function PATCH(request: Request) {
    const auth = await requireAdminAuth();
    if (auth instanceof Response) return auth;

    let body: PatchBody;
    try {
        body = (await request.json()) as PatchBody;
    } catch {
        return NextResponse.json({ error: 'json_invalido' }, { status: 400 });
    }

    const id = String(body.id || '');
    if (!id) return NextResponse.json({ error: 'id_ausente' }, { status: 400 });

    const post = await prisma.socialPost.findUnique({ where: { id } });
    if (!post) return NextResponse.json({ error: 'post_nao_encontrado' }, { status: 404 });
    if (post.status === 'PUBLISHED') return NextResponse.json({ error: 'post_ja_publicado' }, { status: 409 });

    switch (body.action) {
        case 'approve': {
            if (post.status === 'PUBLISHING') return NextResponse.json({ error: 'post_em_publicacao' }, { status: 409 });
            // Rascunho de agente nasce sem arte: aprovar assim deixaria o cron falhando em silêncio.
            const problems = publishabilityProblems(post);
            if (problems.length > 0) return NextResponse.json({ error: 'post_incompleto', problems }, { status: 400 });
            const updated = await prisma.socialPost.update({
                where: { id },
                data: { status: 'APPROVED', lastError: null },
            });
            return NextResponse.json({ post: updated });
        }
        case 'cancel': {
            const updated = await prisma.socialPost.update({ where: { id }, data: { status: 'CANCELED' } });
            return NextResponse.json({ post: updated });
        }
        case 'back-to-draft': {
            const updated = await prisma.socialPost.update({
                where: { id },
                data: { status: 'DRAFT', attempts: 0, lastError: null },
            });
            return NextResponse.json({ post: updated });
        }
        case 'reschedule': {
            const scheduledAt = body.scheduledAt ? new Date(body.scheduledAt) : null;
            if (!scheduledAt || Number.isNaN(scheduledAt.getTime())) {
                return NextResponse.json({ error: 'data_invalida' }, { status: 400 });
            }
            const updated = await prisma.socialPost.update({ where: { id }, data: { scheduledAt } });
            return NextResponse.json({ post: updated });
        }
        case 'edit': {
            const updated = await prisma.socialPost.update({
                where: { id },
                data: {
                    caption: body.caption === undefined ? post.caption : String(body.caption).slice(0, MAX_CAPTION_LENGTH),
                    firstComment:
                        body.firstComment === undefined ? post.firstComment : String(body.firstComment).slice(0, 2200),
                },
            });
            return NextResponse.json({ post: updated });
        }
        case 'publish-now': {
            if (!isInstagramPublishEnabled()) {
                return NextResponse.json({ error: 'publicacao_desligada' }, { status: 503 });
            }
            // Post já em publicação não pode ser reaprovado: isso anularia a trava do
            // `publishPost` e o cron e o admin publicariam o mesmo post duas vezes.
            if (post.status === 'PUBLISHING') return NextResponse.json({ error: 'post_em_publicacao' }, { status: 409 });
            const problems = publishabilityProblems(post);
            if (problems.length > 0) return NextResponse.json({ error: 'post_incompleto', problems }, { status: 400 });
            // Publicar na hora é aprovar com data de agora e chamar o mesmo caminho do cron.
            // `updateMany` com o status esperado evita a corrida com o cron entre a leitura e aqui.
            const taken = await prisma.socialPost.updateMany({
                where: { id, status: { not: 'PUBLISHING' } },
                data: { status: 'APPROVED', scheduledAt: new Date(), lastError: null },
            });
            if (taken.count === 0) return NextResponse.json({ error: 'post_em_publicacao' }, { status: 409 });
            const outcome = await publishPost(id);
            const refreshed = await prisma.socialPost.findUnique({ where: { id } });
            return NextResponse.json({ post: refreshed, outcome }, { status: outcome.ok ? 200 : 502 });
        }
        default:
            return NextResponse.json({ error: 'acao_invalida' }, { status: 400 });
    }
}
