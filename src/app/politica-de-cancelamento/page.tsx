import PageHero from "@/components/home-novo/PageHero";
import { buildPageMetadata } from "@/lib/seo";
import { CANCELLATION_POLICY_SOURCE, CANCELLATION_RULES } from "@/constants/cancellation-policy";
import { HOTEL_CONTACT } from "@/constants/hotel";

export const metadata = buildPageMetadata({
    title: "Política de cancelamento | Pousada Delplata",
    description:
        "Consulte as regras de cancelamento, estorno, crédito, saída antecipada e no-show das reservas da Pousada Delplata.",
    path: "/politica-de-cancelamento",
});


export default function PoliticaDeCancelamentoPage() {
    return (
        <main className="min-h-screen bg-muted/30 pb-16">
            <PageHero eyebrow="Reservas" title={<>Política de <em>Cancelamento</em></>} />
            <div className="container mx-auto mt-10 max-w-4xl px-4">
                <div className="rounded-xl border border-border/60 bg-white p-6 md:p-8 shadow-sm">
                    <p className="mt-2 text-sm text-muted-foreground">Última atualização: 25/11/2026</p>

                    <div className="mt-6 space-y-5 text-sm leading-6 text-foreground">
                        <section>
                            <p>{CANCELLATION_POLICY_SOURCE}</p>
                            <ul className="mt-3 list-disc space-y-2 pl-5">
                                {CANCELLATION_RULES.map((rule) => (
                                    <li key={rule}>{rule}</li>
                                ))}
                            </ul>
                        </section>

                        <section>
                            <h2 className="font-hero-display font-semibold">Como solicitar o cancelamento</h2>
                            <p>
                                Para cancelar ou tirar dúvidas, fale com a pousada pelo e-mail{' '}
                                <a className="text-primary underline" href={`mailto:${HOTEL_CONTACT.email}`}>
                                    {HOTEL_CONTACT.email}
                                </a>{' '}
                                ou WhatsApp {HOTEL_CONTACT.phoneDisplay}.
                            </p>
                        </section>
                    </div>
                </div>
            </div>
        </main>
    );
}
