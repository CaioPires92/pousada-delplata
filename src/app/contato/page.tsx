import homeStyles from "@/components/home-novo/home-novo.module.css";
import PageHero from "@/components/home-novo/PageHero";
import { ContactForm } from "@/components/ContactForm";
import { MapPin, Phone, Mail, MessageCircle, Clock } from "lucide-react";
import { buildPageMetadata } from "@/lib/seo";
import { HOTEL_CONTACT, HOTEL_WHATSAPP_URL } from "@/constants/hotel";

export const metadata = buildPageMetadata({
    title: "Contato da Pousada Delplata | Serra Negra",
    description:
        "Fale com a Pousada Delplata para tirar dúvidas, solicitar informações sobre hospedagem e receber suporte para sua reserva em Serra Negra.",
    path: "/contato",
    image: "/fotos/jardim-aptos/DSC_0258.jpg",
});

export default function ContactPage() {
    return (
        <main className="min-h-screen bg-background">
            <PageHero
                eyebrow="Contato"
                title={<>Fale <em>conosco</em></>}
                text="Estamos à disposição para esclarecer suas dúvidas e ajudar no planejamento da sua estadia."
                image="/fotos/jardim-aptos/DSC_0258.jpg"
                imageAlt="Jardim da Pousada Delplata"
            />

            <section className="section-space-md bg-[color:var(--brand-cream)]">
            <div className="container">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-16">
                    <div className="space-y-12">
                        <div>
                            <h2 className={`${homeStyles.display} ${homeStyles.displayDark} mb-6 text-[clamp(1.9rem,3.6vw,3rem)] text-primary`}>Informações de <em>contato</em></h2>
                            <p className="mb-8 leading-relaxed text-foreground/72">
                                Você pode entrar em contato conosco através dos canais abaixo ou preencher o formulário. 
                                Nossa equipe retornará o mais breve possível.
                            </p>

                            <div className="space-y-6">
                                <div className="flex items-start gap-4">
                                    <div className="shrink-0 border border-primary/10 bg-[color:var(--brand-white)] p-3 text-primary">
                                        <MapPin className="w-6 h-6" />
                                    </div>
                                    <div>
                                        <h3 className="font-sans font-semibold text-primary">Endereço</h3>
                                        <p className="text-foreground/72">{HOTEL_CONTACT.addressLine}</p>
                                        <p className="text-foreground/72">{HOTEL_CONTACT.cityLine}</p>
                                    </div>
                                </div>

                                <div className="flex items-start gap-4">
                                    <div className="shrink-0 border border-primary/10 bg-[color:var(--brand-white)] p-3 text-primary">
                                        <Phone className="w-6 h-6" />
                                    </div>
                                    <div>
                                        <h3 className="font-sans font-semibold text-primary">Telefone</h3>
                                        <p className="text-foreground/72">
                                            <a href={`tel:+${HOTEL_CONTACT.landlineDigits}`} className="hover:text-primary transition-colors">{HOTEL_CONTACT.landlineDisplay}</a>
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-start gap-4">
                                    <div className="shrink-0 border border-primary/10 bg-[color:var(--brand-white)] p-3 text-primary">
                                        <MessageCircle className="w-6 h-6" />
                                    </div>
                                    <div>
                                        <h3 className="font-sans font-semibold text-primary">WhatsApp</h3>
                                        <p className="text-foreground/72">
                                            <a href={HOTEL_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="hover:text-primary transition-colors">
                                                {HOTEL_CONTACT.phoneDisplay}
                                            </a>
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-start gap-4">
                                    <div className="shrink-0 border border-primary/10 bg-[color:var(--brand-white)] p-3 text-primary">
                                        <Mail className="w-6 h-6" />
                                    </div>
                                    <div>
                                        <h3 className="font-sans font-semibold text-primary">E-mail</h3>
                                        <p className="text-foreground/72">
                                            <a href={`mailto:${HOTEL_CONTACT.email}`} className="hover:text-primary transition-colors">
                                                {HOTEL_CONTACT.email}
                                            </a>
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-start gap-4">
                                    <div className="shrink-0 border border-primary/10 bg-[color:var(--brand-white)] p-3 text-primary">
                                        <Clock className="w-6 h-6" />
                                    </div>
                                    <div>
                                        <h3 className="font-sans font-semibold text-primary">Atendimento</h3>
                                        <p className="text-foreground/72">Todos os dias, das 8h às 22h</p>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="h-[300px] w-full overflow-hidden border border-primary/10">
                            <iframe
                                title="Mapa com a localização da Pousada Delplata, em Serra Negra"
                                src={HOTEL_CONTACT.mapEmbedUrl}
                                width="100%" 
                                height="100%" 
                                style={{ border: 0 }} 
                                allowFullScreen 
                                loading="lazy" 
                                referrerPolicy="no-referrer-when-downgrade"
                            ></iframe>
                        </div>
                    </div>

                    <div className="border border-[color:var(--line-dark)] bg-white p-6 md:p-8">
                        <h2 className={`${homeStyles.display} ${homeStyles.displayDark} mb-6 text-[clamp(1.9rem,3.6vw,3rem)] text-primary`}>Envie uma <em>mensagem</em></h2>
                        <ContactForm />
                    </div>
                </div>
            </div>
            </section>
        </main>
    );
}
