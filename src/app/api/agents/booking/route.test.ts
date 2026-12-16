import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/lib/booking-lookup', () => ({ consultarReserva: vi.fn() }));

import { consultarReserva } from '@/lib/booking-lookup';
import { GET } from './route';

const pedir = (query: string, headers: Record<string, string> = {}) =>
  GET(new Request(`https://exemplo.test/api/agents/booking?${query}`, { headers }));

const TOKEN = 'token-de-teste-bem-comprido';

describe('/api/agents/booking: dado de hóspede não sai sem token', () => {
  const ambienteAntes = process.env.AGENTS_API_TOKEN;

  beforeEach(() => {
    vi.mocked(consultarReserva).mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    process.env.AGENTS_API_TOKEN = TOKEN;
  });
  afterEach(() => {
    if (ambienteAntes === undefined) delete process.env.AGENTS_API_TOKEN;
    else process.env.AGENTS_API_TOKEN = ambienteAntes;
  });

  it('sem token no ambiente: falha FECHADA, 503 e sem consultar nada', async () => {
    delete process.env.AGENTS_API_TOKEN;
    const r = await pedir('nome=joao', { authorization: `Bearer ${TOKEN}` });
    expect(r.status).toBe(503);
    expect(consultarReserva).not.toHaveBeenCalled();
  });

  it('sem token no pedido: 401 e sem consultar nada', async () => {
    const r = await pedir('nome=joao');
    expect(r.status).toBe(401);
    expect(consultarReserva).not.toHaveBeenCalled();
  });

  it('token errado: 401, mesmo com o tamanho certo', async () => {
    const r = await pedir('nome=joao', { authorization: `Bearer ${'x'.repeat(TOKEN.length)}` });
    expect(r.status).toBe(401);
    expect(consultarReserva).not.toHaveBeenCalled();
  });

  it('token certo e nome: consulta e devolve', async () => {
    vi.mocked(consultarReserva).mockResolvedValue({
      achou: true,
      reservas: [{ id: 'r_1', entrada: '2026-12-19', saida: '2026-12-20', situacao: 'reservation', adultos: 2, criancas: 0, acomodacoes: 1 }],
    });
    const r = await pedir('nome=joao', { authorization: `Bearer ${TOKEN}` });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ achou: true });
  });

  it('aceita o token no cabeçalho próprio também', async () => {
    vi.mocked(consultarReserva).mockResolvedValue({ achou: false, motivo: 'sem_resultado' });
    const r = await pedir('codigo=4821997365', { 'x-agents-token': TOKEN });
    expect(r.status).toBe(200);
  });

  it('telefone e desde chegam à consulta', async () => {
    vi.mocked(consultarReserva).mockResolvedValue({ achou: false, motivo: 'sem_resultado' });
    const r = await pedir('telefone=5519998146941&desde=2026-12-10', { authorization: `Bearer ${TOKEN}` });
    expect(r.status).toBe(200);
    expect(consultarReserva).toHaveBeenCalledWith({ nome: '', codigo: '', telefone: '5519998146941', desde: '2026-12-10' });
  });

  it('telefone sem token: 401', async () => {
    const r = await pedir('telefone=5519998146941&desde=2026-12-10');
    expect(r.status).toBe(401);
    expect(consultarReserva).not.toHaveBeenCalled();
  });

  it('sem nome e sem código: 400, e não chama o Hospedin', async () => {
    const r = await pedir('', { authorization: `Bearer ${TOKEN}` });
    expect(r.status).toBe(400);
    expect(consultarReserva).not.toHaveBeenCalled();
  });

  it('falha do Hospedin vira 502, sem vazar a mensagem do erro', async () => {
    vi.mocked(consultarReserva).mockRejectedValue(new Error('Hospedin v3 GET bookings: 500 segredo-no-corpo'));
    const r = await pedir('nome=joao', { authorization: `Bearer ${TOKEN}` });
    expect(r.status).toBe(502);
    expect(JSON.stringify(await r.json())).not.toContain('segredo-no-corpo');
  });
});
