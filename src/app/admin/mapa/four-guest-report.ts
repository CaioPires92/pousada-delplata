/** Linha do resumo do estoque de 4 pessoas mostrado depois de "Sincronizar Hospedin". */
export type FourGuestSyncReportItem = {
    roomName: string;
    kind: 'info' | 'error';
    message: string;
    preview: Array<{ date: string; before: number | null; after: number; hospedinUnits: number; manual: number | null }>;
};

/**
 * Motivos de "pulado" que são a configuração do próprio tipo de quarto, não novidade: o teto de 4
 * em 0 (venda para 4 fechada ali) e o tipo que não tem quarto de 4. Repetir isso a cada
 * sincronização só atrapalha quem está olhando o mapa.
 */
function isExpectedSkip(skipped: string) {
    return /estoque de 4 hóspedes \(teto\) é 0|nenhum quarto de 4 neste tipo/i.test(skipped);
}

/** Motivos que valem para a pousada inteira: viram uma linha só, não uma por tipo de quarto. */
function isGlobalSkip(skipped: string) {
    return /HOSPEDIN_FOUR_GUEST_SYNC|HOSPEDIN_FOUR_GUEST_PLACE_IDS/i.test(skipped);
}

/** Resumo do estoque de 4 pessoas por tipo de quarto: só o que importa (ensaio, erro ou aviso novo). */
export function buildFourGuestSyncReport(results: any[]): FourGuestSyncReportItem[] {
    const items: FourGuestSyncReportItem[] = [];
    let globalSkip: string | null = null;

    for (const result of results) {
        const fg = result?.fourGuest;
        if (!fg) continue;
        const roomName = String(result.roomName ?? '');
        if (fg.error) {
            items.push({ roomName, kind: 'error', message: `Erro ao ler os quartos de 4: ${fg.error}`, preview: [] });
        } else if (fg.skipped) {
            const skipped = String(fg.skipped);
            if (isGlobalSkip(skipped)) {
                globalSkip = globalSkip ?? skipped;
            } else if (!isExpectedSkip(skipped)) {
                items.push({ roomName, kind: 'info', message: `Pulado: ${skipped}`, preview: [] });
            }
        } else if (fg.mode === 'dry-run') {
            const assumed = fg.capacityAssumed ? ' O teto do quarto está em 0: o ensaio usou o total de quartos de 4 como teto.' : '';
            items.push({
                roomName,
                kind: 'info',
                message: `ENSAIO (nada foi gravado). ${fg.daysChanged} dia(s) mudariam, de ${fg.daysSynced} lidos.${assumed}`,
                preview: Array.isArray(fg.preview) ? fg.preview : [],
            });
        }
    }

    if (globalSkip) {
        items.unshift({ roomName: 'Estoque de 4 pessoas', kind: 'info', message: `Pulado: ${globalSkip}`, preview: [] });
    }
    return items;
}
