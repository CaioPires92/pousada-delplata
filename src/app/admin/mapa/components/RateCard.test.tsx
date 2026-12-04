import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { RateCard } from './RateCard';

const baseProps = {
  status: 'ABERTO' as const,
  occupancy: 0,
  inventorySTD: 3,
  inventory4P: 1,
  price: 329,
  minLos: 1,
  cta: false,
  ctd: false,
  onStatusToggle: vi.fn(),
  onInventorySTDChange: vi.fn(),
  onInventory4PChange: vi.fn(),
  onPriceChange: vi.fn(),
  onMinLosChange: vi.fn(),
  onCTAToggle: vi.fn(),
  onCTDToggle: vi.fn(),
  testIdPrefix: 'sup-2026-12-10',
};

describe('RateCard: estoque de 4 pessoas', () => {
  it('ajuste manual mostra o botão que volta ao automático', () => {
    const onReset4P = vi.fn();
    render(<RateCard {...baseProps} source4P="manual" onReset4P={onReset4P} />);
    fireEvent.click(screen.getByTestId('reset-4p-sup-2026-12-10'));
    expect(onReset4P).toHaveBeenCalledTimes(1);
  });

  it('valor automático (Hospedin) não mostra o botão', () => {
    render(<RateCard {...baseProps} source4P="hospedin" onReset4P={vi.fn()} />);
    expect(screen.queryByTestId('reset-4p-sup-2026-12-10')).not.toBeInTheDocument();
  });

  it('sem a linha de 4 pessoas (show4P falso) não mostra nada dela', () => {
    render(<RateCard {...baseProps} show4P={false} source4P="manual" onReset4P={vi.fn()} />);
    expect(screen.queryByTestId('reset-4p-sup-2026-12-10')).not.toBeInTheDocument();
  });
});
