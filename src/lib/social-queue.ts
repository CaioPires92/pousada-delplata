/**
 * Fila de publicações das redes sociais.
 *
 * Regra de ouro: só sai do site o que alguém marcou como APPROVED no `/admin/social`.
 * Rascunho criado por agente (agenda da cidade) nasce DRAFT e fica parado até a aprovação.
 */

import prisma from '@/lib/prisma';
import {
    InstagramApiError,
    commentOnMedia,
    createCarouselContainer,
    createCarouselItemContainer,
    createImageContainer,
    createStoryContainer,
    getInstagramConfig,
    getPermalink,
    getRemainingQuota,
    isInstagramPublishEnabled,
    publishContainer,
    waitForContainer,
} from '@/lib/instagram';
import { opsLog } from '@/lib/ops-log';

export type SocialPostKind = 'IMAGE' | 'CAROUSEL' | 'STORY';
export type SocialPostStatus = 'DRAFT' | 'APPROVED' | 'PUBLISHING' | 'PUBLISHED' | 'FAILED' | 'CANCELED';

export const MAX_CAROUSEL_ITEMS = 10;
export const MAX_CAPTION_LENGTH = 2200;
/** Depois disso o post para de ser tentado e espera alguém olhar. */
export const MAX_ATTEMPTS = 3;
/** Tempo total de espera pelo processamento da mídia, dentro dos 60 s da rota do cron. */
export const PUBLISH_BUDGET_MS = 40_000;
/**
 * Depois disso, um post parado em PUBLISHING é considerado abandonado (a função morreu no meio:
 * timeout, deploy) e volta para a fila. Bem maior que o orçamento de publicação, para nunca
 * competir com uma publicação que ainda está rodando.
 */
export const PUBLISHING_STALE_MS = 10 * 60 * 1000;

const FALLBACK_SITE_URL = 'https://www.pousadadelplata.com.br';

export function getPublicSiteUrl() {
    const raw = String(process.env.NEXT_PUBLIC_SITE_URL || process.env.SITE_URL || FALLBACK_SITE_URL).trim();
    return raw.replace(/\/$/, '');
}

/**
 * A Graph API baixa a imagem de uma URL pública. Aceitamos caminho relativo do próprio site
 * (`/social/natal/capa.png`) e completamos com o domínio; URL de outro domínio é recusada,
 * para o agente nunca publicar arquivo hospedado fora do nosso controle.
 */
export function resolveMediaUrl(value: string): string {
    const trimmed = String(value || '').trim();
    if (!trimmed) throw new Error('media_url_vazia');
    const site = getPublicSiteUrl();
    if (trimmed.startsWith('/')) return `${site}${trimmed}`;
    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        throw new Error(`media_url_invalida: ${trimmed}`);
    }
    if (parsed.protocol !== 'https:') throw new Error('media_url_precisa_ser_https');
    if (parsed.origin !== new URL(site).origin) throw new Error('media_url_fora_do_site');
    return parsed.toString();
}

export function parseMediaUrls(raw: string): string[] {
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        throw new Error('media_urls_invalidas');
    }
    if (!Array.isArray(parsed) || parsed.length === 0) throw new Error('media_urls_vazias');
    return parsed.map((item) => resolveMediaUrl(String(item)));
}

export function validateDraft(input: { kind: string; mediaUrls: string[]; caption?: string | null }) {
    const errors: string[] = [];
    if (!['IMAGE', 'CAROUSEL', 'STORY'].includes(input.kind)) errors.push('kind_invalido');
    if (input.mediaUrls.length === 0) errors.push('sem_midia');
    if (input.kind === 'CAROUSEL' && input.mediaUrls.length < 2) errors.push('carrossel_precisa_2_itens');
    if (input.mediaUrls.length > MAX_CAROUSEL_ITEMS) errors.push('carrossel_passa_de_10_itens');
    if ((input.kind === 'IMAGE' || input.kind === 'STORY') && input.mediaUrls.length !== 1) errors.push('precisa_1_midia');
    if ((input.caption || '').length > MAX_CAPTION_LENGTH) errors.push('legenda_muito_longa');
    if (input.kind === 'STORY' && input.caption) errors.push('story_nao_tem_legenda');
    return errors;
}

/**
 * Erros que impedem publicar. Usado na aprovação: rascunho de agente nasce sem arte,
 * e aprovar sem escolher a arte deixaria o cron falhando em silêncio.
 */
export function publishabilityProblems(post: { kind: string; mediaUrls: string; caption: string | null }) {
    let mediaUrls: string[];
    try {
        mediaUrls = parseMediaUrls(post.mediaUrls);
    } catch (error) {
        return [error instanceof Error ? error.message : 'media_invalida'];
    }
    return validateDraft({ kind: post.kind, mediaUrls, caption: post.caption });
}

type PublishOutcome =
    | { id: string; ok: true; igMediaId: string; permalink: string | null }
    | { id: string; ok: false; error: string; willRetry: boolean };

/**
 * Devolve à fila os posts que ficaram parados em PUBLISHING: sinal de que o processo morreu no
 * meio (timeout de 60 s da função, deploy). Sem isto o post nunca mais seria tentado, porque a
 * busca da fila só olha APPROVED, e o admin não mostra ação para PUBLISHING.
 */
export async function requeueStalePublishing({ now = new Date() }: { now?: Date } = {}) {
    const limit = new Date(now.getTime() - PUBLISHING_STALE_MS);
    const stale = await prisma.socialPost.updateMany({
        where: { status: 'PUBLISHING', OR: [{ publishingSince: { lt: limit } }, { publishingSince: null }] },
        data: { status: 'APPROVED', publishingSince: null, lastError: 'publicacao_interrompida' },
    });
    if (stale.count > 0) opsLog('warn', 'SOCIAL_PUBLISHING_REQUEUED', { count: stale.count });
    return stale.count;
}

/** Publica UM post já aprovado. Exportada para o cron e para o botão "publicar agora" do admin. */
export async function publishPost(postId: string, { deadline }: { deadline?: number } = {}): Promise<PublishOutcome> {
    const config = getInstagramConfig();
    if (!config) return { id: postId, ok: false, error: 'instagram_nao_configurado', willRetry: false };

    // Trava otimista: só pega o post se ele ainda estiver APPROVED, para dois gatilhos
    // simultâneos (cron e admin) não publicarem a mesma coisa duas vezes.
    const claimed = await prisma.socialPost.updateMany({
        where: { id: postId, status: 'APPROVED' },
        data: { status: 'PUBLISHING', publishingSince: new Date(), attempts: { increment: 1 } },
    });
    if (claimed.count === 0) return { id: postId, ok: false, error: 'post_nao_esta_aprovado', willRetry: false };

    const post = await prisma.socialPost.findUnique({ where: { id: postId } });
    if (!post) return { id: postId, ok: false, error: 'post_sumiu', willRetry: false };

    try {
        const mediaUrls = parseMediaUrls(post.mediaUrls);
        const problems = validateDraft({ kind: post.kind, mediaUrls, caption: post.caption });
        if (problems.length > 0) throw new Error(problems.join(','));

        // A rota do cron tem 60 s. Todas as esperas dividem o mesmo orçamento — inclusive entre
        // posts diferentes da mesma rodada (`deadline` vem de quem chamou) — para o carrossel
        // não estourar o limite e ser cortado no meio da publicação.
        const ownDeadline = Date.now() + PUBLISH_BUDGET_MS;
        const effectiveDeadline = deadline === undefined ? ownDeadline : Math.min(deadline, ownDeadline);

        let containerId: string;
        if (post.kind === 'CAROUSEL') {
            const children: string[] = [];
            for (const url of mediaUrls) {
                const child = await createCarouselItemContainer(config, url);
                await waitForContainer(config, child, { deadline: effectiveDeadline });
                children.push(child);
            }
            containerId = await createCarouselContainer(config, children, post.caption || undefined);
        } else if (post.kind === 'STORY') {
            containerId = await createStoryContainer(config, mediaUrls[0]);
        } else {
            containerId = await createImageContainer(config, mediaUrls[0], post.caption || undefined);
        }

        await waitForContainer(config, containerId, { deadline: effectiveDeadline });
        const igMediaId = await publishContainer(config, containerId);
        const permalink = await getPermalink(config, igMediaId);

        if (post.firstComment) {
            try {
                await commentOnMedia(config, igMediaId, post.firstComment);
            } catch (error) {
                // O post está no ar: o comentário que falhou vira aviso, não falha.
                opsLog('warn', 'SOCIAL_FIRST_COMMENT_FAILED', {
                    postId: post.id,
                    message: error instanceof Error ? error.message : String(error),
                });
            }
        }

        await prisma.socialPost.update({
            where: { id: post.id },
            data: {
                status: 'PUBLISHED',
                igMediaId,
                permalink,
                publishedAt: new Date(),
                publishingSince: null,
                lastError: null,
            },
        });
        opsLog('info', 'SOCIAL_POST_PUBLISHED', { postId: post.id, kind: post.kind, igMediaId });
        return { id: post.id, ok: true, igMediaId, permalink };
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const status = error instanceof InstagramApiError ? error.status : null;
        // Só erro do lado da Meta (rede, limite, 5xx) merece nova tentativa. Erro nosso
        // (validação, banco) repetiria com o mesmo resultado, então vai direto para FAILED.
        const retryable = status !== null && (status === 0 || status === 429 || status >= 500);
        const willRetry = retryable && post.attempts < MAX_ATTEMPTS;
        await prisma.socialPost.update({
            where: { id: post.id },
            data: { status: willRetry ? 'APPROVED' : 'FAILED', publishingSince: null, lastError: message.slice(0, 500) },
        });
        opsLog('error', 'SOCIAL_POST_FAILED', { postId: post.id, kind: post.kind, status, message, willRetry });
        return { id: post.id, ok: false, error: message, willRetry };
    }
}

/**
 * Publica tudo que está aprovado e com horário vencido. Chamada pelo cron.
 *
 * `runBudgetMs` é o tempo da rodada INTEIRA, não de cada post: a rota do cron tem 60 s, e sem
 * um teto compartilhado cinco posts lentos seriam cortados no meio da publicação.
 */
export async function publishDuePosts({
    now = new Date(),
    limit = 5,
    runBudgetMs = PUBLISH_BUDGET_MS,
}: { now?: Date; limit?: number; runBudgetMs?: number } = {}) {
    if (!isInstagramPublishEnabled()) {
        return { enabled: false as const, published: 0, failed: 0, requeued: 0, results: [] as PublishOutcome[] };
    }

    // Antes de tudo: devolver à fila o que ficou preso numa rodada anterior.
    const requeued = await requeueStalePublishing({ now });

    const config = getInstagramConfig();
    const remainingQuota = config ? await getRemainingQuota(config) : null;
    if (remainingQuota !== null && remainingQuota <= 0) {
        opsLog('warn', 'SOCIAL_QUOTA_EXHAUSTED', {});
        return {
            enabled: true as const,
            published: 0,
            failed: 0,
            requeued,
            quota: remainingQuota,
            results: [] as PublishOutcome[],
        };
    }

    const effectiveLimit = remainingQuota === null ? limit : Math.min(limit, remainingQuota);
    const due = await prisma.socialPost.findMany({
        where: { status: 'APPROVED', scheduledAt: { lte: now } },
        orderBy: { scheduledAt: 'asc' },
        take: effectiveLimit,
        select: { id: true },
    });

    const runDeadline = Date.now() + runBudgetMs;
    const results: PublishOutcome[] = [];
    let skippedForTime = 0;
    for (const row of due) {
        // Sem tempo sobrando, o post fica para a próxima rodada (daqui a 15 min) em vez de
        // entrar em PUBLISHING e ser cortado pela metade.
        if (Date.now() >= runDeadline) {
            skippedForTime += 1;
            continue;
        }
        results.push(await publishPost(row.id, { deadline: runDeadline }));
    }
    if (skippedForTime > 0) opsLog('info', 'SOCIAL_RUN_BUDGET_REACHED', { skipped: skippedForTime });

    return {
        enabled: true as const,
        published: results.filter((result) => result.ok).length,
        failed: results.filter((result) => !result.ok).length,
        requeued,
        skippedForTime,
        quota: remainingQuota,
        results,
    };
}
