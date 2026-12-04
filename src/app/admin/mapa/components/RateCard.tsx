'use client';

import React from 'react';
import { OccupancyRing } from './OccupancyRing';
import { InventoryControl } from './InventoryControl';
import { ToggleButton } from './ToggleButton';
import { cn } from '@/lib/utils';
import styles from '../mapa.module.css';

interface RateCardProps {
  status: 'ABERTO' | 'FECHADO' | 'ESGOTADO';
  occupancy: number;
  inventorySTD: number;
  inventory4P: number;
  price: number;
  minLos: number;
  cta: boolean;
  ctd: boolean;
  is4PNA?: boolean;
  show4P?: boolean;
  /** Origem do valor de 4P: `manual` (você ajustou) vence o automático do Hospedin. */
  source4P?: 'manual' | 'hospedin' | 'capacity';
  onReset4P?: () => void;
  onStatusToggle: () => void;
  onInventorySTDChange: (val: number) => void;
  onInventory4PChange: (val: number) => void;
  onPriceChange: (val: number) => void;
  onMinLosChange: (val: number) => void;
  onCTAToggle: () => void;
  onCTDToggle: () => void;
  onDragStart?: (event: React.MouseEvent, field: string) => void;
  onDragEnter?: (event: React.MouseEvent, field: string) => void;
  selectedFields?: string[];
  disabled?: boolean;
  testIdPrefix?: string;
}

export const RateCard: React.FC<RateCardProps> = ({
  status,
  occupancy,
  inventorySTD,
  inventory4P,
  price,
  minLos,
  cta,
  ctd,
  is4PNA = false,
  show4P = true,
  source4P,
  onReset4P,
  onStatusToggle,
  onInventorySTDChange,
  onInventory4PChange,
  onPriceChange,
  onMinLosChange,
  onCTAToggle,
  onCTDToggle,
  onDragStart,
  onDragEnter,
  selectedFields = [],
  disabled = false,
  testIdPrefix,
}) => {
  const isOpen = status === 'ABERTO';
  const isSoldOut = status === 'ESGOTADO';
  const [localPrice, setLocalPrice] = React.useState<string>(price ? price.toString() : '');

  // Sync local price when prop changes from outside (e.g. after save or fetch)
  React.useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setLocalPrice(price ? price.toString() : '');
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [price]);

  const handlePriceBlur = () => {
    const val = parseFloat(localPrice);
    if (!isNaN(val) && val !== price) {
      onPriceChange(val);
    } else if (isNaN(val)) {
        setLocalPrice(price ? price.toString() : '');
    }
  };

  const handlePriceKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      (e.target as HTMLInputElement).blur();
    }
  };

  return (
    <div className={cn(
      "flex flex-col w-[120px] min-w-[120px] transition-all border-r border-slate-100",
      !isOpen && (isSoldOut ? "bg-amber-50/30" : "bg-red-50/20")
    )}>
      {/* 1. Status Row */}
      <div 
        onMouseDown={(e) => onDragStart?.(e, 'status')}
        onMouseEnter={(e) => onDragEnter?.(e, 'status')}
        data-inventory-selection-cell="true"
        className={cn(
          "h-10 flex items-center justify-center border-b border-slate-100 px-2 cursor-cell select-none",
          selectedFields.includes('status') && styles.inventorySelectionCell
        )}
      >
        <button
          onClick={onStatusToggle}
          disabled={disabled}
          data-no-drag="true"
          className={cn(
            "px-3 py-1 rounded-full text-[9px] font-black tracking-widest transition-all flex items-center gap-1.5",
            isOpen
              ? "bg-emerald-100 text-emerald-700"
              : isSoldOut
                ? "bg-amber-100 text-amber-700"
                : "bg-red-100 text-red-700"
          )}
        >
          <div className={cn(
            "h-1.5 w-1.5 rounded-full animate-pulse",
            isOpen ? "bg-emerald-500" : isSoldOut ? "bg-amber-500" : "bg-red-500"
          )} />
          {status}
        </button>
      </div>

      {/* 2. Occupancy Row */}
      <div className="h-12 flex items-center justify-center border-b border-slate-100">
        <OccupancyRing percentage={occupancy} size={36} strokeWidth={4} />
      </div>

      {/* 3. Price Row */}
      <div 
        onMouseDown={(e) => onDragStart?.(e, 'price')}
        onMouseEnter={(e) => onDragEnter?.(e, 'price')}
        data-inventory-selection-cell="true"
        data-testid={testIdPrefix ? `price-cell-${testIdPrefix}` : undefined}
        className={cn(
          "h-12 flex items-center justify-center border-b border-slate-100 px-2 cursor-cell select-none",
          selectedFields.includes('price') && styles.inventorySelectionCell
        )}
      >
        <div className="relative w-full">
           <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-[9px] font-bold text-slate-400">R$</span>
            <input
               type="number"
                value={localPrice}
                onChange={(e) => setLocalPrice(e.target.value)}
                onBlur={handlePriceBlur}
                onKeyDown={handlePriceKeyDown}
                onFocus={(e) => e.target.select()}
                disabled={disabled}
                className="w-full pl-6 pr-1.5 py-1 bg-transparent border-none text-[11px] font-black text-slate-800 focus:outline-none transition-all text-right"
            />
        </div>
      </div>

      {/* 4. Inventory STD Row */}
      <div 
        onMouseDown={(e) => onDragStart?.(e, 'inventory')}
        onMouseEnter={(e) => onDragEnter?.(e, 'inventory')}
        data-inventory-selection-cell="true"
        data-testid={testIdPrefix ? `inventory-cell-${testIdPrefix}` : undefined}
        className={cn(
          "h-12 flex items-center justify-center border-b border-slate-100 px-2 cursor-cell select-none",
          selectedFields.includes('inventory') && styles.inventorySelectionCell
        )}
      >
        <InventoryControl
          label="STD"
          value={inventorySTD}
          onIncrement={() => onInventorySTDChange(inventorySTD + 1)}
          onDecrement={() => onInventorySTDChange(inventorySTD - 1)}
          disabled={disabled}
          hideLabel
        />
      </div>

      {/* 5. Inventory 4P Row */}
      {show4P && (
        <div
          onMouseDown={(e) => onDragStart?.(e, 'fourGuestInventory')}
          onMouseEnter={(e) => onDragEnter?.(e, 'fourGuestInventory')}
          data-inventory-selection-cell="true"
          className={cn(
            "relative h-12 flex items-center justify-center border-b border-slate-100 px-2 cursor-cell select-none",
            selectedFields.includes('fourGuestInventory') && styles.inventorySelectionCell
          )}
        >
          <InventoryControl
            label="4P"
            value={inventory4P}
            onIncrement={() => onInventory4PChange(inventory4P + 1)}
            onDecrement={() => onInventory4PChange(inventory4P - 1)}
            disabled={disabled}
            isNA={is4PNA}
            hideLabel
          />
          {source4P === 'manual' && onReset4P && (
            <button
              type="button"
              onClick={onReset4P}
              disabled={disabled}
              data-no-drag="true"
              title="Ajuste manual. Clique para voltar ao automático (Hospedin)."
              aria-label="Voltar o estoque de 4 pessoas ao automático"
              data-testid={testIdPrefix ? `reset-4p-${testIdPrefix}` : undefined}
              className="absolute right-1 top-0.5 rounded px-1 text-[8px] font-black uppercase text-blue-700 hover:bg-blue-50"
            >
              manual ↺
            </button>
          )}
        </div>
      )}

      {/* 6. MinLos Row */}
      <div 
        onMouseDown={(e) => onDragStart?.(e, 'minLos')}
        onMouseEnter={(e) => onDragEnter?.(e, 'minLos')}
        data-inventory-selection-cell="true"
        className={cn(
          "h-12 flex items-center justify-center border-b border-slate-100 px-2 cursor-cell select-none",
          selectedFields.includes('minLos') && styles.inventorySelectionCell
        )}
      >
        <InventoryControl
          label="Min"
          value={minLos}
          onIncrement={() => onMinLosChange(minLos + 1)}
          onDecrement={() => onMinLosChange(minLos - 1)}
          disabled={disabled}
          minValue={1}
          hideLabel
        />
      </div>

      {/* 7. CTA Row */}
      <div 
        onMouseDown={(e) => onDragStart?.(e, 'cta')}
        onMouseEnter={(e) => onDragEnter?.(e, 'cta')}
        data-inventory-selection-cell="true"
        data-testid={testIdPrefix ? `cta-cell-${testIdPrefix}` : undefined}
        className={cn(
          "h-10 flex items-center justify-center border-b border-slate-100 px-2 cursor-cell select-none",
          selectedFields.includes('cta') && styles.inventorySelectionCell
        )}
      >
        <ToggleButton
          label="Entrada"
          active={cta}
          onClick={onCTAToggle}
          disabled={disabled}
          className="w-full h-6 text-[8px] font-black uppercase tracking-tighter"
          data-no-drag="true"
        />
      </div>

      {/* 8. CTD Row */}
      <div 
        onMouseDown={(e) => onDragStart?.(e, 'ctd')}
        onMouseEnter={(e) => onDragEnter?.(e, 'ctd')}
        data-inventory-selection-cell="true"
        className={cn(
          "h-10 flex items-center justify-center px-2 cursor-cell select-none",
          selectedFields.includes('ctd') && styles.inventorySelectionCell
        )}
      >
        <ToggleButton
          label="Saída"
          active={ctd}
          onClick={onCTDToggle}
          disabled={disabled}
          className="w-full h-6 text-[8px] font-black uppercase tracking-tighter"
          data-no-drag="true"
        />
      </div>
    </div>
  );
};
