/**
 * Regra única de quando uma reserva já lançada no Hospedin desconta do estoque de 4 hóspedes.
 *
 * - Se o estoque do dia veio do Hospedin (lido pela sincronização, sem ajuste manual), o Hospedin já
 *   tirou o quarto da conta: descontar a reserva de novo venderia de menos (a regra é vender
 *   "livres do Hospedin − 1" e só).
 * - Se o valor é do site (ajuste manual, ou dia que nunca foi lido do Hospedin), o Hospedin não o
 *   enxerga: a reserva continua descontando.
 *
 * Reserva que ainda NÃO está no Hospedin sempre desconta, porque só o site a conhece.
 * O estoque padrão segue a mesma lógica (reserva lançada nunca desconta), pois ele sempre vem de lá.
 */
export type FourGuestStockRow = { hospedinUnits?: number | null; manualOverrideUnits?: number | null } | null | undefined;

export function fourGuestStockIsFromHospedin(row: FourGuestStockRow): boolean {
  return Boolean(row) && row!.hospedinUnits != null && row!.manualOverrideUnits == null;
}

export function bookingCountsAgainstFourGuestStock(
  booking: { hospedinRegisteredAt?: Date | null },
  row: FourGuestStockRow,
): boolean {
  return !booking.hospedinRegisteredAt || !fourGuestStockIsFromHospedin(row);
}
