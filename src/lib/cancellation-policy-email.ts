import { CANCELLATION_TIERS } from '@/constants/cancellation-policy';

/**
 * Bloco da política de cancelamento para os e-mails de reserva.
 *
 * Convenção da família de pousadas (skill `espelho-site-booking`): todo e-mail de reserva leva o resumo
 * das faixas e o link da página completa, com os prazos e percentuais vindos SEMPRE de
 * `src/constants/cancellation-policy.ts`. Nunca escrever percentual à mão no corpo do e-mail: o e-mail é
 * a prova mais forte de ciência prévia das condições, então ele não pode divergir da página publicada.
 */

export const CANCELLATION_POLICY_PATH = '/politica-de-cancelamento';

/** URL absoluta da página da política, a partir da URL pública do site. */
export function buildCancellationPolicyUrl(siteUrl: string) {
    return `${siteUrl.replace(/\/$/, '')}${CANCELLATION_POLICY_PATH}`;
}

/**
 * HTML do bloco, com estilo inline para funcionar em qualquer um dos e-mails sem depender do `<style>`
 * de cada template.
 */
export function buildCancellationPolicyEmailHtml(siteUrl: string) {
    const policyUrl = buildCancellationPolicyUrl(siteUrl).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const rows = CANCELLATION_TIERS.map((tier) => {
        const style = tier.highlight
            ? 'margin: 0 0 6px; padding: 8px 10px; background: #fef2f2; border-left: 3px solid #b91c1c; border-radius: 4px; color: #7f1d1d;'
            : 'margin: 0 0 6px; padding: 8px 10px; color: #334155;';
        const labelStyle = tier.highlight ? 'color: #7f1d1d;' : 'color: #0f172a;';
        return `
                <li style="${style}">
                    <strong style="${labelStyle}">${tier.label}:</strong> ${tier.outcome}.
                </li>`;
    }).join('');

    return `
        <div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 20px 0;">
            <h3 style="margin: 0 0 10px; color: #0f172a; font-size: 16px;">Política de cancelamento</h3>
            <ul style="margin: 0; padding: 0; list-style: none; font-size: 14px; line-height: 1.5;">${rows}
            </ul>
            <p style="margin: 12px 0 0; font-size: 13px; color: #475569;">
                O prazo conta a partir da data e hora em que o pedido de cancelamento chega à pousada.
                Política completa: <a href="${policyUrl}" target="_blank" rel="noopener noreferrer" style="color: #0f172a;">${policyUrl}</a>
            </p>
        </div>`;
}
