/**
 * Garante que os dados de contato publicados no site saem de `src/constants/hotel.ts`
 * e de nenhum outro lugar: com a constante trocada por valores-sentinela, as páginas
 * passam a mostrar os sentinelas. Se alguém voltar a escrever e-mail, telefone ou
 * endereço à mão numa página, o teste falha.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const SENTINELA = vi.hoisted(() => ({
    name: 'Pousada Sentinela',
    phoneDisplay: '(11) 12345-6789',
    phoneInternational: '+55 11 12345-6789',
    phoneDigits: '5511123456789',
    landlineDisplay: '(11) 1234-5678',
    landlineInternational: '+55 11 1234-5678',
    landlineDigits: '551112345678',
    email: 'sentinela@exemplo.test',
    instagramUrl: 'https://www.instagram.com/sentinela/',
    facebookUrl: 'https://www.facebook.com/sentinela/',
    addressLine: 'Rua Sentinela, 1',
    cityLine: 'Bairro Sentinela, Cidade Sentinela - ZZ, 00000-000',
    city: 'Cidade Sentinela',
    state: 'ZZ',
    postalCode: '00000-000',
    fullAddress: 'Rua Sentinela, 1, Bairro Sentinela, Cidade Sentinela - ZZ, 00000-000',
    mapEmbedUrl: 'https://maps.example.test/sentinela',
}) as const);

vi.mock('@/constants/hotel', () => ({
    HOTEL_CONTACT: SENTINELA,
    HOTEL_WHATSAPP_URL: `https://wa.me/${SENTINELA.phoneDigits}`,
}));

import ContatoPage from '@/app/contato/page';
import TermosPage from '@/app/termos-e-condicoes/page';
import PrivacidadePage from '@/app/politica-de-privacidade/page';
import CancelamentoPage from '@/app/politica-de-cancelamento/page';
import Footer from '@/components/Footer';
import { buildLodgingBusinessSchema } from '@/lib/seo';

const PAGINAS = [
    ['contato', ContatoPage],
    ['termos e condições', TermosPage],
    ['política de privacidade', PrivacidadePage],
    ['política de cancelamento', CancelamentoPage],
] as const;

describe('fonte única dos dados de contato', () => {
    it.each(PAGINAS)('a página de %s mostra o e-mail vindo da constante', (_nome, Pagina) => {
        render(<Pagina />);

        expect(screen.getAllByText(SENTINELA.email).length).toBeGreaterThan(0);
        expect(screen.getAllByRole('link', { name: SENTINELA.email }).length).toBeGreaterThan(0);
        expect(document.body.innerHTML).not.toContain('pousadadelplata.com.br');
    });

    it('a página de contato mostra telefone fixo, WhatsApp, endereço e mapa da constante', () => {
        render(<ContatoPage />);
        const html = document.body.innerHTML;

        expect(screen.getByText(SENTINELA.landlineDisplay)).toBeTruthy();
        expect(html).toContain(`tel:+${SENTINELA.landlineDigits}`);
        expect(screen.getByText(SENTINELA.phoneDisplay)).toBeTruthy();
        expect(html).toContain(`https://wa.me/${SENTINELA.phoneDigits}`);
        expect(screen.getByText(SENTINELA.addressLine)).toBeTruthy();
        expect(screen.getByText(SENTINELA.cityLine)).toBeTruthy();
        expect(html).toContain(SENTINELA.mapEmbedUrl);
        expect(html).not.toContain('3842-2559');
        expect(html).not.toContain('99965-4866');
        expect(html).not.toContain('5519999654866');
    });

    it('termos e política de cancelamento mostram o WhatsApp da constante', () => {
        render(<TermosPage />);
        expect(document.body.innerHTML).toContain(SENTINELA.phoneDisplay);
        expect(document.body.innerHTML).not.toContain('99965-4866');

        render(<CancelamentoPage />);
        expect(document.body.innerHTML).toContain(SENTINELA.phoneDisplay);
    });

    it('o rodapé mostra endereço, telefones, e-mail e redes da constante', () => {
        render(<Footer />);
        const html = document.body.innerHTML;

        expect(screen.getByText(SENTINELA.addressLine)).toBeTruthy();
        expect(screen.getByText(SENTINELA.cityLine)).toBeTruthy();
        expect(screen.getByText(SENTINELA.landlineDisplay)).toBeTruthy();
        expect(screen.getByText(SENTINELA.phoneDisplay)).toBeTruthy();
        expect(screen.getAllByRole('link', { name: SENTINELA.email }).length).toBeGreaterThan(0);
        expect(html).toContain(SENTINELA.instagramUrl);
        expect(html).toContain(SENTINELA.facebookUrl);
        expect(html).not.toContain('pousadadelplata.com.br');
    });

    it('o schema LodgingBusiness do SEO usa telefone, e-mail e endereço da constante', () => {
        const schema = buildLodgingBusinessSchema() as {
            telephone: string;
            email: string;
            address: Record<string, string>;
        };

        expect(schema.telephone).toBe(SENTINELA.landlineInternational);
        expect(schema.email).toBe(SENTINELA.email);
        expect(schema.address.streetAddress).toBe(SENTINELA.addressLine);
        expect(schema.address.addressLocality).toBe(SENTINELA.city);
        expect(schema.address.addressRegion).toBe(SENTINELA.state);
        expect(schema.address.postalCode).toBe(SENTINELA.postalCode);
    });
});
