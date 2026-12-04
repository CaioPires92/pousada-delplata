/**
 * Põe na fila (`SocialPost`) o carrossel e os stories do Natal 2026.
 * Tudo entra como RASCUNHO: publicar continua dependendo da aprovação em `/admin/social`.
 *
 *   npx tsx scripts/reservas/social/enfileirar-natal-2026.ts --dry-run
 *   npx tsx scripts/reservas/social/enfileirar-natal-2026.ts
 *
 * As artes já estão em `public/social/natal-2026/` e são servidas pelo próprio site.
 */

import prisma from '../../../src/lib/prisma';

const DRY_RUN = process.argv.includes('--dry-run');

const CAPTION = [
    '🎄 O Natal da família é aqui.',
    '',
    'Acordar na serra, café da manhã na mesa, as crianças na piscina e no playground, e ninguém com pressa',
    'de voltar. É assim o Natal na Delplata, em Serra Negra — a 2 horas de São Paulo.',
    '',
    'E a cidade ajuda: o Natal Luzes da Serra fica aceso até 31/12, e a Parada de Natal passa pela Rua',
    'Coronel Pedro Penteado nos dias 12, 17, 19, 23, 25 e 27 de dezembro, sempre às 20h. Quem fica aqui no',
    'dia 25 janta tranquilo e desce para a parada.',
    '',
    'Para 24 a 26/12 restam 2 apartamentos. A diária sai por R$ 676 para o casal reservando direto no nosso',
    'site: são 7,9% de desconto que nenhum outro canal tem, porque aí não pagamos comissão e repassamos para você.',
    '',
    '👉 Escolha as datas e feche em pousadadelplata.com.br — confirmação na hora, sem esperar resposta no direct.',
    '',
    'Mínimo de 2 noites. Preço e disponibilidade de 04/12/2026, sujeitos a alteração.',
    '',
    '#PousadaDelplata #SerraNegra #NatalEmSerraNegra #NatalLuzesDaSerra #CircuitoDasAguas #PousadaComPiscina',
    '#NatalEmFamilia #ViagemComCriancas #PetFriendly #InteriorDeSP',
].join('\n');

const FIRST_COMMENT = [
    'Dúvida sobre quarto, pet ou chegada no dia 24? Comenta aqui 🎅',
    'Para reservar, é só ir em pousadadelplata.com.br — o site mostra o preço final, já com desconto.',
].join(' ');

type Draft = {
    sourceKey: string;
    kind: 'CAROUSEL' | 'STORY';
    mediaUrls: string[];
    caption?: string;
    firstComment?: string;
};

const DRAFTS: Draft[] = [
    {
        sourceKey: 'natal-2026:carrossel',
        kind: 'CAROUSEL',
        mediaUrls: [
            '/social/natal-2026/natal-slide1.jpg',
            '/social/natal-2026/natal-slide2.jpg',
            '/social/natal-2026/natal-slide3.jpg',
        ],
        caption: CAPTION,
        firstComment: FIRST_COMMENT,
    },
    { sourceKey: 'natal-2026:story-1', kind: 'STORY', mediaUrls: ['/social/natal-2026/natal-story1.jpg'] },
    { sourceKey: 'natal-2026:story-2', kind: 'STORY', mediaUrls: ['/social/natal-2026/natal-story2.jpg'] },
    { sourceKey: 'natal-2026:story-3', kind: 'STORY', mediaUrls: ['/social/natal-2026/natal-story3.jpg'] },
];

async function main() {
    const now = new Date();
    for (const draft of DRAFTS) {
        const existing = await prisma.socialPost.findUnique({ where: { sourceKey: draft.sourceKey } });
        if (existing) {
            console.log(`· ${draft.sourceKey}: já está na fila (${existing.status}); nada a fazer.`);
            continue;
        }
        if (DRY_RUN) {
            console.log(`+ ${draft.sourceKey}: criaria rascunho ${draft.kind} com ${draft.mediaUrls.length} arte(s).`);
            continue;
        }
        await prisma.socialPost.create({
            data: {
                kind: draft.kind,
                caption: draft.caption ?? null,
                firstComment: draft.firstComment ?? null,
                mediaUrls: JSON.stringify(draft.mediaUrls),
                scheduledAt: now,
                status: 'DRAFT',
                source: 'manual',
                sourceKey: draft.sourceKey,
            },
        });
        console.log(`+ ${draft.sourceKey}: rascunho criado.`);
    }
    console.log(DRY_RUN ? '\nEnsaio: nada foi gravado.' : '\nPronto. Aprove em /admin/social.');
}

main()
    .catch((error) => {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
