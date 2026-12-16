import { describe, expect, it, vi, beforeEach } from 'vitest';

import {
  codigosNaObservacao,
  consultarReserva,
  finalDoTelefone,
  observacaoTemCodigo,
  paraReservaPublica,
} from '@/lib/booking-lookup';
import { hospedinV3 } from '@/lib/hospedin';

/** A nota interna que o Caio deu como exemplo, no mesmo campo onde fica o número do Booking. */
const NOTA_VENENOSA = '#4821997365 - casal, chegada tarde. hóspede chato, reclamou do café em 2025.';

const reservaCrua = {
  id: 'r_12',
  kind: 'single' as const,
  check_in: '2026-12-19T14:00:00Z',
  check_out: '2026-12-20T11:00:00Z',
  guest_id: 7,
  sale_channel_id: 3,
  note: NOTA_VENENOSA,
  units: [
    { unit_id: 1, place_id: 55, place_type_id: 2, status: 'reservation', adults: 2, children: 2 },
  ],
};

describe('paraReservaPublica: lista branca, e a observação morre aqui', () => {
  it('não devolve a observação, nem nenhum pedaço dela', () => {
    const publica = paraReservaPublica(reservaCrua);
    const json = JSON.stringify(publica);
    expect(json).not.toContain('chato');
    expect(json).not.toContain('reclamou');
    expect(json).not.toContain('café');
    expect(json).not.toContain('#4821997365');
    expect('note' in publica).toBe(false);
  });

  it('o objeto tem exatamente os campos permitidos, e nada além', () => {
    expect(Object.keys(paraReservaPublica(reservaCrua)).sort()).toEqual(
      ['acomodacoes', 'adultos', 'criancas', 'entrada', 'id', 'saida', 'situacao'],
    );
  });

  it('traduz o que o hóspede entende: dia, situação e quantidade', () => {
    const publica = paraReservaPublica(reservaCrua);
    expect(publica.entrada).toBe('2026-12-19');
    expect(publica.saida).toBe('2026-12-20');
    expect(publica.situacao).toBe('reservation');
    expect(publica.adultos).toBe(2);
    expect(publica.criancas).toBe(2);
    expect(publica.acomodacoes).toBe(1);
  });

  it('campo novo no Hospedin não entra sozinho na resposta', () => {
    const comCampoNovo = { ...reservaCrua, internal_risk_score: 9, note: NOTA_VENENOSA } as any;
    expect(JSON.stringify(paraReservaPublica(comCampoNovo))).not.toContain('internal_risk_score');
  });
});

describe('o número da reserva do Booking, depois do #', () => {
  it('acha o código e ignora o resto da nota', () => {
    expect(codigosNaObservacao(NOTA_VENENOSA)).toEqual(['4821997365']);
  });

  it('casa ignorando pontuação e caixa', () => {
    expect(observacaoTemCodigo(NOTA_VENENOSA, '4821997365')).toBe(true);
    expect(observacaoTemCodigo(NOTA_VENENOSA, '482.199.7365')).toBe(true);
    expect(observacaoTemCodigo('#AB-12CD reserva booking', 'ab12cd')).toBe(true);
  });

  it('não casa com código errado, curto ou ausente', () => {
    expect(observacaoTemCodigo(NOTA_VENENOSA, '9999999999')).toBe(false);
    expect(observacaoTemCodigo(NOTA_VENENOSA, '48')).toBe(false);
    expect(observacaoTemCodigo('sem cerquilha nenhuma', '4821997365')).toBe(false);
    expect(observacaoTemCodigo(null, '4821997365')).toBe(false);
  });

  it('texto sem # não vira código, mesmo contendo o número', () => {
    expect(codigosNaObservacao('reserva 4821997365 do booking')).toEqual([]);
  });
});

describe('consultarReserva', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('por código: varre a janela e devolve só a que casa, sem a observação', async () => {
    vi.spyOn(hospedinV3, 'listReservations').mockResolvedValue([
      { ...reservaCrua, id: 'r_1', note: '#1111111111 outro hóspede' },
      { ...reservaCrua, id: 'r_2', note: NOTA_VENENOSA },
    ] as any);

    const r = await consultarReserva({ codigo: '4821997365' });
    expect(r.achou).toBe(true);
    if (!r.achou) return;
    expect(r.reservas.map((x) => x.id)).toEqual(['r_2']);
    expect(JSON.stringify(r)).not.toContain('chato');
  });

  it('por nome: acha o hóspede e depois as reservas dele', async () => {
    const porNome = vi.spyOn(hospedinV3, 'listGuestsByName').mockResolvedValue([{ id: 7, name: 'João da Silva' }]);
    vi.spyOn(hospedinV3, 'listReservations').mockResolvedValue([reservaCrua] as any);

    const r = await consultarReserva({ nome: 'joao' });
    expect(porNome).toHaveBeenCalledWith('joao');
    expect(r.achou).toBe(true);
    if (!r.achou) return;
    expect(r.reservas[0].entrada).toBe('2026-12-19');
    // O nome do hóspede também não volta: quem perguntou já sabe o próprio nome.
    expect(JSON.stringify(r)).not.toContain('João');
  });

  it('nome que casa com MAIS DE UM hóspede não devolve reserva de ninguém', async () => {
    // Medido com o Hospedin real em 05/12/2026: "maria" casava com vários cadastros, e a versão
    // anterior devolvia as 3 reservas juntas — estadia de estranho contada para o hóspede errado.
    vi.spyOn(hospedinV3, 'listGuestsByName').mockResolvedValue([
      { id: 1, name: 'Maria Silva' },
      { id: 2, name: 'Maria Souza' },
    ]);
    const listar = vi.spyOn(hospedinV3, 'listReservations');
    expect(await consultarReserva({ nome: 'maria' })).toEqual({ achou: false, motivo: 'ambiguo' });
    expect(listar).not.toHaveBeenCalled();
  });

  it('um hóspede só: devolve as reservas dele', async () => {
    vi.spyOn(hospedinV3, 'listGuestsByName').mockResolvedValue([{ id: 7, name: 'João da Silva' }]);
    vi.spyOn(hospedinV3, 'listReservations').mockResolvedValue([reservaCrua] as any);
    const r = await consultarReserva({ nome: 'joao da silva' });
    expect(r.achou).toBe(true);
  });

  it('nome curto não vira varredura da pousada inteira', async () => {
    const porNome = vi.spyOn(hospedinV3, 'listGuestsByName');
    const r = await consultarReserva({ nome: 'jo' });
    expect(r).toEqual({ achou: false, motivo: 'termo_curto' });
    expect(porNome).not.toHaveBeenCalled();
  });

  it('sem resultado é resposta, não erro', async () => {
    vi.spyOn(hospedinV3, 'listGuestsByName').mockResolvedValue([]);
    expect(await consultarReserva({ nome: 'ninguem' })).toEqual({ achou: false, motivo: 'sem_resultado' });
  });
});

describe('consultarReserva por telefone (follow-up da secretária)', () => {
  beforeEach(() => vi.restoreAllMocks());
  const hoje = new Date('2026-12-16T12:00:00Z');

  it('casa pelos últimos 8 dígitos, qualquer que seja o formato do cadastro', () => {
    expect(finalDoTelefone('5519998146941')).toBe('98146941');
    expect(finalDoTelefone('(19) 99814-6941')).toBe('98146941');
    expect(finalDoTelefone('123')).toBe('');
  });

  it('conv 206: reserva no nome de outra pessoa, achada pelo telefone', async () => {
    const listar = vi.spyOn(hospedinV3, 'listGuestsUpdatedSince').mockResolvedValue([
      { id: 1, phone: '11 98888-7777' },
      { id: 2, phone: '+55 (19) 99814-6941' },
    ]);
    const reservas = vi.spyOn(hospedinV3, 'listReservations').mockResolvedValue([
      { ...reservaCrua, check_in: '2027-01-04T14:00:00Z', check_out: '2027-01-10T11:00:00Z' },
    ] as any);

    const r = await consultarReserva({ telefone: '5519998146941', desde: '2026-12-10' }, hoje);
    expect(listar).toHaveBeenCalledWith('2026-12-10');
    expect(reservas).toHaveBeenCalledTimes(1);
    expect(reservas).toHaveBeenCalledWith({ guestId: 2 }, 3);
    expect(r.achou).toBe(true);
    if (!r.achou) return;
    expect(r.reservas[0].entrada).toBe('2027-01-04');
    expect(JSON.stringify(r)).not.toContain('chato');
  });

  it('cancelada e estadia já encerrada não contam como reserva', async () => {
    vi.spyOn(hospedinV3, 'listGuestsUpdatedSince').mockResolvedValue([{ id: 2, phone: '19998146941' }]);
    vi.spyOn(hospedinV3, 'listReservations').mockResolvedValue([
      { ...reservaCrua, check_in: '2027-01-04', check_out: '2027-01-10', units: [{ ...reservaCrua.units[0], status: 'canceled' }] },
      { ...reservaCrua, check_in: '2026-11-01', check_out: '2026-11-03' },
    ] as any);
    expect(await consultarReserva({ telefone: '19998146941', desde: '2026-12-10' }, hoje)).toEqual({ achou: false, motivo: 'sem_resultado' });
  });

  it('telefone que não está em cadastro nenhum: sem resultado, sem buscar reserva', async () => {
    vi.spyOn(hospedinV3, 'listGuestsUpdatedSince').mockResolvedValue([{ id: 1, phone: '11988887777' }]);
    const reservas = vi.spyOn(hospedinV3, 'listReservations');
    expect(await consultarReserva({ telefone: '19998146941', desde: '2026-12-10' }, hoje)).toEqual({ achou: false, motivo: 'sem_resultado' });
    expect(reservas).not.toHaveBeenCalled();
  });

  it('telefone curto ou data torta não viram varredura', async () => {
    const listar = vi.spyOn(hospedinV3, 'listGuestsUpdatedSince');
    expect(await consultarReserva({ telefone: '123', desde: '2026-12-10' }, hoje)).toEqual({ achou: false, motivo: 'termo_curto' });
    expect(await consultarReserva({ telefone: '19998146941', desde: 'ontem' }, hoje)).toEqual({ achou: false, motivo: 'termo_curto' });
    expect(listar).not.toHaveBeenCalled();
  });
});
