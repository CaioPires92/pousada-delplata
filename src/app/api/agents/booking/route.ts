import { NextResponse } from 'next/server';

import { consultarReserva } from '@/lib/booking-lookup';

/**
 * Consulta de reserva no Hospedin, para a secretária de IA responder "minha reserva está certa?".
 *
 *  **Esta rota pede token, e a `/api/agents/quote` não — a diferença é de propósito.** A cotação
 *  devolve preço público, que qualquer um vê no site. Esta devolve dado de reserva de hóspede: sem
 *  token, bastaria chutar nomes para listar quem está hospedado e quando. Então:
 *
 *   - **Falha fechada.** Sem `AGENTS_API_TOKEN` no ambiente, a rota responde 503 e não consulta
 *     nada. Esquecer de configurar derruba o recurso, nunca abre os dados.
 *   - Comparação em tempo constante, para o token não ser descoberto byte a byte.
 *
 *  O que sai daqui é só a lista branca de `booking-lookup.ts`: datas, situação, número de hóspedes e
 *  quantas acomodações. **A observação do Hospedin (campo `note`) nunca sai** — é lá que a pousada
 *  escreve nota interna sobre o hóspede.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function tokenConfere(recebido: string, esperado: string) {
  if (recebido.length !== esperado.length) return false;
  let diferenca = 0;
  for (let i = 0; i < recebido.length; i += 1) diferenca |= recebido.charCodeAt(i) ^ esperado.charCodeAt(i);
  return diferenca === 0;
}

function tokenDoAmbiente() {
  return String(process.env.AGENTS_API_TOKEN || '').replace(/\\n$/, '').trim();
}

function tokenDoPedido(request: Request) {
  const header = request.headers.get('authorization') ?? '';
  const bearer = /^Bearer\s+(.+)$/i.exec(header);
  if (bearer) return bearer[1].trim();
  return (request.headers.get('x-agents-token') ?? '').trim();
}

export async function GET(request: Request) {
  const esperado = tokenDoAmbiente();
  if (!esperado) {
    // Não diz "configure a variável X" para quem está do lado de fora; o detalhe vai para o log.
    console.error('AGENTS_BOOKING_LOOKUP_SEM_TOKEN: AGENTS_API_TOKEN ausente; a rota recusou sem consultar.');
    return NextResponse.json({ error: 'indisponivel' }, { status: 503 });
  }
  if (!tokenConfere(tokenDoPedido(request), esperado)) {
    return NextResponse.json({ error: 'nao_autorizado' }, { status: 401 });
  }

  const url = new URL(request.url);
  const nome = (url.searchParams.get('nome') ?? '').trim();
  const codigo = (url.searchParams.get('codigo') ?? '').trim();
  // telefone + desde (AAAA-MM-DD): a secretária confere se quem vai receber follow-up já reservou.
  const telefone = (url.searchParams.get('telefone') ?? '').trim();
  const desde = (url.searchParams.get('desde') ?? '').trim();
  if (!nome && !codigo && !telefone) {
    return NextResponse.json({ error: 'informe nome, codigo ou telefone' }, { status: 400 });
  }

  try {
    const resultado = await consultarReserva({ nome, codigo, telefone, desde });
    return NextResponse.json(resultado);
  } catch (error) {
    console.error('AGENTS_BOOKING_LOOKUP_FALHOU', error);
    return NextResponse.json({ error: 'consulta_falhou' }, { status: 502 });
  }
}
