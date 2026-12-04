# Handoff: aplicar as 6 colunas no Turso de produção (2026-12-04)

Contexto para retomar em outra conversa (a que roda no computador do usuário, com o Turso CLI logado). ~~**Nada foi aplicado ainda**: o item 9 do `PENDENCIAS.md` continua aberto.~~

> **Concluído em 2026-12-03:** as 6 colunas foram aplicadas no banco `pousada-delplata` (ensaio, aplicação e segundo ensaio limpo). Evidência no item 9 do `PENDENCIAS.md`. Este roteiro fica como histórico; não precisa ser executado de novo.

## Situação
- Branch: `claude/vibrant-archimedes-xeh4yc` (código do commit `c97ae64`).
- Pré-requisito de qualquer merge desta branch: o banco de produção (Turso) precisa ter 6 colunas novas, senão a sincronização de estoque, o mapa e o envio ao Hospedin quebram no banco antigo.
  - `FourGuestInventoryAdjustment.hospedinUnits`, `manualOverrideUnits`, `hospedinSyncedAt`
  - `Booking.hospedinPushFailedAt`, `hospedinPushAlertedAt`
  - `RoomType.inventoryMargin` (INTEGER NOT NULL DEFAULT 1)
- Script: `scripts/reservas/db/ensure-sync-2026-11-schema.js`. Cria só o que faltar, é idempotente e não altera dados.
- Por que ficou parado: a sessão na nuvem não tem o Turso CLI nem o login do Turso, e o computador do usuário não pôde ser anexado a ela.

## Tarefa (para quem tem o Turso CLI)
1. `git fetch origin && git checkout claude/vibrant-archimedes-xeh4yc && git pull`, depois `npm ci --ignore-scripts`.
2. `turso db list`: achar o banco de produção da Delplata. Se houver mais de um candidato, perguntar ao usuário qual.
3. Pegar a URL (`turso db show <banco> --url`) e criar um token (`turso db tokens create <banco>`). Manter os dois **só em variáveis de ambiente do comando**: nunca em arquivo, commit ou chat.
4. Ensaio (`<host>` = host da URL, sem `libsql://`):
   ```bash
   DATABASE_URL="$(turso db show <banco> --url)" DATABASE_AUTH_TOKEN="$(turso db tokens create <banco>)" node scripts/reservas/db/ensure-sync-2026-11-schema.js --dry-run --allow-remote --confirm-host=<host>
   ```
   A lista deve mostrar exatamente as 6 colunas acima (ou só as que ainda faltarem). Mostrar o resultado ao usuário.
5. Se estiver coerente, rodar de novo com `--confirm=YES` no lugar de `--dry-run`.
6. Rodar o ensaio outra vez e confirmar que não falta mais nada.
7. Atualizar o item 9 do `PENDENCIAS.md`: marcar as colunas como aplicadas, com a data e a evidência (saída do script, sem URL nem token). Commit e push na mesma branch.

## Limites
- Não fazer merge, não abrir PR e não alterar dados.
- Não marcar nada como concluído sem a saída do script como evidência.
