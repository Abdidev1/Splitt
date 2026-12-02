import { useState } from 'react';
import { Check, Delete, Trash2, X } from 'lucide-react';
import { formatMoney } from '../utils/splitMath.ts';

interface QuickPriceKeypadProps {
  title: string;
  initialCents: number;
  currency: string;
  onSave: (cents: number) => void;
  onDelete?: () => void;
  onClose: () => void;
}

export function QuickPriceKeypad({
  title,
  initialCents,
  currency,
  onSave,
  onDelete,
  onClose,
}: QuickPriceKeypadProps) {
  const [cents, setCents] = useState(initialCents);
  const [rawDigits, setRawDigits] = useState<string | null>(null);

  const nudge = (deltaCents: number) => {
    setRawDigits(null);
    setCents((prev) => Math.max(0, prev + deltaCents));
  };

  const pressDigit = (digit: string) => {
    const base = rawDigits === null ? '' : rawDigits;
    if (base.length >= 7) return;
    const next = base + digit;
    setRawDigits(next);
    setCents(parseInt(next, 10) || 0);
  };

  const pressBackspace = () => {
    if (rawDigits === null) {
      const str = String(cents);
      const next = str.slice(0, -1);
      setRawDigits(next);
      setCents(parseInt(next, 10) || 0);
      return;
    }
    const next = rawDigits.slice(0, -1);
    setRawDigits(next);
    setCents(parseInt(next, 10) || 0);
  };

  const pressClear = () => {
    setRawDigits('');
    setCents(0);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14141A]/65 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Edit price for ${title}`}
    >
      <div
        className="w-full sm:max-w-sm bg-white dark:bg-[#1D1D25] rounded-t-[32px] sm:rounded-[28px] border border-black/10 dark:border-[#2B2B36] shadow-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 bg-slate-200 dark:bg-white/20 rounded-full mx-auto mb-4 sm:hidden" />

        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Quick Price Fix</p>
            <h3 className="font-display font-bold text-base text-[#14141A] dark:text-white truncate">
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 flex items-center justify-center rounded-full text-slate-500 dark:text-slate-400 hover:bg-black/5 dark:hover:bg-white/10 hover:text-[#14141A] dark:hover:text-white transition-colors"
            aria-label="Close price editor"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Display readout */}
        <div className="bg-[#F2F1F7] dark:bg-[#14141A] border border-black/5 dark:border-[#2B2B36] rounded-2xl px-4 py-3 mb-3 flex items-center justify-between">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Amount</span>
          <span className="font-mono text-2xl font-bold tabular-nums text-[#5E28D6] dark:text-[#BAF93A]">
            {formatMoney(cents, currency)}
          </span>
        </div>

        {/* 1-tap nudge buttons */}
        <div className="grid grid-cols-4 gap-2 mb-3">
          {[
            { label: '-$1', delta: -100 },
            { label: '-$0.50', delta: -50 },
            { label: '+$0.50', delta: 50 },
            { label: '+$1', delta: 100 },
          ].map((btn) => (
            <button
              key={btn.label}
              type="button"
              onClick={() => nudge(btn.delta)}
              className="min-h-[42px] rounded-full bg-[#F2F1F7] dark:bg-[#262632] hover:bg-[#88F7F4] hover:text-[#14141A] active:scale-[0.97] text-xs font-mono font-bold text-[#14141A] dark:text-slate-100 transition-all"
            >
              {btn.label}
            </button>
          ))}
        </div>

        {/* Tap keypad */}
        <div className="grid grid-cols-3 gap-2 mb-4">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => pressDigit(d)}
              className="min-h-[48px] rounded-2xl border border-black/5 dark:border-[#2B2B36] bg-[#F8F7FC] dark:bg-[#23232D] hover:bg-slate-100 dark:hover:bg-[#2D2D3B] font-mono text-lg font-bold text-[#14141A] dark:text-white transition-colors"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={pressClear}
            className="min-h-[48px] rounded-2xl border border-black/5 dark:border-[#2B2B36] bg-[#F2F1F7] dark:bg-[#14141A] hover:bg-slate-200 dark:hover:bg-[#262632] text-xs font-bold text-slate-600 dark:text-slate-300 transition-colors"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => pressDigit('0')}
            className="min-h-[48px] rounded-2xl border border-black/5 dark:border-[#2B2B36] bg-[#F8F7FC] dark:bg-[#23232D] hover:bg-slate-100 dark:hover:bg-[#2D2D3B] font-mono text-lg font-bold text-[#14141A] dark:text-white transition-colors"
          >
            0
          </button>
          <button
            type="button"
            onClick={pressBackspace}
            className="min-h-[48px] rounded-2xl border border-black/5 dark:border-[#2B2B36] bg-[#F2F1F7] dark:bg-[#14141A] hover:bg-slate-200 dark:hover:bg-[#262632] flex items-center justify-center text-slate-700 dark:text-slate-200 transition-colors"
            aria-label="Backspace"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          {onDelete && (
            <button
              type="button"
              onClick={() => {
                onDelete();
                onClose();
              }}
              className="min-h-[48px] px-4 rounded-full border border-rose-300 dark:border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold text-sm flex items-center justify-center gap-1.5 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              <span>Remove</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onSave(cents);
              onClose();
            }}
            className="flex-1 min-h-[48px] px-5 rounded-full bg-[#BAF93A] hover:bg-[#aef02b] text-[#14141A] font-bold text-sm flex items-center justify-center gap-2 transition-colors active:scale-[0.99]"
          >
            <Check className="w-4 h-4 stroke-[2.5]" />
            <span>Save Price</span>
          </button>
        </div>
      </div>
    </div>
  );
}
