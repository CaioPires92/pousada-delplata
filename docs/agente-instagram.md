# Agente de Instagram

Publica no Instagram da pousada a partir de uma fila aprovada no admin, e sugere pauta a partir da
agenda pública de eventos de Serra Negra. **Desligado por padrão.**

## O que ele faz e o que ele não faz

Faz:
- Guarda posts numa fila (`SocialPost`): carrossel, foto única e story.
- Publica no horário marcado, pelo caminho oficial da Meta (Instagram Graph API).
- Publica o primeiro comentário logo depois do post (a equipe fixa no app).
- Lê a agenda de eventos da Prefeitura de Serra Negra e cria **rascunho** de post para evento novo.

Não faz, de propósito:
- **Não reposta foto de terceiro** (prefeitura, hóspede, outro perfil). Seria conteúdo com direito
  autoral de outra pessoa, e raspar o Instagram alheio vai contra os termos da Meta — quem é punida é
  a conta da pousada. O rascunho de evento nasce **sem arte**: a imagem é nossa, escolhida na aprovação.
- **Não publica nada sozinho sem aprovação.** Rascunho (`DRAFT`) nunca é publicado; só `APPROVED` sai.
- **Não aceita imagem de fora do nosso domínio.** `resolveMediaUrl` recusa qualquer URL que não seja do
  site (as artes ficam em `public/social/...`).

## Como funciona

1. A arte entra em `public/social/<campanha>/` (JPEG — a Graph API não aceita PNG).
2. O post entra na fila como `DRAFT`, pelo script da campanha ou pelo agente de pauta.
3. Alguém abre **Admin → Divulgação → Instagram**, lê a legenda e clica em **Aprovar** (ou
   **Publicar agora**). Aprovar um post sem arte é recusado.
4. O cron publica o que está `APPROVED` com `scheduledAt` vencido.

Estados: `DRAFT → APPROVED → PUBLISHING → PUBLISHED`, com `FAILED` (3 tentativas) e `CANCELED`.
Erro vindo da Meta (rede, 429, 5xx) volta para `APPROVED` e tenta de novo na rodada seguinte; erro
do nosso conteúdo (validação, banco) vira `FAILED` na hora, porque repetir não resolveria.

Dois cuidados contra post perdido ou publicado em dobro:
- **Publicação interrompida** (função cortada aos 60 s, deploy no meio) deixaria o post preso em
  `PUBLISHING`. Cada entrada em `PUBLISHING` grava `publishingSince`, e a rodada seguinte devolve à
  fila o que estiver parado há mais de 10 minutos (`SOCIAL_PUBLISHING_REQUEUED` no log).
- **"Publicar agora" durante uma publicação** é recusado com 409: reaprovar um post em `PUBLISHING`
  anularia a trava e o mesmo post sairia duas vezes no perfil.

O tempo é orçado por **rodada**, não por post (`runBudgetMs`, 40 s): quando acaba, os posts restantes
ficam para a rodada seguinte, 15 min depois, em vez de serem cortados no meio.

O `curl` do workflow **não** usa `--retry`: a rota devolve 502 quando um post falha, e repetir ali
gastaria as 3 tentativas do post em menos de um minuto.

## Variáveis (Vercel, Production)

| Variável | Para quê |
|---|---|
| `INSTAGRAM_BUSINESS_ACCOUNT_ID` | id da conta Comercial do Instagram (IG User ID) |
| `INSTAGRAM_ACCESS_TOKEN` | token de longa duração com `instagram_business_content_publish` |
| `INSTAGRAM_GRAPH_VERSION` | opcional; padrão `v21.0` |
| `INSTAGRAM_PUBLISH_ENABLED` | `true` liga a publicação automática |
| `SOCIAL_AGENDA_WATCH_ENABLED` | `true` liga o agente de pauta (só cria rascunho) |
| `CRON_SECRET` | já existe; protege `/api/cron/instagram` |

No GitHub: *Settings → Variables* → `INSTAGRAM_PUBLISH_ENABLED = true` para o workflow
`.github/workflows/instagram-publisher.yml` começar a chamar a rota (a cada 15 min). O segredo usado é
o mesmo `HOSPEDIN_CRON_SECRET` dos outros disparos.

## Antes de ligar

A conta precisa ser **Comercial ou Criador** e estar ligada a uma **Página do Facebook**; o app na Meta
precisa das permissões `instagram_basic` e `instagram_content_publish`, e o token precisa ser de longa
duração (os de 1 h vencem e o cron passa a falhar). O limite da Meta é de 50 publicações por 24 h; o
código consulta `content_publishing_limit` e para antes de estourar.

## Operação

```bash
# ver o que entraria na fila do Natal, sem gravar
npm run social:natal:dry

# gravar os rascunhos
npm run social:natal
```

Disparo manual do cron (o mesmo que o GitHub Actions faz):

```bash
curl -H "Authorization: Bearer $CRON_SECRET" "https://www.pousadadelplata.com.br/api/cron/instagram?limit=5"
```

Logs (`opsLog`): `SOCIAL_POST_PUBLISHED`, `SOCIAL_POST_FAILED`, `SOCIAL_FIRST_COMMENT_FAILED`,
`SOCIAL_QUOTA_EXHAUSTED`, `SOCIAL_AGENDA_SYNCED`, `SOCIAL_AGENDA_SYNC_FAILED`, `SOCIAL_CRON_FAILED`.

## Banco

Tabela `SocialPost` (migrações `20261204120000_social_post` e
`20261204160000_social_post_publishing_since`). Em produção ela é criada no build pelo
`scripts/reservas/db/ensure-social-post-table.js` (`CREATE TABLE IF NOT EXISTS` e `ADD COLUMN` das
colunas que vieram depois), mesmo padrão do CPF do hóspede. Nenhuma tabela existente é tocada.
