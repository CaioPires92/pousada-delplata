/**
 * Fonte única do texto da política de cancelamento da Pousada Delplata.
 *
 * As frases abaixo foram extraídas, **sem alteração de conteúdo**, da página
 * `/politica-de-cancelamento` publicada em 25/11/2026 (antes elas viviam só dentro do componente da
 * página). Nada aqui foi reescrito nem recalculado: a página continua mostrando exatamente o mesmo
 * texto, agora importado daqui.
 *
 * Usada pela página e pelo bloco da política nos e-mails de reserva, para que os prazos e percentuais
 * nunca divirjam entre si. Para mudar uma regra, altere só aqui.
 *
 * Atenção: esta régua é a da Delplata e é diferente da das outras pousadas da família (Villa Verona e
 * Refúgio Serrano devolvem 100% com 15 dias ou mais e 50% com 14 dias ou menos). Padronizar é decisão
 * comercial do dono, não de código.
 */

/** Norma citada na página como base da política. */
export const CANCELLATION_POLICY_SOURCE =
    'A política de cancelamento instruída pela EMBRATUR conforme Deliberação Normativa nº 165/95 procede-se da seguinte forma:';

/**
 * Faixas por antecedência do check-in, na ordem da página.
 *
 * `highlight` marca a parte restritiva, destacada no e-mail: é o que o hóspede precisa ver antes de
 * pagar, não depois de reclamar.
 */
export const CANCELLATION_TIERS = [
    {
        label: 'Aviso de cancelamento acima de 14 dias de antecedência da entrada no hotel (check-in)',
        outcome:
            'há estorno de 100% do valor pago, ou geramos um crédito que pode ser utilizado em outra data dentro do prazo de 3 meses',
        highlight: false,
    },
    {
        label: 'Aviso de cancelamento com mais de 7 dias de antecedência da entrada no hotel (check-in)',
        outcome:
            'há estorno de 50% do valor pago, ou geramos um crédito que pode ser utilizado em outra data dentro do prazo de 3 meses',
        highlight: true,
    },
    {
        label: 'Aviso de cancelamento com menos de 7 dias da entrada no hotel (check-in)',
        outcome: 'não há estorno nem crédito',
        highlight: true,
    },
    {
        label: 'Aviso de cancelamento com menos de 24 horas ou no-show (não comparecimento no dia da chegada)',
        outcome: 'não há estorno e não há direito a crédito',
        highlight: true,
    },
] as const;

/** Regra de saída antecipada, primeiro item da lista publicada. */
export const CANCELLATION_EARLY_DEPARTURE_RULE =
    'Em caso de saída antecipada das diárias contratadas, não haverá devolução do valor pago antecipadamente e não será gerado nenhum crédito.';

/** Observação sobre o crédito, último item da lista publicada. */
export const CANCELLATION_CREDIT_RULE =
    'Como nosso tarifário muda sazonalmente e em feriados, o crédito é em valor e não em número de diárias.';

/** A lista completa, na ordem em que a página publica. */
export const CANCELLATION_RULES = [
    CANCELLATION_EARLY_DEPARTURE_RULE,
    ...CANCELLATION_TIERS.map((tier) => `${tier.label}: ${tier.outcome}.`),
    CANCELLATION_CREDIT_RULE,
] as const;
