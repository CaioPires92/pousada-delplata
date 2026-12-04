// Cria SOMENTE as colunas de CPF em "Guest", se faltarem (migração
// 20261204010000_guest_cpf). Só ADD COLUMN; não altera nem apaga dados.
//
// Roda sozinho no build de produção da Vercel (VERCEL_ENV=production), antes do Prisma, porque o
// código novo lê essas colunas. Fora da Vercel não faz nada. Idempotente: com as colunas criadas, sai.
const { createClient } = require('@libsql/client');

const COLUMNS = ['cpfCnpj'];

async function main() {
    if (process.env.VERCEL_ENV !== 'production') {
        console.log('[guest-columns] fora do build de produção da Vercel; nada a fazer.');
        return;
    }
    const url = String(process.env.DATABASE_URL || '').split('?')[0];
    if (!url.startsWith('libsql://')) throw new Error('[guest-columns] DATABASE_URL de produção ausente ou não é Turso.');
    const client = createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN });
    const info = await client.execute('PRAGMA table_info("Guest")');
    const existing = new Set(info.rows.map((row) => String(row.name ?? row[1] ?? '')));
    if (existing.size === 0) throw new Error('[guest-columns] tabela Guest não encontrada; nada alterado.');
    for (const column of COLUMNS) {
        if (existing.has(column)) continue;
        await client.execute(`ALTER TABLE "Guest" ADD COLUMN "${column}" TEXT`);
        console.log(`[guest-columns] coluna Guest.${column} criada.`);
    }
    console.log('[guest-columns] ok.');
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
});
