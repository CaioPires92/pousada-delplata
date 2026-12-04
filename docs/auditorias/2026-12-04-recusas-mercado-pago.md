# Auditoria Mercado Pago — Pousada Delplata (recusas `cc_rejected_high_risk`)

Data: 2026-12-04 · Base: `main` em `891ffd8` · Roteiro: `docs/referencia/auditoria-recusas-mercado-pago.md` (Villa Verona, origin/main), só as partes de diagnóstico. Nenhum arquivo do repositório foi alterado; nenhuma chamada à API do MP; `.env*` e dados reais não foram lidos.

## 1. Resumo executivo

- **A premissa precisa de ajuste: o Delplata já pede CPF e já manda ao MP.** O formulário da reserva não tem CPF, mas a etapa de pagamento tem (`PayerFields.tsx:108-121`). O CPF é **obrigatório e validado no servidor** antes de criar a preferência (`checkout-pro/route.ts:63-68`, `checkout-payer.ts:101-103`). Com ele vão nome, sobrenome, e-mail e telefone (DDD + número), todos da mesma pessoa (`checkout-payer.ts:105-118`). Também há um modo "terceiro paga" com dados próprios.
- **O que falta no `payer` é só o endereço** (`payer.address.zip_code/street_name/street_number`). Para Checkout Pro, a documentação do MP trata esses campos como opcionais, "para melhorar a aprovação". O ganho marginal esperado de CEP/endereço é **baixo e não comprovado**, porque os sinais fortes (CPF, nome, e-mail, telefone, device fingerprint coletado pela própria página do MP e 3DS gerido pelo MP) já estão presentes.
- **O fluxo é 100% Checkout Pro.** `requiresHostedMercadoPagoCheckout` devolve `true` para qualquer valor maior que 0 (`high-value-checkout.ts:1-4`). Na página do MP, o próprio MP coleta o dispositivo e decide o 3DS. As alavancas da integração ficam limitadas aos dados da preferência.
- **O problema atual mais provável não é antifraude.** Pela PENDENCIAS §2/B2, as reservas **não geram nenhuma tentativa** no MP (9 entre 02 e 13/11; 1 depois do Checkout Pro). Recusa `high_risk` exige tentativa. Sem tentativa, não há recusa. O gargalo está antes do gateway: desistência, fricção ou redirecionamento.
- A segurança do checkout está boa: webhook com HMAC e `timingSafeEqual`, consulta do pagamento na API, idempotência, rate limit, recálculo de preço no backend e logs sem PII.

## 2. O que o Delplata manda hoje ao MP (preferência do Checkout Pro)

Arquivo: `src/app/api/mercadopago/checkout-pro/route.ts` (o corpo é montado nas linhas 169-206).

| Campo | Valor / origem | Linha | Recomendação MP | Situação |
|---|---|---|---|---|
| `items[0].id` | id do tipo de quarto | 171 | recomendado | OK |
| `items[0].title` | "Pousada Delplata - {quarto}" | 172 | obrigatório | OK |
| `items[0].description` | diárias, datas, adultos/crianças/pets | 173 | recomendado | OK |
| `items[0].quantity` / `unit_price` / `currency_id` | 1 / valor devido agora (calculado no backend) / BRL | 174-176 | obrigatório | OK |
| `items[0].category_id` | `travels` | 178 | recomendado (melhora aprovação) | OK |
| `items[0].event_date` | check-in | 179 | útil para viagem/evento | OK |
| `payer.name` / `payer.surname` | nome do hóspede dividido no 1º espaço (`payment-context.ts:15-21`) ou do terceiro | 182 + `checkout-payer.ts:112-113,138-139` | recomendado | OK (veja o achado sobre nome de uma palavra só) |
| `payer.email` | e-mail do hóspede (terceiro: opcional) | `checkout-payer.ts:114,141` | recomendado | OK |
| `payer.phone.area_code/number` | telefone do hóspede (campo `required` em `page.tsx:2506`), normalizado (`payment-context.ts:23-32`) | `checkout-payer.ts:107,115` | recomendado | OK quando o telefone é válido; é omitido em silêncio se não for |
| `payer.identification` | `{type:'CPF', number}`, obrigatório | `checkout-payer.ts:101-103,116` | recomendado | **OK, já enviado** |
| `payer.address` (zip_code, street_name, street_number) | — | — | opcional/recomendado | **AUSENTE** |
| `payer.date_created` / histórico do cliente | — | — | opcional | ausente (irrelevante sem login) |
| `back_urls` + `auto_return: approved` | página de confirmação com token de acesso | 186-195 | recomendado | OK (só com HTTPS público) |
| `external_reference` | id da reserva | 196 | recomendado | OK |
| `notification_url` | `/api/webhooks/mercadopago` | 197-199 | recomendado | OK |
| `statement_descriptor` | `POUSADA DELPLATA` | 200 | recomendado (reduz contestação/"não reconheço") | OK |
| `expires`/`expiration_date_*` | prazo da reserva | 201 (`buildPreferenceExpirationFields`) | opcional | OK |
| `payment_methods` | exclui boleto; até 12 parcelas | 202-205 | opcional | OK |
| `binary_mode` | não enviado (default `false`) | — | `false` mantém o "em análise" (`in_process`) | OK; não ligar |
| `additional_info` (string da preferência) | — | — | opcional | ausente; ganho nulo/incerto |
| Header `X-meli-session-id` | device id do `security.js` (`layout.tsx:7,28-32`, `view: "checkout"`), espera até 10 s (`page.tsx:516`) | 227 | No Checkout Pro o fingerprint é coletado pela página do MP; o header na criação da preferência é inofensivo e de benefício não documentado | OK/neutro |
| Header `X-Idempotency-Key` | chave por reserva/valor/payload | 208-228 | recomendado | OK |

Ponto lateral: `create-preference/route.ts` é só do admin (`requireAdminAuth`, linhas 9-10) e monta um `payer` mais simples. Não entra no fluxo do hóspede.

## 3. Achados por fase do roteiro

### Fase 1 — Reconhecimento
- **Info.** Next 16.4.5, SDK `mercadopago ^2.10.0` (`package.json:88-89`). O SDK tem pendência de `npm audit` (uuid) registrada em B1. A integração ativa é o **Checkout Pro** (redirect para `init_point`, `page.tsx:527-560`). `payment/route.ts` (Payments API, com `three_d_secure_mode: 'optional'` e `additional_info` em `:598-602`) só é usado pela reserva manual do admin e pelo auxiliar de teste (`page.tsx:1224,1395`).

### Fase 2.1 — Device fingerprint
- **Baixa / OK.** `security.js` carregado com `view="checkout"` em `/reservar` (`layout.tsx:28-32`); observação com timeout e telemetria de ausência (`page.tsx:516-525`). No Checkout Pro, o fingerprint que pesa é o da própria página do MP. Não há o que corrigir aqui.

### Fase 2.2 — 3DS
- **Info.** No Checkout Pro o 3DS é decidido e executado pelo MP. A integração não tem parâmetro para isso. Mensagens para `cc_rejected_3ds_*` existem (`payment-context.ts:82-87`). Nada a fazer.

### Fase 2.3 — Dados do comprador
- **Média (hipótese de aprovação). `payer.address` ausente.** É o único campo recomendado do `payer` que não vai.
- **Baixa. Nome de uma palavra só** gera `payer` sem `surname` (`payment-context.ts:18-19`). O formulário do hóspede não exige sobrenome; o do terceiro exige (`checkout-payer.ts:60-66`). A coerência entre nome e CPF só é exigida do terceiro.
- **Baixa. Telefone inválido é omitido em silêncio** (`checkout-payer.ts:107,115`). Não há como medir quantas preferências saem sem telefone.
- **OK. Sem dados fixos nem fictícios.** O e-mail de teste só é usado se terminar em `@testuser.com` (`route.ts:160-185`). Com `ENABLE_TEST_PAYMENTS=true`, o `payer` não é enviado (`route.ts:126-131`), então **conferir que essa variável é `false` em produção** (sem acesso para verificar).
- **OK. Coerência:** nome, e-mail, telefone e CPF são da mesma pessoa, e os dados do hóspede nunca completam os de um terceiro (`checkout-payer.ts:5-8,140`).

### Fase 3 — Segurança do checkout
- **OK.** Rate limit de 8 por 10 min por reserva+e-mail (`route.ts:70-77`). Corpo limitado a 8 KB (`:53`). Reserva vinculada ao e-mail (`:83`). Valor recalculado no backend (`:95-125`). Bloqueio de nova preferência com pagamento em análise (`:143-148`), o que evita cobrança dupla. Erros sem eco de PII (`:250-253`).
- **OK. Webhook:** HMAC `x-signature` com `timingSafeEqual`, conferência do `data.id` assinado contra o id do pagamento, erro se faltar `MP_WEBHOOK_SECRET` em produção e consulta de `GET /v1/payments/{id}` (`webhook-handler.ts:22-48,219-252`). O endpoint antigo responde 410 em produção (`api/mercadopago/webhook/route.ts:9-14`).
- **Baixa.** Uma preferência nova não invalida a anterior no MP (comentário em `route.ts:262-264`). Isso é mitigado pela conciliação via `external_reference` e pelo bloqueio de "em análise".
- **A conferir (fora do código):** o webhook está cadastrado no painel apontando para `/api/webhooks/mercadopago` (pendência 1 e B1).

### Fase 4 — Recusas e experiência
- **OK.** Há mensagem específica e não acusatória para `cc_rejected_high_risk`, que orienta Pix ou outro cartão (`payment-context.ts:63-65`). No Checkout Pro o retry acontece dentro da página do MP. Não há retry automático no código.

### Fase 5 — Observabilidade
- **Média.** `status_detail` é gravado pelo webhook (`webhook-handler.ts:113,128,266`). Mesmo assim, **não há métrica de taxa de recusa por `status_detail` nem por parcelas**. Também não se registra se a preferência saiu com telefone, sobrenome ou endereço (ex.: `hasPhone`, `hasSurname`). Sem isso, nenhuma mudança no `payer` pode ser avaliada.
- **Alta (para o problema real).** Falta o funil entre "preferência criada" e "tentativa no MP". O evento `funnelStage: PAYMENT_PENDING` existe (`route.ts:310`), mas a PENDENCIAS §2 mostra reservas que abrem o Checkout Pro e somem.

### Fase 6 — Integridade
- **OK.** Status `PENDING` obrigatório, janela de pagamento, valor recalculado, upsert de Payment e confirmação só pelo webhook.

### PENDENCIAS §2 (reservas que não chegam ao pagamento)
- **Alta.** Não há tentativas no MP, então o `cc_rejected_high_risk` **não explica** a queda atual. Duas causas plausíveis no código:
  1. **CPF obrigatório antes do redirect**, mais a espera de até **10 s** pelo device id (`page.tsx:516`, `device-id.ts:173`). Isso adiciona fricção antes de o hóspede ver o MP.
  2. Desistência dentro do MP.
- O próprio estoque (90 de 90 datas sem quarto para 4 adultos) também pesa. Recomenda-se primeiro medir o funil, e não acrescentar campos ao formulário.

## 4. Recomendações priorizadas

### Melhora aprovação (e conversão)
1. **[P1] Instrumentar antes de mudar.** Logar por preferência (sem PII) `hasPhone`, `hasSurname`, `payerType`, `hasDeviceId` e, no webhook, `status_detail × parcelas × método`. Sem esse dado, qualquer ganho é palpite (o roteiro pede isso na Fase 8: "não afirme que a aprovação melhorou sem dados").
2. **[P1] Investigar a PENDENCIAS §2.** Cruzar `PAYMENT_PENDING` com o retorno nas `back_urls`. Medir quantos param na tela do CPF ou na espera do device id. Considerar reduzir o timeout de 10 s.
3. **[P2] Exigir sobrenome no nome do hóspede**, ou ao menos avisar. Custo baixo e torna o `payer` coerente com o CPF.
4. **[P2] Avisar quando o telefone for inválido**, em vez de omiti-lo em silêncio.
5. **[P3] Endereço (CEP + número)** só como experimento medido. Veja a seção 5.
6. Não mexer em `binary_mode` (deixar `false`), 3DS e device id: já estão no melhor estado possível no Checkout Pro.

### Segurança / operação
1. Conferir em produção: `ENABLE_TEST_PAYMENTS` ≠ `true`, `MP_WEBHOOK_SECRET` definido e webhook do painel no endpoint novo.
2. Atualizar ou planejar a saída do `mercadopago@2.x` (B1). O assunto se resolve junto se a migração para o Asaas for aplicada.
3. Considerar expirar ou cancelar a preferência anterior ao criar uma nova (a mitigação atual já é aceitável).

## 5. Vale pedir CPF/endereço no Delplata?

**CPF: já é pedido** (na etapa de pagamento, obrigatório) e já vai ao MP. A pergunta "mandar CPF melhora?" já está respondida pelo código. Não há ganho adicional a buscar. O que vale discutir é **onde** pedir o CPF. Na etapa de pagamento, ele afeta só quem vai pagar, o que é bom para a conversão do formulário de reserva.

**Endereço (CEP, rua, número):**
- **Prós:** é um campo recomendado pelo MP no `payer`. Ajuda a coerência dos dados do titular (cruzamento CEP × CPF × BIN) e pode reduzir algumas recusas por risco, sobretudo em valores altos parcelados em 12x (o padrão das recusas do roteiro). Com autocompletar por CEP, o custo de digitação cai para 2 campos. Também deixa o motor pronto para o Asaas, que exige endereço (`billing-address.ts` está na branch `feat/migracao-asaas`).
- **Contras:** o MP não publica quanto o endereço melhora a aprovação no Checkout Pro. O motor antifraude também usa sinais que já existem (CPF, device, histórico do cartão, 3DS). Cada campo a mais no checkout de hotelaria tende a reduzir a conclusão. O Delplata hoje **já tem problema de reservas que não chegam ao pagamento**, então mais fricção agora atinge o gargalo real. Há ainda o custo de LGPD (minimização: o endereço não é necessário para a hospedagem nem para o MP).
- **Comparação com Refúgio/Villa:** elas pedem CPF e endereço por exigência do **Asaas**, não por uma melhora comprovada no MP.
- **Conclusão:** **não vale exigir endereço agora.** Primeiro, instrumentar (recomendação P1) e resolver a PENDENCIAS §2. Se os dados mostrarem uma taxa relevante de `cc_rejected_high_risk` em tentativas reais, testar o **CEP + número, opcionais, só na etapa de pagamento e só para cartão parcelado ou valor alto**, comparando a aprovação antes e depois. Se o Asaas for aplicado, o endereço passa a ser obrigatório de qualquer forma e a decisão se resolve sozinha.
