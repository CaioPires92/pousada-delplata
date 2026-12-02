import { describe, expect, it } from 'vitest';
import { bookingCountsAgainstFourGuestStock, fourGuestStockIsFromHospedin } from './four-guest-stock';

const sent = { hospedinRegisteredAt: new Date('2026-12-01T00:00:00Z') };
const notSent = { hospedinRegisteredAt: null };

describe('estoque de 4: quando a reserva desconta', () => {
  it('dia lido do Hospedin: reserva já lançada NÃO desconta de novo', () => {
    expect(bookingCountsAgainstFourGuestStock(sent, { hospedinUnits: 2, manualOverrideUnits: null })).toBe(false);
  });

  it('reserva ainda fora do Hospedin sempre desconta, mesmo em dia lido de lá', () => {
    expect(bookingCountsAgainstFourGuestStock(notSent, { hospedinUnits: 2, manualOverrideUnits: null })).toBe(true);
  });

  it('ajuste manual é do site: reserva lançada continua descontando', () => {
    expect(bookingCountsAgainstFourGuestStock(sent, { hospedinUnits: 2, manualOverrideUnits: 1 })).toBe(true);
  });

  it('dia sem linha ou nunca lido do Hospedin é do site: continua descontando', () => {
    expect(bookingCountsAgainstFourGuestStock(sent, undefined)).toBe(true);
    expect(bookingCountsAgainstFourGuestStock(sent, { hospedinUnits: null, manualOverrideUnits: null })).toBe(true);
    expect(fourGuestStockIsFromHospedin(null)).toBe(false);
  });
});
