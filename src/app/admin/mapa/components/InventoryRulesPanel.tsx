'use client';

import React, { useState } from 'react';
import { Minus, Plus, SlidersHorizontal } from 'lucide-react';
import { cn } from '@/lib/utils';

export type InventoryRulesValues = { inventoryFor4Guests: number; inventoryMargin: number };

export type InventoryRulesSaveResult = { message: string; warning?: string };

interface InventoryRulesPanelProps {
  roomId: string;
  totalUnits: number;
  fourGuestCeiling: number;
  margin: number;
  /** Salva no servidor. Rejeitar com Error mostra a mensagem no painel. */
  onSave: (values: InventoryRulesValues) => Promise<InventoryRulesSaveResult>;
}

function Stepper({
  label,
  hint,
  value,
  max,
  onChange,
  testId,
}: {
  label: string;
  hint: string;
  value: number;
  max: number;
  onChange: (value: number) => void;
  testId: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">{label}</span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={`Diminuir ${label}`}
          data-testid={`${testId}-minus`}
          disabled={value <= 0}
          onClick={() => onChange(value - 1)}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40"
        >
          <Minus className="h-4 w-4" />
        </button>
        <span data-testid={`${testId}-value`} className="min-w-[2ch] text-center text-lg font-black text-slate-800">
          {value}
        </span>
        <button
          type="button"
          aria-label={`Aumentar ${label}`}
          data-testid={`${testId}-plus`}
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
      <span className="max-w-[260px] text-[11px] leading-snug text-slate-500">{hint}</span>
    </div>
  );
}

export const InventoryRulesPanel: React.FC<InventoryRulesPanelProps> = ({
  roomId,
  totalUnits,
  fourGuestCeiling,
  margin,
  onSave,
}) => {
  const [open, setOpen] = useState(false);
  const [draftMargin, setDraftMargin] = useState(margin);
  const [draftCeiling, setDraftCeiling] = useState(fourGuestCeiling);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string; warning?: string } | null>(null);

  const dirty = draftMargin !== margin || draftCeiling !== fourGuestCeiling;
  const sellsExample = Math.max(0, totalUnits - draftMargin);

  const openPanel = () => {
    setDraftMargin(margin);
    setDraftCeiling(fourGuestCeiling);
    setFeedback(null);
    setOpen(true);
  };

  const save = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const result = await onSave({ inventoryFor4Guests: draftCeiling, inventoryMargin: draftMargin });
      setFeedback({ type: 'success', message: result.message, warning: result.warning });
    } catch (error) {
      setFeedback({ type: 'error', message: error instanceof Error ? error.message : 'Não foi possível salvar.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-2" data-testid={`inventory-rules-${roomId}`}>
      <div className="flex items-center gap-2">
        <span
          data-testid={`rules-summary-margin-${roomId}`}
          className="rounded-full border border-slate-100 bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-slate-500"
        >
          Margem: −{margin}
        </span>
        <span
          data-testid={`rules-summary-std-${roomId}`}
          className="rounded-full border border-slate-100 bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-slate-500"
        >
          Teto STD: {totalUnits}
        </span>
        <span
          data-testid={`rules-summary-ceiling-${roomId}`}
          className="rounded-full border border-slate-100 bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-slate-500"
        >
          Quádruplo: até {fourGuestCeiling}
        </span>
        <button
          type="button"
          data-testid={`rules-toggle-${roomId}`}
          onClick={() => (open ? setOpen(false) : openPanel())}
          className={cn(
            'flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-black uppercase tracking-widest transition-colors',
            open ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
          )}
        >
          <SlidersHorizontal className="h-3 w-3" />
          Regras de estoque
        </button>
      </div>

      {open && (
        <div className="w-full min-w-[320px] rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap gap-8">
            <div className="flex flex-col gap-1" data-testid={`rules-std-${roomId}`}>
              <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">Teto STD</span>
              <span data-testid={`rules-std-value-${roomId}`} className="text-lg font-black text-slate-800">
                {totalUnits}
              </span>
              <span className="max-w-[260px] text-[11px] leading-snug text-slate-500">
                Todos os {totalUnits} quartos do tipo. O site nunca vende mais que o Hospedin mostra livre, menos a margem.
                Para mudar esse número, use Admin &gt; Quartos.
              </span>
            </div>
            <Stepper
              label="Margem de segurança"
              testId={`rules-margin-${roomId}`}
              value={draftMargin}
              max={totalUnits}
              onChange={setDraftMargin}
              hint={`Quartos livres no Hospedin que o site não vende. Com margem ${draftMargin}, se o Hospedin mostrar ${totalUnits} livres o site vende ${sellsExample}.`}
            />
            <Stepper
              label="Teto do quarto quádruplo"
              testId={`rules-ceiling-${roomId}`}
              value={draftCeiling}
              max={totalUnits}
              onChange={setDraftCeiling}
              hint={`Quantos dos ${totalUnits} quartos recebem 4 pessoas (cama de casal + beliche ou solteiro). É um pedaço do teto STD, não se soma a ele. 0 fecha a venda para 4 neste tipo.`}
            />
          </div>

          {draftMargin === 0 && (
            <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-bold text-amber-700" data-testid={`rules-zero-warning-${roomId}`}>
              Margem 0: o site vai vender o último quarto livre do Hospedin.
            </p>
          )}

          <div className="mt-4 flex items-center gap-3">
            <button
              type="button"
              data-testid={`rules-save-${roomId}`}
              disabled={!dirty || saving}
              onClick={save}
              className="rounded-lg bg-slate-800 px-4 py-2 text-xs font-black uppercase tracking-widest text-white disabled:opacity-40"
            >
              {saving ? 'Salvando...' : 'Salvar regras'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => setOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold uppercase tracking-widest text-slate-600"
            >
              Fechar
            </button>
            {dirty && !saving && (
              <span data-testid={`rules-dirty-${roomId}`} className="text-[11px] font-bold text-amber-600">
                Alterações não salvas
              </span>
            )}
          </div>

          {feedback && (
            <div
              role={feedback.type === 'error' ? 'alert' : 'status'}
              data-testid={`rules-feedback-${roomId}`}
              className={cn(
                'mt-3 rounded-lg px-3 py-2 text-xs font-bold',
                feedback.type === 'success' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700',
              )}
            >
              {feedback.message}
              {feedback.warning && <div className="mt-1 text-amber-700">{feedback.warning}</div>}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
