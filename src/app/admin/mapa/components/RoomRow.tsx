'use client';

import React, { useRef, useState } from 'react';
import { RateCard } from './RateCard';
import { getHorizontalSelection } from '../inventory-grid';
import { cn } from '@/lib/utils';
import { InventoryRulesPanel, type InventoryRulesSaveResult, type InventoryRulesValues } from './InventoryRulesPanel';

interface RoomRowProps {
  roomType: {
    id: string;
    name: string;
    capacity: number;
    description?: string;
  };
  dates: string[];
  calendarData: Record<string, any>;
  onRateUpdate: (date: string, field: string, value: any) => void;
  onDragStart: (event: any, roomId: string, field: any, dateKey: string) => void;
  onDragEnter: (event: any, roomId: string, field: any, dateKey: string) => void;
  inventoryDragState: any;
  inventorySelection: any;
  is4PNA?: boolean;
  show4P?: boolean;
  /** Volta o estoque de 4 pessoas de um dia ao automático (Hospedin). */
  onFourGuestReset?: (date: string) => void;
  /** Regras de estoque do tipo (margem e teto de 4 pessoas), editáveis no cabeçalho. */
  inventoryRules?: { totalUnits: number; margin: number; fourGuestCeiling: number };
  onSaveInventoryRules?: (values: InventoryRulesValues) => Promise<InventoryRulesSaveResult>;
}

export const RoomRow: React.FC<RoomRowProps> = ({
  roomType,
  dates,
  calendarData,
  onRateUpdate,
  onDragStart,
  onDragEnter,
  inventoryDragState,
  inventorySelection,
  is4PNA = false,
  show4P = true,
  onFourGuestReset,
  inventoryRules,
  onSaveInventoryRules,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [startX, setStartX] = useState(0);
  const [scrollLeft, setScrollLeft] = useState(0);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!scrollRef.current) return;
    setIsDragging(true);
    setStartX(e.pageX - scrollRef.current.offsetLeft);
    setScrollLeft(scrollRef.current.scrollLeft);
  };

  const handleMouseLeave = () => {
    setIsDragging(false);
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || !scrollRef.current) return;
    e.preventDefault();
    const x = e.pageX - scrollRef.current.offsetLeft;
    const walk = (x - startX) * 2; // Scroll speed
    scrollRef.current.scrollLeft = scrollLeft - walk;
  };

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget;
    const newScrollLeft = target.scrollLeft;
    document.querySelectorAll('.sync-scroll-container').forEach((el) => {
      if (el !== target && el.scrollLeft !== newScrollLeft) {
        el.scrollLeft = newScrollLeft;
      }
    });
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden mb-8">
      {/* Room Header Banner */}
      <div className="bg-slate-50 px-6 py-3 border-b border-slate-200 flex items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider">{roomType.name}</h3>
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest bg-white px-2 py-0.5 rounded-full border border-slate-100">
             Capacidade: {roomType.capacity} pessoas
          </span>
        </div>
        {inventoryRules && onSaveInventoryRules && (
          <InventoryRulesPanel
            roomId={roomType.id}
            totalUnits={inventoryRules.totalUnits}
            fourGuestCeiling={inventoryRules.fourGuestCeiling}
            margin={inventoryRules.margin}
            onSave={onSaveInventoryRules}
          />
        )}
      </div>

      <div className="flex">
        {/* Fixed Labels Column */}
        <div className="w-[100px] min-w-[100px] bg-slate-50/50 border-r border-slate-200 flex flex-col">
          {/* Header Placeholder (Matches the date header height) */}
          <div className="h-12 border-b border-slate-100 bg-slate-100/30" />
          
          <div className="h-10 border-b border-slate-100 flex items-center px-4">
            <span className="text-[9px] font-black text-slate-400 uppercase">Status</span>
          </div>
          <div className="h-12 border-b border-slate-100 flex items-center px-4">
            <span className="text-[9px] font-black text-slate-400 uppercase">Ocupação</span>
          </div>
          <div className="h-12 border-b border-slate-100 flex items-center px-4">
            <span className="text-[9px] font-black text-slate-400 uppercase">Preço</span>
          </div>
          <div className="h-12 border-b border-slate-100 flex items-center px-4">
            <span className="text-[9px] font-black text-slate-400 uppercase">STD</span>
          </div>
          {show4P && (
            <div className="h-12 border-b border-slate-100 flex items-center px-4">
              <span className="text-[9px] font-black text-slate-400 uppercase">4 pessoas</span>
            </div>
          )}
          <div className="h-12 border-b border-slate-100 flex items-center px-4">
            <span className="text-[9px] font-black text-slate-400 uppercase">Min. Noites</span>
          </div>
          <div className="h-10 border-b border-slate-100 flex items-center px-4">
            <span className="text-[9px] font-black text-slate-400 uppercase">CTA (Entr)</span>
          </div>
          <div className="h-10 flex items-center px-4">
            <span className="text-[9px] font-black text-slate-400 uppercase">CTD (Saída)</span>
          </div>
        </div>

        {/* Scrollable Day Columns */}
        <div 
          ref={scrollRef}
          onMouseDown={handleMouseDown}
          onMouseLeave={handleMouseLeave}
          onMouseUp={handleMouseUp}
          onMouseMove={handleMouseMove}
          onScroll={handleScroll}
          className={cn(
            "flex overflow-x-auto select-none transition-all scrollbar-thin scrollbar-thumb-slate-300 scrollbar-track-transparent hover:scrollbar-thumb-slate-400 sync-scroll-container",
            isDragging ? "cursor-grabbing" : "cursor-grab"
          )}
        >
          {dates.map((date) => {
            const data = calendarData[date] || {};
            const occupancy = data.available !== undefined 
              ? (Math.max(data.bookingsCount, data.occupiedUnits || 0) / data.capacityTotal) * 100 
              : 0;
            const inventorySTD = data.totalInventory || 0;
            const status = data.stopSell ? 'FECHADO' : inventorySTD === 0 ? 'ESGOTADO' : 'ABERTO';
            const inventory4P = data.fourGuestInventory || 0;
            const price = data.price || 0;
            const minLos = data.minLos || 1;
            const cta = data.cta || false;
            const ctd = data.ctd || false;

            const dateObj = new Date(date + 'T00:00:00');
            const isWeekend = dateObj.getDay() === 0 || dateObj.getDay() === 6;

            // Calculate selection state for visual feedback
            const selectedFields: string[] = [];
            if (inventorySelection && inventorySelection.roomId === roomType.id && inventorySelection.dates.includes(date)) {
              selectedFields.push(inventorySelection.field);
            }
            if (inventoryDragState && inventoryDragState.roomId === roomType.id) {
              const draggedDates = getHorizontalSelection(dates, inventoryDragState.startDate, inventoryDragState.currentDate);
              if (draggedDates.includes(date)) {
                selectedFields.push(inventoryDragState.field);
              }
            }

            return (
              <div key={`${roomType.id}-${date}`} className="flex flex-col">
                {/* Date Header Sub-row */}
                <div className={cn(
                  "h-12 border-b border-slate-100 flex flex-col items-center justify-center px-4 border-r border-slate-50 gap-1",
                  isWeekend ? "bg-slate-50/80" : "bg-white"
                )}>
                  <span className="text-[8px] font-black text-slate-400 uppercase tracking-[0.1em]">
                    {new Intl.DateTimeFormat('pt-BR', { weekday: 'short', timeZone: 'UTC' }).format(dateObj).replace('.', '')}
                  </span>
                  <span className="text-[10px] font-black text-slate-700 leading-none">
                    {new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', timeZone: 'UTC' }).format(dateObj)}
                  </span>
                </div>

                <RateCard
                  status={status}
                  occupancy={occupancy}
                  inventorySTD={inventorySTD}
                  inventory4P={inventory4P}
                  price={price}
                  minLos={minLos}
                  cta={cta}
                  ctd={ctd}
                  is4PNA={is4PNA}
                  show4P={show4P}
                  source4P={data.fourGuestInventorySource}
                  onReset4P={onFourGuestReset ? () => onFourGuestReset(date) : undefined}
                  selectedFields={selectedFields}
                  onStatusToggle={() => onRateUpdate(date, 'stopSell', !data.stopSell)}
                  onInventorySTDChange={(val) => onRateUpdate(date, 'inventory', val)}
                  onInventory4PChange={(val) => onRateUpdate(date, 'fourGuestInventory', val)}
                  onPriceChange={(val) => onRateUpdate(date, 'price', val)}
                  onMinLosChange={(val) => onRateUpdate(date, 'minLos', val)}
                  onCTAToggle={() => onRateUpdate(date, 'cta', !cta)}
                  onCTDToggle={() => onRateUpdate(date, 'ctd', !ctd)}
                  onDragStart={(e, field) => onDragStart(e, roomType.id, field, date)}
                  onDragEnter={(e, field) => onDragEnter(e, roomType.id, field, date)}
                  testIdPrefix={`${roomType.id}-${date}`}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
