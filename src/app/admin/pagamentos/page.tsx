'use client';

import { useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

type Summary = {
    created: number;
    opened: number;
    tried: number;
    paid: number;
    openedWithoutTrying: number;
    triedWithoutPaying: number;
    attemptsTotal: number;
    rejectedTotal: number;
    rejectionReasons: Array<{ code: string; label: string; count: number }>;
    byInstallments: Array<{ installments: string; approved: number; rejected: number }>;
};

type Attempt = {
    bookingShortId: string;
    guestName: string | null;
    roomName: string | null;
    status: string;
    reason: string;
    installments: number | null;
    method: string | null;
    cardBrand: string | null;
    amount: number | null;
    createdAt: string;
};

const DAY_OPTIONS = [7, 30, 90];

const STATUS_LABELS: Record<string, string> = {
    approved: 'Aprovado',
    rejected: 'Recusado',
    pending: 'Pendente',
    in_process: 'Em análise',
    cancelled: 'Cancelado',
    refunded: 'Estornado',
};

function pct(part: number, total: number) {
    return total > 0 ? `${Math.round((part / total) * 100)}%` : '—';
}

function money(value: number | null) {
    return value == null ? '—' : value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function dateTime(iso: string) {
    return new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
    }).format(new Date(iso));
}

export default function PagamentosPage() {
    const [days, setDays] = useState(30);
    const [data, setData] = useState<{ summary: Summary; attempts: Attempt[] } | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    const [reloadKey, setReloadKey] = useState(0);

    useEffect(() => {
        let active = true;
        fetch(`/api/admin/pagamentos?days=${days}`, { cache: 'no-store' })
            .then(async (response) => {
                if (!response.ok) throw new Error(String(response.status));
                const json = await response.json();
                if (active) { setData(json); setError(''); }
            })
            .catch(() => { if (active) setError('Não foi possível carregar os pagamentos.'); })
            .finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [days, reloadKey]);

    const load = () => { setLoading(true); setReloadKey((key) => key + 1); };

    const s = data?.summary;
    const steps = s ? [
        { label: 'Reservas criadas', value: s.created, note: '' },
        { label: 'Abriram o Mercado Pago', value: s.opened, note: pct(s.opened, s.created) },
        { label: 'Tentaram pagar', value: s.tried, note: pct(s.tried, s.opened) },
        { label: 'Pagas', value: s.paid, note: pct(s.paid, s.tried) },
    ] : [];

    return (
        <div className="space-y-6 p-4 md:p-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900">Pagamentos e recusas</h1>
                    <p className="text-sm text-slate-500">
                        Onde o hóspede para entre a reserva e o pagamento, e por que o Mercado Pago recusou.
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <select
                        aria-label="Período"
                        value={days}
                        onChange={(event) => { setLoading(true); setDays(Number(event.target.value)); }}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                    >
                        {DAY_OPTIONS.map((d) => <option key={d} value={d}>Últimos {d} dias</option>)}
                    </select>
                    <Button variant="outline" onClick={load} disabled={loading} className="gap-2">
                        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                        Atualizar
                    </Button>
                </div>
            </div>

            {error ? <p className="text-sm font-semibold text-red-600">{error}</p> : null}

            {s ? (
                <>
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                        {steps.map((step) => (
                            <Card key={step.label} className="p-4">
                                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{step.label}</p>
                                <p className="mt-1 text-3xl font-bold text-slate-900">{step.value}</p>
                                {step.note ? <p className="text-xs text-slate-500">{step.note} da etapa anterior</p> : null}
                            </Card>
                        ))}
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                        <Card className="p-4">
                            <h2 className="font-bold text-slate-900">Onde param</h2>
                            <ul className="mt-2 space-y-1 text-sm text-slate-700">
                                <li><strong>{s.created - s.opened}</strong> reservas nunca abriram o pagamento.</li>
                                <li><strong>{s.openedWithoutTrying}</strong> abriram o Mercado Pago e saíram sem tentar pagar.</li>
                                <li><strong>{s.triedWithoutPaying}</strong> tentaram e não conseguiram pagar.</li>
                            </ul>
                        </Card>
                        <Card className="p-4">
                            <h2 className="font-bold text-slate-900">Motivos das recusas ({s.rejectedTotal})</h2>
                            {s.rejectionReasons.length === 0 ? (
                                <p className="mt-2 text-sm text-slate-500">Nenhuma recusa no período.</p>
                            ) : (
                                <ul className="mt-2 space-y-1 text-sm text-slate-700">
                                    {s.rejectionReasons.map((r) => (
                                        <li key={r.code}><strong>{r.count}×</strong> {r.label}</li>
                                    ))}
                                </ul>
                            )}
                            {s.byInstallments.length > 0 ? (
                                <>
                                    <h3 className="mt-4 text-sm font-bold text-slate-900">Por parcelamento</h3>
                                    <ul className="mt-1 space-y-1 text-sm text-slate-700">
                                        {s.byInstallments.map((row) => (
                                            <li key={row.installments}>
                                                {row.installments}: {row.approved} aprovado(s), {row.rejected} recusado(s)
                                            </li>
                                        ))}
                                    </ul>
                                </>
                            ) : null}
                        </Card>
                    </div>

                    <Card className="overflow-x-auto p-0">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                                <tr>
                                    <th className="px-4 py-3">Quando</th>
                                    <th className="px-4 py-3">Reserva</th>
                                    <th className="px-4 py-3">Valor</th>
                                    <th className="px-4 py-3">Meio</th>
                                    <th className="px-4 py-3">Parcelas</th>
                                    <th className="px-4 py-3">Resultado</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.attempts.length === 0 ? (
                                    <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">Nenhuma tentativa de pagamento no período.</td></tr>
                                ) : data.attempts.map((a, index) => (
                                    <tr key={`${a.bookingShortId}-${a.createdAt}-${index}`} className="border-t border-slate-100">
                                        <td className="px-4 py-3 whitespace-nowrap">{dateTime(a.createdAt)}</td>
                                        <td className="px-4 py-3">
                                            <span className="font-mono text-xs">{a.bookingShortId}</span>
                                            <span className="block text-xs text-slate-500">{[a.guestName, a.roomName].filter(Boolean).join(' · ')}</span>
                                        </td>
                                        <td className="px-4 py-3 whitespace-nowrap">{money(a.amount)}</td>
                                        <td className="px-4 py-3">{[a.method, a.cardBrand].filter(Boolean).join(' · ') || '—'}</td>
                                        <td className="px-4 py-3">{a.installments ? `${a.installments}x` : '—'}</td>
                                        <td className="px-4 py-3">
                                            <span className="font-semibold">{STATUS_LABELS[String(a.status).toLowerCase()] || a.status}</span>
                                            <span className="block text-xs text-slate-500">{a.reason}</span>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </Card>
                </>
            ) : null}
        </div>
    );
}
