import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    MAX_CAROUSEL_ITEMS,
    getPublicSiteUrl,
    parseMediaUrls,
    publishabilityProblems,
    resolveMediaUrl,
    validateDraft,
} from './social-queue';

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://www.pousadadelplata.com.br';
});

afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    vi.restoreAllMocks();
});

describe('getPublicSiteUrl', () => {
    it('drops the trailing slash', () => {
        process.env.NEXT_PUBLIC_SITE_URL = 'https://www.pousadadelplata.com.br/';
        expect(getPublicSiteUrl()).toBe('https://www.pousadadelplata.com.br');
    });
});

describe('resolveMediaUrl', () => {
    it('completes a relative path with the site domain', () => {
        expect(resolveMediaUrl('/social/natal/capa.png')).toBe(
            'https://www.pousadadelplata.com.br/social/natal/capa.png',
        );
    });

    it('accepts an absolute URL on our own domain', () => {
        expect(resolveMediaUrl('https://www.pousadadelplata.com.br/social/a.png')).toBe(
            'https://www.pousadadelplata.com.br/social/a.png',
        );
    });

    it('refuses media hosted somewhere else', () => {
        // O agente nunca pode publicar arquivo que não está sob nosso controle.
        expect(() => resolveMediaUrl('https://instagram.com/foto.jpg')).toThrow('media_url_fora_do_site');
    });

    it('refuses http and empty values', () => {
        expect(() => resolveMediaUrl('http://www.pousadadelplata.com.br/a.png')).toThrow('media_url_precisa_ser_https');
        expect(() => resolveMediaUrl('   ')).toThrow('media_url_vazia');
        expect(() => resolveMediaUrl('nao-e-url')).toThrow('media_url_invalida');
    });
});

describe('parseMediaUrls', () => {
    it('reads the JSON list and resolves each item', () => {
        expect(parseMediaUrls('["/a.png","/b.png"]')).toEqual([
            'https://www.pousadadelplata.com.br/a.png',
            'https://www.pousadadelplata.com.br/b.png',
        ]);
    });

    it('refuses invalid or empty JSON', () => {
        expect(() => parseMediaUrls('isso nao e json')).toThrow('media_urls_invalidas');
        expect(() => parseMediaUrls('[]')).toThrow('media_urls_vazias');
    });
});

describe('validateDraft', () => {
    const url = '/social/a.png';

    it('accepts a single feed photo', () => {
        expect(validateDraft({ kind: 'IMAGE', mediaUrls: [url], caption: 'Oi' })).toEqual([]);
    });

    it('requires at least two items in a carousel', () => {
        expect(validateDraft({ kind: 'CAROUSEL', mediaUrls: [url] })).toContain('carrossel_precisa_2_itens');
    });

    it('refuses more than ten items', () => {
        const many = Array.from({ length: MAX_CAROUSEL_ITEMS + 1 }, (_, index) => `/social/${index}.png`);
        expect(validateDraft({ kind: 'CAROUSEL', mediaUrls: many })).toContain('carrossel_passa_de_10_itens');
    });

    it('refuses a caption on a story, because Instagram ignores it', () => {
        expect(validateDraft({ kind: 'STORY', mediaUrls: [url], caption: 'texto' })).toContain('story_nao_tem_legenda');
    });

    it('refuses a caption longer than the Instagram limit', () => {
        expect(validateDraft({ kind: 'IMAGE', mediaUrls: [url], caption: 'x'.repeat(2201) })).toContain(
            'legenda_muito_longa',
        );
    });

    it('refuses an unknown kind and empty media', () => {
        expect(validateDraft({ kind: 'REEL', mediaUrls: [] })).toEqual(
            expect.arrayContaining(['kind_invalido', 'sem_midia']),
        );
    });
});

describe('publishabilityProblems', () => {
    it('blocks the agent draft that still has no art', () => {
        // Rascunho da agenda nasce sem mídia: aprovar assim faria o cron falhar em silêncio.
        expect(publishabilityProblems({ kind: 'IMAGE', mediaUrls: '[]', caption: 'Evento' })).toContain(
            'media_urls_vazias',
        );
    });

    it('passes a complete post', () => {
        expect(
            publishabilityProblems({ kind: 'IMAGE', mediaUrls: '["/social/a.png"]', caption: 'Pronto' }),
        ).toEqual([]);
    });
});
