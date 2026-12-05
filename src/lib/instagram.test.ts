import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    InstagramApiError,
    getInstagramConfig,
    isInstagramPublishEnabled,
    waitForContainer,
} from './instagram';

const ORIGINAL_ENV = { ...process.env };

const CONFIG = { accountId: '1784', accessToken: 'token-de-teste', graphVersion: 'v21.0' };

function jsonResponse(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

beforeEach(() => {
    process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID = '1784';
    process.env.INSTAGRAM_ACCESS_TOKEN = 'token-de-teste';
    delete process.env.INSTAGRAM_PUBLISH_ENABLED;
});

afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    vi.restoreAllMocks();
});

describe('getInstagramConfig', () => {
    it('reads the account from the environment', () => {
        expect(getInstagramConfig()).toEqual({
            accountId: '1784',
            accessToken: 'token-de-teste',
            graphVersion: 'v21.0',
        });
    });

    it('returns null when a variable is missing', () => {
        delete process.env.INSTAGRAM_ACCESS_TOKEN;
        expect(getInstagramConfig()).toBeNull();
    });
});

describe('isInstagramPublishEnabled', () => {
    it('stays off while the flag is not exactly true', () => {
        expect(isInstagramPublishEnabled()).toBe(false);
        process.env.INSTAGRAM_PUBLISH_ENABLED = 'yes';
        expect(isInstagramPublishEnabled()).toBe(false);
    });

    it('turns on with the flag and the account configured', () => {
        process.env.INSTAGRAM_PUBLISH_ENABLED = 'true';
        expect(isInstagramPublishEnabled()).toBe(true);
    });

    it('stays off with the flag but no account', () => {
        process.env.INSTAGRAM_PUBLISH_ENABLED = 'true';
        delete process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID;
        expect(isInstagramPublishEnabled()).toBe(false);
    });
});

describe('waitForContainer', () => {
    it('returns as soon as the media is ready', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ status_code: 'FINISHED' }));
        const sleep = vi.fn(async () => undefined);
        await expect(waitForContainer(CONFIG, '42', { sleep })).resolves.toBe('FINISHED');
        expect(sleep).not.toHaveBeenCalled();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('waits while the media is still being processed', async () => {
        vi.spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(jsonResponse({ status_code: 'IN_PROGRESS' }))
            .mockResolvedValueOnce(jsonResponse({ status_code: 'FINISHED' }));
        const sleep = vi.fn(async () => undefined);
        await expect(waitForContainer(CONFIG, '42', { sleep })).resolves.toBe('FINISHED');
        expect(sleep).toHaveBeenCalledTimes(1);
    });

    it('fails right away when Instagram rejects the media', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ status_code: 'ERROR' }));
        await expect(waitForContainer(CONFIG, '42', { sleep: async () => undefined })).rejects.toThrow(
            /não processou a mídia/,
        );
    });

    it('gives up at the shared deadline instead of blowing the cron time budget', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ status_code: 'IN_PROGRESS' }));
        const sleep = vi.fn(async () => undefined);
        // Prazo já vencido: tem que desistir sem dormir nenhuma vez.
        await expect(
            waitForContainer(CONFIG, '42', { sleep, deadline: Date.now() - 1 }),
        ).rejects.toBeInstanceOf(InstagramApiError);
        expect(sleep).not.toHaveBeenCalled();
    });

    it('reports a timeout as 504, which the queue treats as retryable', async () => {
        // Uma Response só pode ser lida uma vez: cada chamada precisa de uma nova.
        vi.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse({ status_code: 'IN_PROGRESS' }));
        const error = await waitForContainer(CONFIG, '42', { attempts: 2, sleep: async () => undefined }).catch(
            (caught: unknown) => caught,
        );
        expect(error).toBeInstanceOf(InstagramApiError);
        expect((error as InstagramApiError).status).toBe(504);
    });

    it('surfaces the Graph API error message', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            jsonResponse({ error: { message: 'Invalid OAuth access token', code: 190 } }, 401),
        );
        const error = await waitForContainer(CONFIG, '42', { sleep: async () => undefined }).catch(
            (caught: unknown) => caught,
        );
        expect(error).toBeInstanceOf(InstagramApiError);
        expect((error as InstagramApiError).message).toBe('Invalid OAuth access token');
        expect((error as InstagramApiError).code).toBe(190);
    });

    it('turns a network failure into status 0, which the queue retries', async () => {
        // Sem isto, falha de rede chegaria à fila como erro genérico e seria tratada como
        // erro nosso (sem nova tentativa), perdendo o post por uma oscilação passageira.
        vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
        const error = await waitForContainer(CONFIG, '42', { sleep: async () => undefined }).catch(
            (caught: unknown) => caught,
        );
        expect(error).toBeInstanceOf(InstagramApiError);
        expect((error as InstagramApiError).status).toBe(0);
        expect((error as InstagramApiError).message).toBe('fetch failed');
    });

    it('asks the configured Graph version about the right container', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ status_code: 'FINISHED' }));
        await waitForContainer(CONFIG, '42', { sleep: async () => undefined });
        const url = String(fetchMock.mock.calls[0]?.[0]);
        expect(url).toContain('https://graph.facebook.com/v21.0/42');
        expect(url).toContain('fields=status_code');
    });
});
