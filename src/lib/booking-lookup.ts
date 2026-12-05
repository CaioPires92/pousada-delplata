import { hospedinV3, type HospedinReservation, type HospedinReservationUnit } from '@/lib/hospedin';

/**
 * Consulta de reserva no Hospedin para a secretária de IA responder "minha reserva está certa?".
 *
 *  **Só leitura, e só de reserva que já existe.** Vaga e preço continuam vindo do motor: se o motor
 *  não tem quarto, não se oferece, mesmo que o Hospedin diga que tem (decisão do Caio em
 *  05/12/2026). Esta consulta existe para o caso da reserva feita no Booking, que não está no motor.
 *
 *  **A trava de privacidade mora aqui.** O campo `note` do Hospedin é onde a pousada escreve o
 *  número da reserva do Booking (depois de um `#`) e TAMBÉM nota interna sobre o hóspede — o exemplo
 *  do Caio foi "hóspede chato". A regra dele: nunca passar observação para o hóspede, em nenhuma
 *  circunstância.
 *
 *  O jeito ingênuo seria filtrar palavra feia do `note` antes de responder. Não funciona: "hóspede
 *  chato" não tem padrão nenhum, e amanhã aparece uma nota com palavra que o filtro não conhece.
 *  Então aqui é **lista branca**: `paraReservaPublica` constrói um objeto novo, campo por campo, e o
 *  `note` não é um deles. O texto da observação entra nesta função (é o único jeito de casar o
 *  número do Booking) e morre nela — não é devolvido, não é resumido, não chega ao contexto da IA.
 */

/** O que PODE sair. Lista branca: qualquer campo novo tem de ser escrito aqui de propósito. */
export type ReservaPublica = {
  /** Id opaco do Hospedin (`r_12`/`g_45`). Serve para a recepção localizar, não é dado do hóspede. */
  id: string;
  entrada: string | null;
  saida: string | null;
  situacao: string | null;
  adultos: number;
  criancas: number;
  /** Quantas UHs a reserva tem (reserva de grupo tem mais de uma). */
  acomodacoes: number;
};

const ENTRADA_SAIDA = (v: unknown) => {
  const s = typeof v === 'string' ? v.trim() : '';
  // A API devolve date-time; para o hóspede o que importa é o dia.
  return s ? s.slice(0, 10) : null;
};

/** Situação da reserva: a da primeira UH, que é a que o hóspede entende como "a reserva". */
function situacaoDa(units: HospedinReservationUnit[]): string | null {
  const s = units.find((u) => typeof u.status === 'string' && u.status.trim())?.status;
  return s ? String(s) : null;
}

/**
 * Transforma a reserva crua do Hospedin no que pode sair. **Nunca copia `note`.**
 * Construído campo por campo de propósito — não use spread aqui, nem "tudo menos note".
 */
export function paraReservaPublica(reserva: HospedinReservation): ReservaPublica {
  const units = Array.isArray(reserva.units) ? reserva.units : [];
  return {
    id: String(reserva.id),
    entrada: ENTRADA_SAIDA(reserva.check_in) ?? ENTRADA_SAIDA(units[0]?.check_in),
    saida: ENTRADA_SAIDA(reserva.check_out) ?? ENTRADA_SAIDA(units[0]?.check_out),
    situacao: situacaoDa(units),
    adultos: units.reduce((total, u) => total + (Number(u.adults) || 0), 0),
    criancas: units.reduce((total, u) => total + (Number(u.children) || 0), 0),
    acomodacoes: units.length,
  };
}

/**
 * O número da reserva do Booking que a pousada escreve na observação depois de um `#`.
 * Devolve os códigos achados, em minúsculas, sem o `#`. Ignora o resto do campo.
 */
export function codigosNaObservacao(note: unknown): string[] {
  const texto = typeof note === 'string' ? note : '';
  return [...texto.matchAll(/#\s*([A-Za-z0-9-]{4,})/g)].map((m) => m[1].toLowerCase());
}

/** O código pedido bate com algum `#` da observação? Comparação só de letras e dígitos. */
export function observacaoTemCodigo(note: unknown, codigo: string): boolean {
  const alvo = String(codigo ?? '').replace(/[^A-Za-z0-9]/g, '').toLowerCase();
  if (alvo.length < 4) return false;
  return codigosNaObservacao(note).some((c) => c.replace(/[^a-z0-9]/g, '') === alvo);
}

/** Janela de datas da varredura por código: do passado recente ao futuro razoável. */
const DIAS_ATRAS = 30;
const DIAS_ADIANTE = 400;

function diaRelativo(dias: number, hoje = new Date()) {
  const d = new Date(hoje);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export type ResultadoConsulta =
  | { achou: true; reservas: ReservaPublica[] }
  | { achou: false; motivo: 'sem_resultado' | 'termo_curto' | 'ambiguo' };

/**
 * Procura reserva por nome do hóspede OU pelo número da reserva do Booking.
 *
 *  Por nome são dois passos, porque a API não filtra reserva por nome: acha os hóspedes com
 *  `filter[name]` (busca parcial) e depois as reservas de cada `guest_id`.
 *
 *  Por código não há filtro nenhum, então varre a janela de datas e olha o `note` de cada reserva —
 *  e é só aqui que o texto da observação é tocado.
 */
export async function consultarReserva(
  busca: { nome?: string; codigo?: string },
  hoje = new Date(),
): Promise<ResultadoConsulta> {
  const nome = String(busca.nome ?? '').trim();
  const codigo = String(busca.codigo ?? '').trim();

  if (codigo) {
    if (codigo.replace(/[^A-Za-z0-9]/g, '').length < 4) return { achou: false, motivo: 'termo_curto' };
    const reservas = await hospedinV3.listReservations({
      checkInGte: diaRelativo(-DIAS_ATRAS, hoje),
      checkInLte: diaRelativo(DIAS_ADIANTE, hoje),
    });
    const casaram = reservas.filter((r) => observacaoTemCodigo(r.note, codigo));
    return casaram.length > 0
      ? { achou: true, reservas: casaram.map(paraReservaPublica) }
      : { achou: false, motivo: 'sem_resultado' };
  }

  // Nome curto demais acharia meia pousada; melhor pedir mais do que devolver lista errada.
  if (nome.length < 3) return { achou: false, motivo: 'termo_curto' };

  const hospedes = await hospedinV3.listGuestsByName(nome);
  if (hospedes.length === 0) return { achou: false, motivo: 'sem_resultado' };

  // **Mais de um hóspede com esse nome: não devolve nada.** Medido contra o Hospedin real em
  // 05/12/2026: "maria" casou com vários cadastros e teria devolvido 3 reservas de pessoas
  // diferentes — a secretária confirmaria ao hóspede data que não é dele, e pior, contaria a
  // estadia de outra pessoa a um estranho. Nome comum é exatamente o caso em que isso acontece.
  // Quem chama pede o nome completo ou o número da reserva.
  if (hospedes.length > 1) return { achou: false, motivo: 'ambiguo' };

  const reservas = await hospedinV3.listReservations({ guestId: hospedes[0].id }, 3);
  const achadas = reservas.map(paraReservaPublica);
  return achadas.length > 0 ? { achou: true, reservas: achadas } : { achou: false, motivo: 'sem_resultado' };
}
