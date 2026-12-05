// Fonte única dos dados de contato da Pousada Delplata.
//
// Regra da família de motores (Delplata, Villa Verona, Refúgio Serrano, Paraíso):
// e-mail, telefone, WhatsApp, endereço e perfis públicos vivem SÓ aqui. Nenhuma
// página, componente ou lib repete esses valores à mão — mudar aqui muda o site
// e os e-mails inteiros. Onde existe variável de ambiente (HOTEL_EMAIL,
// CONTACT_RECEIVER_EMAIL, HOTEL_WHATSAPP, NEXT_PUBLIC_HOTEL_WHATSAPP...), a
// variável tem prioridade e estes valores são só o fallback.
//
// O domínio público do site NÃO fica aqui: ele vem de NEXT_PUBLIC_SITE_URL /
// APP_URL (ver `src/lib/coupons/booking-link.ts`), que é tarefa separada.
//
// `legalName` e `cnpj` ainda não foram levantados para esta pousada (o Refúgio e
// o Paraíso têm os dois). Quando vierem, entram aqui — e só aparecem no site se
// alguém pedir, porque hoje o rodapé não os mostra.
//
// `phone*` é o celular/WhatsApp; `landline*` é o telefone fixo da recepção.
export const HOTEL_CONTACT = {
  name: "Pousada Delplata",
  phoneDisplay: "(19) 99965-4866",
  phoneInternational: "+55 19 99965-4866",
  phoneDigits: "5519999654866",
  landlineDisplay: "(19) 3842-2559",
  landlineInternational: "+55 19 3842-2559",
  landlineDigits: "551938422559",
  email: "contato@pousadadelplata.com.br",
  instagramUrl: "https://www.instagram.com/pousadadelplata/",
  facebookUrl: "https://www.facebook.com/Delplata/?locale=pt_BR",
  addressLine: "R. Vicente Frederico Leporas, 151",
  cityLine: "Bairro das Posses, Serra Negra - SP, 13930-000",
  city: "Serra Negra",
  state: "SP",
  postalCode: "13930-000",
  fullAddress:
    "R. Vicente Frederico Leporas, 151, Bairro das Posses, Serra Negra - SP, 13930-000",
  mapEmbedUrl:
    "https://maps.google.com/maps?q=R.+Vicente+Frederico+Leporas,+151,+Bairro+das+Posses,+Serra+Negra+-+SP,+13930-000&t=&z=15&ie=UTF8&iwloc=&output=embed",
} as const;

export const HOTEL_WHATSAPP_URL = `https://wa.me/${HOTEL_CONTACT.phoneDigits}`;
