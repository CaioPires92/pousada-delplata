// Cria SOMENTE a tabela "SocialPost", se faltar (migração 20261204120000_social_post), e
// acrescenta as colunas que vieram depois (20261204160000_social_post_publishing_since).
// Só CREATE TABLE/INDEX IF NOT EXISTS e ADD COLUMN; não altera nem apaga nada que já exista.
//
// Roda sozinho no build de produção da Vercel (VERCEL_ENV=production), antes do Prisma, porque o
// código novo lê essa tabela. Fora da Vercel não faz nada. Idempotente.
const { createClient } = require('@libsql/client');

const STATEMENTS = [
    `CREATE TABLE IF NOT EXISTS "SocialPost" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "platform" TEXT NOT NULL DEFAULT 'instagram',
        "kind" TEXT NOT NULL,
        "caption" TEXT,
        "mediaUrls" TEXT NOT NULL,
        "firstComment" TEXT,
        "scheduledAt" DATETIME NOT NULL,
        "status" TEXT NOT NULL DEFAULT 'DRAFT',
        "source" TEXT NOT NULL DEFAULT 'manual',
        "sourceUrl" TEXT,
        "sourceKey" TEXT,
        "igMediaId" TEXT,
        "permalink" TEXT,
        "publishingSince" DATETIME,
        "attempts" INTEGER NOT NULL DEFAULT 0,
        "lastError" TEXT,
        "publishedAt" DATETIME,
        "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" DATETIME NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "SocialPost_sourceKey_key" ON "SocialPost"("sourceKey")`,
    `CREATE INDEX IF NOT EXISTS "SocialPost_status_scheduledAt_idx" ON "SocialPost"("status", "scheduledAt")`,
    `CREATE INDEX IF NOT EXISTS "SocialPost_createdAt_idx" ON "SocialPost"("createdAt")`,
];

/** Colunas que entraram em migrações posteriores à criação da tabela. */
const LATER_COLUMNS = [['publishingSince', 'DATETIME']];

async function main() {
    if (process.env.VERCEL_ENV !== 'production') {
        console.log('[social-post] fora do build de produção da Vercel; nada a fazer.');
        return;
    }
    const url = String(process.env.DATABASE_URL || '').split('?')[0];
    if (!url.startsWith('libsql://')) throw new Error('[social-post] DATABASE_URL de produção ausente ou não é Turso.');
    const client = createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN });
    for (const statement of STATEMENTS) await client.execute(statement);

    // Colunas acrescentadas depois da criação da tabela: `CREATE TABLE IF NOT EXISTS` acima
    // não as adiciona num banco que já tinha a tabela antiga.
    const info = await client.execute('PRAGMA table_info("SocialPost")');
    const existing = new Set(info.rows.map((row) => String(row.name ?? row[1] ?? '')));
    for (const [column, type] of LATER_COLUMNS) {
        if (existing.has(column)) continue;
        await client.execute(`ALTER TABLE "SocialPost" ADD COLUMN "${column}" ${type}`);
        console.log(`[social-post] coluna SocialPost.${column} criada.`);
    }
    console.log('[social-post] ok.');
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
});
