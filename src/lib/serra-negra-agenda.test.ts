import { describe, expect, it } from 'vitest';

import { buildDraftCaption, parseAgendaHtml } from './serra-negra-agenda';

const HTML = `
<html><body>
  <a href="/eventos/o-encanto-das-luzes-parada-de-natal-em-serra-negra">
    <h3>O Encanto das Luzes: Parada de Natal em Serra Negra!</h3>
  </a>
  <a href="https://www.serranegra.sp.gov.br/eventos/-o-natal-luzes-da-serra-2026-esta-chegando">
    O Natal Luzes da Serra 2026 est&aacute; chegando
  </a>
  <a href="/eventos/o-encanto-das-luzes-parada-de-natal-em-serra-negra">Repetido</a>
  <a href="/eventos">Todos os eventos</a>
  <a href="/noticias/outra-coisa">Notícia qualquer</a>
  <a href="/eventos/x">curto</a>
</body></html>
`;

describe('parseAgendaHtml', () => {
    it('finds the events and completes the relative links', () => {
        const events = parseAgendaHtml(HTML);
        expect(events.map((event) => event.slug)).toEqual([
            'o-encanto-das-luzes-parada-de-natal-em-serra-negra',
            '-o-natal-luzes-da-serra-2026-esta-chegando',
        ]);
        expect(events[0].url).toBe(
            'https://www.serranegra.sp.gov.br/eventos/o-encanto-das-luzes-parada-de-natal-em-serra-negra',
        );
        expect(events[0].title).toBe('O Encanto das Luzes: Parada de Natal em Serra Negra!');
    });

    it('ignores the listing link itself, other sections and titles too short', () => {
        const slugs = parseAgendaHtml(HTML).map((event) => event.slug);
        expect(slugs).not.toContain('eventos');
        expect(slugs).not.toContain('outra-coisa');
        expect(slugs).not.toContain('x');
    });

    it('does not repeat the same event twice', () => {
        const events = parseAgendaHtml(HTML);
        const slugs = events.map((event) => event.slug);
        expect(new Set(slugs).size).toBe(slugs.length);
    });

    it('returns nothing for a page without events', () => {
        expect(parseAgendaHtml('<html><body><p>nada aqui</p></body></html>')).toEqual([]);
    });
});

describe('buildDraftCaption', () => {
    it('names the event and sends the reader to the booking engine', () => {
        const caption = buildDraftCaption({
            title: 'Parada de Natal',
            url: 'https://www.serranegra.sp.gov.br/eventos/parada',
            slug: 'parada',
        });
        expect(caption).toContain('Parada de Natal');
        expect(caption).toContain('pousadadelplata.com.br');
    });
});
