import { describe, it, expect } from 'vitest';
import { buildFourGuestSyncReport } from './four-guest-report';

const semQuarto = (roomName: string, skipped: string) => ({ roomName, fourGuest: { mode: 'on', skipped } });

describe('buildFourGuestSyncReport', () => {
    it('não repete o aviso do tipo com teto de 4 em 0', () => {
        const itens = buildFourGuestSyncReport([
            semQuarto('Apartamento Anexo', 'Apartamento Anexo: estoque de 4 hóspedes (teto) é 0'),
        ]);
        expect(itens).toEqual([]);
    });

    it('não avisa do tipo que não tem quarto de 4', () => {
        const itens = buildFourGuestSyncReport([
            semQuarto('Apartamento Anexo', 'Apartamento Anexo: nenhum quarto de 4 neste tipo'),
        ]);
        expect(itens).toEqual([]);
    });

    it('junta numa linha só o que vale para a pousada inteira', () => {
        const itens = buildFourGuestSyncReport([
            semQuarto('Apartamento Térreo', 'desligado (HOSPEDIN_FOUR_GUEST_SYNC)'),
            semQuarto('Chalé', 'desligado (HOSPEDIN_FOUR_GUEST_SYNC)'),
        ]);
        expect(itens).toHaveLength(1);
        expect(itens[0].roomName).toBe('Estoque de 4 pessoas');
        expect(itens[0].message).toContain('desligado');
    });

    it('mostra erro e ensaio', () => {
        const itens = buildFourGuestSyncReport([
            { roomName: 'Chalé', fourGuest: { error: 'Hospedin fora do ar' } },
            { roomName: 'Apartamento Térreo', fourGuest: { mode: 'dry-run', daysChanged: 3, daysSynced: 121, preview: [] } },
        ]);
        expect(itens).toHaveLength(2);
        expect(itens[0].kind).toBe('error');
        expect(itens[1].message).toContain('ENSAIO');
    });
});
