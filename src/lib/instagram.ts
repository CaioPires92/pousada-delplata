/**
 * Cliente da Instagram Graph API (publicação no perfil da pousada).
 *
 * Caminho oficial da Meta: a conta precisa ser Comercial/Criador, ligada a uma Página do Facebook,
 * e o token tem que ter `instagram_business_content_publish`. A API NÃO repassa conteúdo de
 * terceiros: só publica mídia hospedada numa URL pública nossa (usamos `/public/social/...`,
 * servido pelo próprio site).
 *
 * Publicar é sempre em dois passos: cria o contêiner e depois publica o contêiner.
 */

const DEFAULT_GRAPH_VERSION = 'v21.0';

export class InstagramApiError extends Error {
    readonly status: number;
    readonly code?: number;
    readonly subcode?: number;

    constructor(message: string, status: number, code?: number, subcode?: number) {
        super(message);
        this.name = 'InstagramApiError';
        this.status = status;
        this.code = code;
        this.subcode = subcode;
    }
}

export type InstagramConfig = {
    accountId: string;
    accessToken: string;
    graphVersion: string;
};

/** Lê a configuração do ambiente. Devolve null quando falta alguma variável. */
export function getInstagramConfig(): InstagramConfig | null {
    const accountId = String(process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID || '').trim();
    const accessToken = String(process.env.INSTAGRAM_ACCESS_TOKEN || '').trim();
    if (!accountId || !accessToken) return null;
    return {
        accountId,
        accessToken,
        graphVersion: String(process.env.INSTAGRAM_GRAPH_VERSION || DEFAULT_GRAPH_VERSION).trim() || DEFAULT_GRAPH_VERSION,
    };
}

export function isInstagramConfigured() {
    return getInstagramConfig() !== null;
}

/** Publicação automática só acontece com a chave ligada E a conta configurada. */
export function isInstagramPublishEnabled() {
    return process.env.INSTAGRAM_PUBLISH_ENABLED === 'true' && isInstagramConfigured();
}

type GraphResponse = Record<string, unknown>;

async function graphRequest(
    config: InstagramConfig,
    path: string,
    { method = 'GET', params = {} }: { method?: 'GET' | 'POST'; params?: Record<string, string> },
): Promise<GraphResponse> {
    const url = new URL(`https://graph.facebook.com/${config.graphVersion}/${path}`);
    const body = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
        if (value === undefined || value === null || value === '') continue;
        if (method === 'GET') url.searchParams.set(key, value);
        else body.set(key, value);
    }
    // Em POST o token vai no corpo (não aparece em log de proxy); em GET a Graph API só aceita na query.
    if (method === 'GET') url.searchParams.set('access_token', config.accessToken);
    else body.set('access_token', config.accessToken);

    let response: Response;
    try {
        response = await fetch(url.toString(), {
            method,
            headers: method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : undefined,
            body: method === 'POST' ? body.toString() : undefined,
            cache: 'no-store',
        });
    } catch (error) {
        // Falha de rede vira InstagramApiError com status 0: é o que a fila usa para decidir
        // que vale tentar de novo (erro nosso, de validação ou banco, não vale).
        throw new InstagramApiError(error instanceof Error ? error.message : 'Falha de rede ao falar com o Instagram.', 0);
    }

    const text = await response.text();
    let payload: GraphResponse = {};
    try {
        payload = text ? (JSON.parse(text) as GraphResponse) : {};
    } catch {
        payload = {};
    }

    if (!response.ok) {
        const error = (payload.error || {}) as { message?: string; code?: number; error_subcode?: number };
        throw new InstagramApiError(
            error.message || `Instagram respondeu ${response.status}`,
            response.status,
            error.code,
            error.error_subcode,
        );
    }
    return payload;
}

function requireId(payload: GraphResponse, what: string): string {
    const id = payload.id;
    if (typeof id !== 'string' || !id) throw new InstagramApiError(`Instagram não devolveu o id ${what}.`, 502);
    return id;
}

/** Cria o contêiner de uma foto do feed. */
export async function createImageContainer(config: InstagramConfig, imageUrl: string, caption?: string) {
    const payload = await graphRequest(config, `${config.accountId}/media`, {
        method: 'POST',
        params: { image_url: imageUrl, caption: caption || '' },
    });
    return requireId(payload, 'do contêiner da imagem');
}

/** Cria o contêiner de um item do carrossel (sem legenda: a legenda fica no contêiner pai). */
export async function createCarouselItemContainer(config: InstagramConfig, imageUrl: string) {
    const payload = await graphRequest(config, `${config.accountId}/media`, {
        method: 'POST',
        params: { image_url: imageUrl, is_carousel_item: 'true' },
    });
    return requireId(payload, 'do item do carrossel');
}

/** Junta os itens já criados num contêiner de carrossel. */
export async function createCarouselContainer(config: InstagramConfig, childrenIds: string[], caption?: string) {
    const payload = await graphRequest(config, `${config.accountId}/media`, {
        method: 'POST',
        params: { media_type: 'CAROUSEL', children: childrenIds.join(','), caption: caption || '' },
    });
    return requireId(payload, 'do carrossel');
}

/** Cria o contêiner de um story (imagem). Story não aceita legenda. */
export async function createStoryContainer(config: InstagramConfig, imageUrl: string) {
    const payload = await graphRequest(config, `${config.accountId}/media`, {
        method: 'POST',
        params: { image_url: imageUrl, media_type: 'STORIES' },
    });
    return requireId(payload, 'do story');
}

export type ContainerStatus = 'EXPIRED' | 'ERROR' | 'FINISHED' | 'IN_PROGRESS' | 'PUBLISHED' | 'UNKNOWN';

/** Estado do contêiner: a Meta baixa a imagem de forma assíncrona antes de deixar publicar. */
export async function getContainerStatus(config: InstagramConfig, containerId: string): Promise<ContainerStatus> {
    const payload = await graphRequest(config, containerId, { params: { fields: 'status_code' } });
    const status = typeof payload.status_code === 'string' ? payload.status_code : 'UNKNOWN';
    return status as ContainerStatus;
}

/**
 * Espera o contêiner ficar pronto. A Meta recomenda consultar a cada poucos segundos;
 * o padrão aqui cabe no `maxDuration` da rota (60 s).
 */
export async function waitForContainer(
    config: InstagramConfig,
    containerId: string,
    {
        attempts = 10,
        intervalMs = 3000,
        // Orçamento de tempo compartilhado: um carrossel espera 4 contêineres (3 itens + o pai)
        // e a rota do cron tem 60 s no total. Sem isso, a função sozinha já estouraria o limite.
        deadline,
        sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
    }: { attempts?: number; intervalMs?: number; deadline?: number; sleep?: (ms: number) => Promise<unknown> } = {},
): Promise<ContainerStatus> {
    let status: ContainerStatus = 'UNKNOWN';
    for (let attempt = 0; attempt < attempts; attempt += 1) {
        status = await getContainerStatus(config, containerId);
        if (status === 'FINISHED' || status === 'PUBLISHED') return status;
        if (status === 'ERROR' || status === 'EXPIRED') {
            throw new InstagramApiError(`Instagram não processou a mídia (status ${status}).`, 502);
        }
        if (deadline !== undefined && Date.now() + intervalMs > deadline) break;
        await sleep(intervalMs);
    }
    // 504: dá para tentar de novo. O contêiner continua lá e a próxima rodada reaproveita o caminho.
    throw new InstagramApiError(`Instagram ainda processava a mídia (status ${status}).`, 504);
}

/** Publica um contêiner pronto e devolve o id da mídia. */
export async function publishContainer(config: InstagramConfig, containerId: string) {
    const payload = await graphRequest(config, `${config.accountId}/media_publish`, {
        method: 'POST',
        params: { creation_id: containerId },
    });
    return requireId(payload, 'da publicação');
}

/** Link público do post, para guardar junto da fila. */
export async function getPermalink(config: InstagramConfig, mediaId: string) {
    try {
        const payload = await graphRequest(config, mediaId, { params: { fields: 'permalink' } });
        return typeof payload.permalink === 'string' ? payload.permalink : null;
    } catch {
        // O post já foi: não ter o link não é motivo para marcar falha.
        return null;
    }
}

/** Primeiro comentário (a equipe fixa depois). Falha aqui não invalida o post. */
export async function commentOnMedia(config: InstagramConfig, mediaId: string, message: string) {
    const payload = await graphRequest(config, `${mediaId}/comments`, { method: 'POST', params: { message } });
    return requireId(payload, 'do comentário');
}

/**
 * Quantas publicações ainda cabem na janela de 24 h da conta.
 * A Meta limita 50 posts por 24 h; o contador oficial evita descobrir o limite no erro.
 */
export async function getRemainingQuota(config: InstagramConfig): Promise<number | null> {
    try {
        const payload = await graphRequest(config, `${config.accountId}/content_publishing_limit`, {
            params: { fields: 'quota_usage,config' },
        });
        const data = Array.isArray(payload.data) ? (payload.data[0] as Record<string, unknown> | undefined) : undefined;
        if (!data) return null;
        const used = Number(data.quota_usage ?? 0);
        const config_ = (data.config || {}) as { quota_total?: number };
        const total = Number(config_.quota_total ?? 50);
        if (!Number.isFinite(used) || !Number.isFinite(total)) return null;
        return Math.max(0, total - used);
    } catch {
        return null;
    }
}
