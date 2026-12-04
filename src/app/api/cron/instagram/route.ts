import crypto from 'node:crypto';
import { NextResponse } from 'next/server';

import { isInstagramConfigured, isInstagramPublishEnabled } from '@/lib/instagram';
import { opsLog } from '@/lib/ops-log';
import { syncSerraNegraAgenda } from '@/lib/serra-negra-agenda';
import { publishDuePosts } from '@/lib/social-queue';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

function isAuthorized(request: Request) {
    const secret = String(process.env.CRON_SECRET || '');
    if (!secret) return 'missing' as const;
    const received = String(request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const a = Buffer.from(received);
    const b = Buffer.from(secret);
    return a.length === b.length && crypto.timingSafeEqual(a, b) ? ('ok' as const) : ('denied' as const);
}

const MAX_LIMIT = 10;

/**
 * Publica no Instagram o que já está aprovado e com horário vencido.
 * Protegida por `Authorization: Bearer $CRON_SECRET`, igual aos outros crons.
 * Quem chama: GitHub Actions a cada 15 min (`.github/workflows/instagram-publisher.yml`).
 *
 * Desligado por padrão: sem `INSTAGRAM_PUBLISH_ENABLED=true` a rota responde 503 e não publica nada.
 */
export async function GET(request: Request) {
    const auth = isAuthorized(request);
    if (auth === 'missing') return NextResponse.json({ error: 'CRON_SECRET_NOT_CONFIGURED' }, { status: 503 });
    if (auth === 'denied') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const watchAgenda = process.env.SOCIAL_AGENDA_WATCH_ENABLED === 'true';
    const canPublish = isInstagramPublishEnabled();
    if (!watchAgenda && !canPublish) {
        return NextResponse.json(
            { error: isInstagramConfigured() ? 'INSTAGRAM_PUBLISH_DISABLED' : 'INSTAGRAM_NOT_CONFIGURED' },
            { status: 503 },
        );
    }

    const limitParam = Number.parseInt(new URL(request.url).searchParams.get('limit') || '', 10);
    const limit = Number.isFinite(limitParam) && limitParam >= 1 && limitParam <= MAX_LIMIT ? limitParam : 5;

    try {
        // Primeiro a pauta (só cria rascunho, não publica), depois o que já está aprovado.
        // Falha ao ler a agenda da cidade não pode impedir a publicação do que já foi aprovado.
        let agenda: Awaited<ReturnType<typeof syncSerraNegraAgenda>> | { error: string } | undefined;
        if (watchAgenda) {
            try {
                agenda = await syncSerraNegraAgenda();
            } catch (error) {
                agenda = { error: error instanceof Error ? error.message : String(error) };
                opsLog('warn', 'SOCIAL_AGENDA_SYNC_FAILED', { message: agenda.error });
            }
        }

        if (!canPublish) return NextResponse.json({ ok: true, published: 0, enabled: false, agenda });

        const result = await publishDuePosts({ limit });
        if (result.failed > 0) {
            // Devolve 502 para a falha aparecer no GitHub Actions em vez de passar como sucesso.
            return NextResponse.json({ ok: false, ...result, agenda }, { status: 502 });
        }
        return NextResponse.json({ ok: true, ...result, agenda });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        opsLog('error', 'SOCIAL_CRON_FAILED', { message });
        return NextResponse.json({ error: 'SOCIAL_CRON_FAILED', message }, { status: 502 });
    }
}
