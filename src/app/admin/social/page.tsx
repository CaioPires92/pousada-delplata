'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, ExternalLink, Instagram, Loader2, RefreshCw, Send, Undo2, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

type SocialPost = {
    id: string;
    kind: 'IMAGE' | 'CAROUSEL' | 'STORY';
    caption: string | null;
    firstComment: string | null;
    mediaUrls: string;
    scheduledAt: string;
    status: 'DRAFT' | 'APPROVED' | 'PUBLISHING' | 'PUBLISHED' | 'FAILED' | 'CANCELED';
    source: string;
    sourceUrl: string | null;
    permalink: string | null;
    attempts: number;
    lastError: string | null;
    publishedAt: string | null;
};

type Listing = { configured: boolean; publishEnabled: boolean; posts: SocialPost[] };

const STATUS_LABEL: Record<SocialPost['status'], string> = {
    DRAFT: 'Rascunho',
    APPROVED: 'Aprovado',
    PUBLISHING: 'Publicando',
    PUBLISHED: 'Publicado',
    FAILED: 'Falhou',
    CANCELED: 'Cancelado',
};

const STATUS_CLASS: Record<SocialPost['status'], string> = {
    DRAFT: 'bg-slate-100 text-slate-700',
    APPROVED: 'bg-amber-100 text-amber-800',
    PUBLISHING: 'bg-blue-100 text-blue-800',
    PUBLISHED: 'bg-emerald-100 text-emerald-800',
    FAILED: 'bg-red-100 text-red-800',
    CANCELED: 'bg-slate-200 text-slate-500',
};

const KIND_LABEL: Record<SocialPost['kind'], string> = {
    IMAGE: 'Foto',
    CAROUSEL: 'Carrossel',
    STORY: 'Story',
};

function formatDateTime(iso: string) {
    try {
        return new Intl.DateTimeFormat('pt-BR', {
            timeZone: 'America/Sao_Paulo',
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        }).format(new Date(iso));
    } catch {
        return iso;
    }
}

function parseUrls(raw: string): string[] {
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.map((item) => String(item)) : [];
    } catch {
        return [];
    }
}

export default function SocialPage() {
    const [listing, setListing] = useState<Listing | null>(null);
    const [loading, setLoading] = useState(true);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const response = await fetch('/api/admin/social', { cache: 'no-store' });
            if (!response.ok) throw new Error(`Falha ao carregar (${response.status}).`);
            setListing((await response.json()) as Listing);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Erro ao carregar a fila.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        // Carrega uma vez ao abrir; depois, só no botão Atualizar.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const act = useCallback(
        async (id: string, action: string, extra: Record<string, unknown> = {}) => {
            setBusyId(id);
            setError(null);
            try {
                const response = await fetch('/api/admin/social', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id, action, ...extra }),
                });
                const payload = (await response.json().catch(() => ({}))) as { error?: string; outcome?: { error?: string } };
                if (!response.ok) throw new Error(payload.outcome?.error || payload.error || `Erro ${response.status}`);
                await load();
            } catch (err) {
                setError(err instanceof Error ? err.message : 'Erro ao executar a ação.');
            } finally {
                setBusyId(null);
            }
        },
        [load],
    );

    return (
        <div className="space-y-6 p-4 md:p-6">
            <header className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="flex items-center gap-2 text-2xl font-semibold text-slate-900">
                        <Instagram className="h-6 w-6" aria-hidden /> Instagram
                    </h1>
                    <p className="mt-1 text-sm text-slate-600">
                        Nada vai ao ar sozinho: o agente deixa o post como rascunho e só publica o que você aprovar.
                    </p>
                </div>
                <Button variant="outline" onClick={() => void load()} disabled={loading}>
                    {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
                    Atualizar
                </Button>
            </header>

            {listing && !listing.configured && (
                <Card className="flex items-start gap-3 border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
                    <p>
                        Conta do Instagram ainda não configurada. Faltam <code>INSTAGRAM_BUSINESS_ACCOUNT_ID</code> e{' '}
                        <code>INSTAGRAM_ACCESS_TOKEN</code> na Vercel. A fila funciona, mas nada é publicado.
                    </p>
                </Card>
            )}

            {listing?.configured && !listing.publishEnabled && (
                <Card className="flex items-start gap-3 border-slate-300 bg-slate-50 p-4 text-sm text-slate-700">
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
                    <p>
                        Publicação automática desligada (<code>INSTAGRAM_PUBLISH_ENABLED</code> diferente de{' '}
                        <code>true</code>). Aprovar deixa o post na fila, mas ele só sai quando a chave for ligada.
                    </p>
                </Card>
            )}

            {error && (
                <Card className="border-red-300 bg-red-50 p-4 text-sm text-red-800" role="alert">
                    {error}
                </Card>
            )}

            {listing && listing.posts.length === 0 && !loading && (
                <Card className="p-8 text-center text-sm text-slate-600">
                    Nenhum post na fila ainda.
                </Card>
            )}

            <div className="grid gap-4">
                {listing?.posts.map((post) => {
                    const urls = parseUrls(post.mediaUrls);
                    const busy = busyId === post.id;
                    const editable = post.status !== 'PUBLISHED' && post.status !== 'PUBLISHING';
                    return (
                        <Card key={post.id} className="overflow-hidden p-4">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className={`rounded-full px-2.5 py-1 font-medium ${STATUS_CLASS[post.status]}`}>
                                    {STATUS_LABEL[post.status]}
                                </span>
                                <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">
                                    {KIND_LABEL[post.kind]}
                                </span>
                                <span className="text-slate-500">{formatDateTime(post.scheduledAt)}</span>
                                {post.source !== 'manual' && (
                                    <span className="text-slate-500">· origem: {post.source}</span>
                                )}
                                {post.sourceUrl && (
                                    <a
                                        className="inline-flex items-center gap-1 text-slate-500 underline"
                                        href={post.sourceUrl}
                                        target="_blank"
                                        rel="noreferrer noopener"
                                    >
                                        fonte <ExternalLink className="h-3 w-3" aria-hidden />
                                    </a>
                                )}
                            </div>

                            <div className="mt-3 flex flex-wrap gap-2">
                                {urls.map((url) => (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        key={url}
                                        src={url}
                                        alt=""
                                        className="h-24 w-24 rounded-md border border-slate-200 object-cover"
                                    />
                                ))}
                            </div>

                            {post.caption && (
                                <p className="mt-3 whitespace-pre-wrap text-sm text-slate-800">{post.caption}</p>
                            )}
                            {post.firstComment && (
                                <p className="mt-2 whitespace-pre-wrap text-xs text-slate-500">
                                    1º comentário: {post.firstComment}
                                </p>
                            )}
                            {post.lastError && (
                                <p className="mt-2 text-xs text-red-700">
                                    Último erro ({post.attempts}ª tentativa): {post.lastError}
                                </p>
                            )}
                            {post.status === 'PUBLISHING' && (
                                <p className="mt-2 text-xs text-blue-800">
                                    Publicando agora. Se o envio tiver sido interrompido, a próxima rodada do cron
                                    devolve o post à fila sozinha (até 10 min).
                                </p>
                            )}
                            {post.permalink && (
                                <a
                                    className="mt-2 inline-flex items-center gap-1 text-sm text-emerald-700 underline"
                                    href={post.permalink}
                                    target="_blank"
                                    rel="noreferrer noopener"
                                >
                                    ver no Instagram <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                                </a>
                            )}

                            {editable && (
                                <div className="mt-4 flex flex-wrap gap-2">
                                    {post.status !== 'APPROVED' && (
                                        <Button size="sm" disabled={busy} onClick={() => void act(post.id, 'approve')}>
                                            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
                                            Aprovar
                                        </Button>
                                    )}
                                    {post.status === 'APPROVED' && (
                                        <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(post.id, 'back-to-draft')}>
                                            <Undo2 className="mr-2 h-4 w-4" /> Voltar a rascunho
                                        </Button>
                                    )}
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={busy || !listing?.publishEnabled}
                                        onClick={() => void act(post.id, 'publish-now')}
                                    >
                                        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                                        Publicar agora
                                    </Button>
                                    {post.status !== 'CANCELED' && (
                                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(post.id, 'cancel')}>
                                            <X className="mr-2 h-4 w-4" /> Cancelar
                                        </Button>
                                    )}
                                </div>
                            )}
                        </Card>
                    );
                })}
            </div>
        </div>
    );
}
