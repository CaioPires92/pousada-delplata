"use client";

import { MapPin, Phone, Mail, MessageCircle, Instagram, Facebook } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { HOTEL_CONTACT, HOTEL_WHATSAPP_URL } from "@/constants/hotel";

export default function Footer() {
    const currentYear = new Date().getFullYear();

    return (
        <footer className="bg-primary text-white">
            <div className="container py-16">
                <div
                    className="grid grid-cols-1 md:grid-cols-3 gap-12"
                >
                    {/* About */}
                    <div className="space-y-4">
                        <div className="relative h-32 w-80">
                            <Image
                                src="/fotos/logo.png"
                                alt="Hotel Pousada Delplata"
                                fill
                                sizes="(max-width: 768px) 100vw, 320px"
                                className="object-contain object-left"
                            />
                        </div>
                        <p className="text-white/80 leading-relaxed">
                            O Hotel Pousada Delplata é um local tranquilo e rodeado de muita natureza, ambiente ideal para descansar, sair da rotina e renovar as energias.
                        </p>
                    </div>

                    {/* Quick Links */}
                    <div className="space-y-4">
                        <h4 className="text-xl font-semibold font-heading">Links Rápidos</h4>
                        <ul className="space-y-3">
                            {[
                                { href: "/blog", label: "Blog" },
                                { href: "/acomodacoes", label: "Acomodações" },
                                { href: "/lazer", label: "Lazer" },
                                { href: "/contato", label: "Contato" },
                            ].map((link) => (
                                <li key={link.href}>
                                    <Link
                                        href={link.href}
                                        className="text-white/80 hover:text-secondary transition-colors duration-300 inline-flex items-center group"
                                    >
                                        <span className="w-0 group-hover:w-2 h-0.5 bg-secondary transition-all duration-300 mr-0 group-hover:mr-2" />
                                        {link.label}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </div>

                    {/* Contact */}
                    <div className="space-y-4">
                        <h4 className="text-xl font-semibold font-heading">Contato</h4>
                        <ul className="space-y-3">
                            <li className="flex items-start gap-3 text-white/80">
                                <MapPin className="w-5 h-5 mt-1 flex-shrink-0 text-secondary" />
                                <div>
                                    <p>{HOTEL_CONTACT.addressLine}</p>
                                    <p>{HOTEL_CONTACT.cityLine}</p>
                                </div>
                            </li>
                            <li className="flex items-center gap-3 text-white/80 hover:text-secondary transition-colors">
                                <Phone className="w-5 h-5 flex-shrink-0" />
                                <a href={`tel:+${HOTEL_CONTACT.landlineDigits}`}>{HOTEL_CONTACT.landlineDisplay}</a>
                            </li>
                            <li className="flex items-center gap-3 text-white/80 hover:text-secondary transition-colors">
                                <MessageCircle className="w-5 h-5 flex-shrink-0" />
                                <a href={HOTEL_WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
                                    {HOTEL_CONTACT.phoneDisplay}
                                </a>
                            </li>
                            <li className="flex items-center gap-3 text-white/80 hover:text-secondary transition-colors">
                                <Mail className="w-5 h-5 flex-shrink-0" />
                                <a href={`mailto:${HOTEL_CONTACT.email}`}>
                                    {HOTEL_CONTACT.email}
                                </a>
                            </li>
                            <li className="flex items-center gap-3 text-white/80 hover:text-secondary transition-colors">
                                <Instagram className="w-5 h-5 flex-shrink-0" />
                                <a href={HOTEL_CONTACT.instagramUrl} target="_blank" rel="noopener noreferrer">
                                    Instagram
                                </a>
                            </li>
                            <li className="flex items-center gap-3 text-white/80 hover:text-secondary transition-colors">
                                <Facebook className="w-5 h-5 flex-shrink-0" />
                                <a href={HOTEL_CONTACT.facebookUrl} target="_blank" rel="noopener noreferrer">
                                    Facebook
                                </a>
                            </li>
                        </ul>
                    </div>
                </div>
            </div>

            {/* Copyright */}
            <div className="border-t border-white/10">
                <div className="container py-6">
                    <p
                        className="text-center text-white/60 text-sm"
                    >
                        © {currentYear} Hotel Pousada Delplata. Todos os direitos reservados.
                    </p>
                    <p
                        className="mt-2 text-center text-white/60 text-sm"
                    >
                        Desenvolvido por{" "}
                        <a
                            href="https://www.instagram.com/caiopires92/"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:text-secondary transition-colors"
                        >
                            Caio Pires
                        </a>
                        .
                    </p>
                </div>
            </div>
        </footer>
    );
}
