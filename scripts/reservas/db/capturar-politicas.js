#!/usr/bin/env node
/**
 * Congela no banco o texto das páginas legais do site, como o hóspede as lê.
 *
 * Roda contra o site publicado (não contra o código), porque o que vale numa discussão é o que
 * estava no ar. Uma linha por versão: se o texto mudou, entra uma versão nova e a antiga fica —
 * as reservas antigas continuam apontando para o texto que o hóspede aceitou.
 *
 * uso:  node scripts/reservas/db/capturar-politicas.js [--site https://...] [--aplicar]
 *       sem --aplicar só mostra o que faria.
 *
 * Precisa de DATABASE_URL/TURSO (o mesmo .env do motor) ou de MOTOR_DB_URL + MOTOR_DB_TOKEN.
 */
const { createHash } = require('node:crypto');
const { createClient } = require('@libsql/client');
const { randomUUID } = require('node:crypto');

const SLUGS = [
    ['termos-e-condicoes', 'Termos e Condições'],
    ['politica-de-cancelamento', 'Política de Cancelamento'],
    ['politica-de-privacidade', 'Política de Privacidade'],
];

const args = process.argv.slice(2);
const aplicar = args.includes('--aplicar');
const site = (args[args.indexOf('--site') + 1] || process.env.POLICY_SITE_URL || '').replace(/\/$/, '');
if (!site || !site.startsWith('http')) {
    console.error('informe o site: --site https://www.exemplo.com.br');
    process.exit(1);
}

const url = process.env.MOTOR_DB_URL || process.env.TURSO_DATABASE_URL || process.env.DATABASE_URL;
const authToken = process.env.MOTOR_DB_TOKEN || process.env.TURSO_AUTH_TOKEN;
if (!url) {
    console.error('faltou MOTOR_DB_URL (ou TURSO_DATABASE_URL / DATABASE_URL)');
    process.exit(1);
}
const db = createClient({ url, authToken });

/** Texto visível da página: tira script/style, troca tags por espaço, normaliza. */
function textoDe(html) {
    return html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/\s+/g, ' ')
        .trim();
}

/** A data de "Última atualização: DD/MM/AAAA" vira a versão (AAAA-MM-DD). */
function versaoDe(texto) {
    const m = texto.match(/[Úu]ltima atualiza[çc][ãa]o:?\s*(\d{2})\/(\d{2})\/(\d{4})/);
    if (!m) return null;
    return `${m[3]}-${m[2]}-${m[1]}`;
}

(async () => {
    let novas = 0;
    for (const [slug, titulo] of SLUGS) {
        const endereco = `${site}/${slug}`;
        const resposta = await fetch(endereco, { headers: { 'user-agent': 'capturar-politicas' } });
        if (!resposta.ok) {
            console.error(`${slug}: HTTP ${resposta.status} — pulando`);
            continue;
        }
        const texto = textoDe(await resposta.text());
        const versao = versaoDe(texto);
        if (!versao) {
            console.error(`${slug}: não achei "Última atualização: DD/MM/AAAA" na página — pulando`);
            continue;
        }
        const hash = createHash('sha256').update(texto, 'utf8').digest('hex');

        const existente = await db.execute({
            sql: 'SELECT id, hash FROM PolicyDocument WHERE slug = ? AND version = ?',
            args: [slug, versao],
        });
        if (existente.rows.length) {
            const igual = String(existente.rows[0].hash) === hash;
            console.log(`${igual ? 'igual   ' : 'ATENÇÃO '} ${slug} v${versao}${igual ? '' : ' — MESMA versão com texto diferente! Mude a data de "Última atualização" na página.'}`);
            continue;
        }
        console.log(`${aplicar ? 'GRAVA   ' : 'GRAVARIA'} ${slug} v${versao} (${texto.length} caracteres, hash ${hash.slice(0, 12)}…)`);
        novas += 1;
        if (aplicar) {
            await db.execute({
                sql: 'INSERT INTO PolicyDocument (id, slug, version, title, content, hash, publishedAt, capturedAt) VALUES (?,?,?,?,?,?,?,?)',
                args: [randomUUID(), slug, versao, titulo, texto, hash, `${versao}T00:00:00+00:00`, new Date().toISOString().replace('Z', '+00:00')],
            });
        }
    }
    console.log(novas ? `\n${novas} versão(ões) nova(s)${aplicar ? ' gravada(s)' : ' — use --aplicar'}` : '\nnada novo');
})();
