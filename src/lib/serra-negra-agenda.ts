/**
 * Agente de pauta: lê a agenda pública de eventos da Prefeitura de Serra Negra e cria
 * RASCUNHOS de post ligando o evento à pousada.
 *
 * O que ele NÃO faz, de propósito: baixar foto de terceiro e republicar. Isso seria conteúdo
 * com direito autoral de outra pessoa, e raspar o Instagram dos outros vai contra os termos da
 * Meta (quem leva a punição é a conta da pousada). O rascunho nasce sem mídia: a arte é nossa,
 * escolhida na hora de aprovar, em `/admin/social`.
 */

import prisma from '@/lib/prisma';
import { opsLog } from '@/lib/ops-log';

const AGENDA_URL = 'https://www.serranegra.sp.gov.br/eventos';
// Pega o link e TODO o conteúdo até `</a>`: o título costuma vir dentro de um <h3>,
// e parar no primeiro `<` deixaria o título de fora.
const EVENT_LINK = /href="([^"]*\/eventos\/[^"]+)"[^>]*>([\s\S]{0,500}?)<\/a>/gi;
const MAX_DRAFTS_PER_RUN = 5;

export type AgendaEvent = { title: string; url: string; slug: string };

function decodeEntities(value: string) {
    return value
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>');
}

function cleanTitle(raw: string) {
    return decodeEntities(raw.replace(/<[^>]*>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim();
}

/** Extrai os eventos dos links da página. Sem dependência de HTML específico: só `/eventos/<slug>`. */
export function parseAgendaHtml(html: string, baseUrl = AGENDA_URL): AgendaEvent[] {
    const found = new Map<string, AgendaEvent>();
    for (const match of html.matchAll(EVENT_LINK)) {
        const href = match[1];
        const title = cleanTitle(match[2] || '');
        if (!title || title.length < 8) continue;
        let url: URL;
        try {
            url = new URL(href, baseUrl);
        } catch {
            continue;
        }
        const slug = url.pathname.split('/').filter(Boolean).pop() || '';
        if (!slug || slug === 'eventos') continue;
        if (found.has(slug)) continue;
        found.set(slug, { title, url: url.toString(), slug });
    }
    return [...found.values()];
}

/**
 * Legenda sugerida: fala do evento da cidade e puxa para a reserva direta.
 * É sugestão — quem aprova lê e ajusta.
 */
export function buildDraftCaption(event: AgendaEvent) {
    return [
        `📍 ${event.title}`,
        '',
        'Serra Negra não para — e quem está hospedado na Delplata vê tudo isso a poucos minutos da pousada,',
        'com piscina, playground e café da manhã esperando na volta.',
        '',
        'Veja as datas livres e reserve direto em pousadadelplata.com.br:',
        'no site oficial o preço já sai com desconto que nenhum outro canal tem.',
        '',
        '#SerraNegra #PousadaDelplata #CircuitoDasAguas #TurismoSerraNegra',
    ].join('\n');
}

export type AgendaSyncResult = {
    checked: number;
    created: { slug: string; title: string }[];
    skipped: number;
};

/**
 * Busca a agenda e cria rascunhos para eventos ainda não vistos.
 * `sourceKey` único na tabela garante que o mesmo evento não vira dois rascunhos.
 */
export async function syncSerraNegraAgenda({
    fetchImpl = fetch,
    now = new Date(),
    maxDrafts = MAX_DRAFTS_PER_RUN,
}: { fetchImpl?: typeof fetch; now?: Date; maxDrafts?: number } = {}): Promise<AgendaSyncResult> {
    const response = await fetchImpl(AGENDA_URL, {
        headers: { Accept: 'text/html' },
        cache: 'no-store',
    });
    if (!response.ok) throw new Error(`agenda_http_${response.status}`);

    const events = parseAgendaHtml(await response.text());
    const created: { slug: string; title: string }[] = [];
    let skipped = 0;

    for (const event of events) {
        if (created.length >= maxDrafts) break;
        const sourceKey = `serra-negra:${event.slug}`;
        const existing = await prisma.socialPost.findUnique({ where: { sourceKey } });
        if (existing) {
            skipped += 1;
            continue;
        }
        try {
            await prisma.socialPost.create({
                data: {
                    kind: 'IMAGE',
                    caption: buildDraftCaption(event),
                    // Sem mídia: a arte é escolhida na aprovação. Rascunho sem foto não publica.
                    mediaUrls: JSON.stringify([]),
                    scheduledAt: now,
                    status: 'DRAFT',
                    source: 'agenda-serra-negra',
                    sourceUrl: event.url,
                    sourceKey,
                },
            });
            created.push({ slug: event.slug, title: event.title });
        } catch (error) {
            // Duas rodadas ao mesmo tempo podem tentar o mesmo evento: a chave única resolve,
            // e aqui só contamos como já visto em vez de derrubar a leitura da agenda.
            if (error && typeof error === 'object' && (error as { code?: string }).code === 'P2002') {
                skipped += 1;
                continue;
            }
            throw error;
        }
    }

    opsLog('info', 'SOCIAL_AGENDA_SYNCED', { checked: events.length, created: created.length, skipped });
    return { checked: events.length, created, skipped };
}
