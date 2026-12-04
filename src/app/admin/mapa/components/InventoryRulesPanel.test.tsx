import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { InventoryRulesPanel } from './InventoryRulesPanel';

const setup = (onSave = vi.fn(async () => ({ message: 'Regras salvas.' }))) => {
  render(<InventoryRulesPanel roomId="sup" totalUnits={6} fourGuestCeiling={2} margin={1} onSave={onSave} />);
  fireEvent.click(screen.getByTestId('rules-toggle-sup'));
  return onSave;
};

describe('InventoryRulesPanel', () => {
  it('mostra as regras atuais no resumo e nos controles', () => {
    setup();
    expect(screen.getByTestId('rules-summary-margin-sup').textContent).toContain('−1');
    expect(screen.getByTestId('rules-summary-std-sup').textContent).toContain('6');
    expect(screen.getByTestId('rules-summary-ceiling-sup').textContent).toContain('até 2');
    expect(screen.getByTestId('rules-std-value-sup').textContent).toBe('6');
    expect(screen.getByText('Teto STD')).toBeTruthy();
    expect(screen.getByText('Teto do quarto quádruplo')).toBeTruthy();
    expect(screen.getByTestId('rules-margin-sup-value').textContent).toBe('1');
    expect((screen.getByTestId('rules-save-sup') as HTMLButtonElement).disabled).toBe(true);
  });

  it('alterar mostra "não salvas", habilita salvar e envia os dois valores', async () => {
    const onSave = setup();
    fireEvent.click(screen.getByTestId('rules-margin-sup-minus'));
    expect(screen.getByTestId('rules-dirty-sup')).toBeTruthy();
    expect(screen.getByTestId('rules-zero-warning-sup')).toBeTruthy();
    fireEvent.click(screen.getByTestId('rules-ceiling-sup-plus'));
    fireEvent.click(screen.getByTestId('rules-save-sup'));
    await waitFor(() => expect(screen.getByTestId('rules-feedback-sup').textContent).toContain('Regras salvas.'));
    expect(onSave).toHaveBeenCalledWith({ inventoryFor4Guests: 3, inventoryMargin: 0 });
  });

  it('erro do servidor aparece no painel', async () => {
    setup(vi.fn(async () => { throw new Error('Falhou feio'); }));
    fireEvent.click(screen.getByTestId('rules-margin-sup-plus'));
    fireEvent.click(screen.getByTestId('rules-save-sup'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Falhou feio'));
  });

  it('respeita os limites 0 e total de quartos', () => {
    setup();
    for (let i = 0; i < 8; i += 1) fireEvent.click(screen.getByTestId('rules-ceiling-sup-plus'));
    expect(screen.getByTestId('rules-ceiling-sup-value').textContent).toBe('6');
    expect((screen.getByTestId('rules-ceiling-sup-plus') as HTMLButtonElement).disabled).toBe(true);
  });

  it('o teto STD é só leitura: não tem botão de mais nem de menos', () => {
    setup();
    expect(screen.queryByTestId('rules-std-sup-plus')).toBeNull();
    expect(screen.queryByTestId('rules-std-sup-minus')).toBeNull();
    expect(screen.getByLabelText('Aumentar Teto do quarto quádruplo')).toBeTruthy();
  });
});
