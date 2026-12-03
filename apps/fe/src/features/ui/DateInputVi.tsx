'use client';

import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  formatDisplayDate,
  parseDisplayDateToIso,
  todayVietnamDate,
} from '../tasks/workspace-helpers';

export interface DateInputViProps {
  value: string;
  onChange: (nextIsoDate: string) => void;
  min?: string;
  required?: boolean;
  placeholder?: string;
  id?: string;
  ariaLabel?: string;
  align?: 'left' | 'right';
  className?: string;
}

const WEEKDAY_HEADERS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function parseIsoYearMonth(isoDate: string): { year: number; month: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]) };
}

function buildMonthCells(year: number, month: number): Array<{ iso: string | null; day: number | null }> {
  const firstDay = new Date(Date.UTC(year, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  // Monday = 0 .. Sunday = 6
  const startOffset = (firstDay.getUTCDay() + 6) % 7;

  const cells: Array<{ iso: string | null; day: number | null }> = [];
  for (let i = 0; i < startOffset; i += 1) {
    cells.push({ iso: null, day: null });
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    cells.push({ iso, day: d });
  }
  return cells;
}

function getDateValidationMessage(
  rawText: string,
  required: boolean,
  min?: string,
): string {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return required ? 'Vui lòng chọn hoặc nhập ngày theo định dạng dd/MM/yyyy.' : '';
  }
  const parsed = parseDisplayDateToIso(trimmed);
  if (!parsed) {
    return 'Ngày không hợp lệ. Vui lòng nhập theo định dạng dd/MM/yyyy.';
  }
  if (min && parsed < min) {
    return `Ngày phải từ ${formatDisplayDate(min)} trở đi.`;
  }
  return '';
}

/**
 * Locale-independent dd/MM/yyyy date input with a Vietnamese Monday-first calendar picker.
 * Stores and emits YYYY-MM-DD ISO dates so API contracts remain unchanged.
 */
export function DateInputVi({
  value,
  onChange,
  min,
  required = false,
  placeholder = 'dd/MM/yyyy',
  id,
  ariaLabel,
  align = 'left',
  className = '',
}: DateInputViProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [editingDraft, setEditingDraft] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [browseYm, setBrowseYm] = useState<{ year: number; month: number } | null>(null);

  const displayText = editingDraft ?? (value ? formatDisplayDate(value) : '');
  const todayIso = todayVietnamDate();

  const activeYm = useMemo(() => {
    if (browseYm) return browseYm;
    return (
      parseIsoYearMonth(value) ??
      (min ? parseIsoYearMonth(min) : null) ??
      parseIsoYearMonth(todayIso) ?? { year: 2026, month: 1 }
    );
  }, [browseYm, min, todayIso, value]);

  const monthCells = useMemo(
    () => buildMonthCells(activeYm.year, activeYm.month),
    [activeYm.month, activeYm.year],
  );

  useEffect(() => {
    if (!inputRef.current) return;
    inputRef.current.setCustomValidity(getDateValidationMessage(displayText, required, min));
  }, [displayText, min, required]);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
        setBrowseYm(null);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        setBrowseYm(null);
      }
    }
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  function shiftMonth(delta: number) {
    const dt = new Date(Date.UTC(activeYm.year, activeYm.month - 1 + delta, 1));
    setBrowseYm({ year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1 });
  }

  function handleSelectIso(nextIso: string) {
    setEditingDraft(null);
    setOpen(false);
    setBrowseYm(null);
    onChange(nextIso);
    if (inputRef.current) {
      inputRef.current.setCustomValidity('');
    }
  }

  function handleTextChange(raw: string) {
    setEditingDraft(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      if (!required) {
        onChange('');
      }
      if (inputRef.current) {
        inputRef.current.setCustomValidity(
          required ? 'Vui lòng chọn hoặc nhập ngày theo định dạng dd/MM/yyyy.' : '',
        );
      }
      return;
    }

    const parsed = parseDisplayDateToIso(trimmed);
    if (parsed && (!min || parsed >= min)) {
      onChange(parsed);
      setBrowseYm(parseIsoYearMonth(parsed));
    }
    if (inputRef.current) {
      inputRef.current.setCustomValidity(getDateValidationMessage(raw, required, min));
    }
  }

  function handleBlur() {
    if (editingDraft === null) return;
    const trimmed = editingDraft.trim();
    if (!trimmed && !required) {
      setEditingDraft(null);
      onChange('');
      return;
    }
    const parsed = parseDisplayDateToIso(trimmed);
    if (parsed && (!min || parsed >= min)) {
      setEditingDraft(null);
      onChange(parsed);
      return;
    }
    setEditingDraft(null);
  }

  const todayDisabled = Boolean(min && todayIso < min);

  return (
    <div ref={rootRef} className="relative">
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          required={required}
          aria-label={ariaLabel}
          placeholder={placeholder}
          value={displayText}
          onFocus={() => setEditingDraft(displayText)}
          onChange={(e) => handleTextChange(e.target.value)}
          onBlur={handleBlur}
          className={`pr-9 ${className}`}
        />
        <button
          type="button"
          aria-label="Mở lịch chọn ngày"
          aria-expanded={open}
          onClick={() => {
            setOpen((prev) => {
              const next = !prev;
              if (!next) setBrowseYm(null);
              return next;
            });
          }}
          className="absolute right-1.5 flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-blue-50 hover:text-blue-600 dark:text-slate-400 dark:hover:bg-blue-950/60 dark:hover:text-blue-400"
        >
          <Calendar className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Chọn ngày"
          className={`animate-modal-in absolute top-full z-50 mt-1.5 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-[var(--surface-card)] p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900 ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="Tháng trước"
              onClick={() => shiftMonth(-1)}
              className="rounded-lg p-1.5 text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={2} />
            </button>
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Tháng {activeYm.month}, {activeYm.year}
            </span>
            <button
              type="button"
              aria-label="Tháng sau"
              onClick={() => shiftMonth(1)}
              className="rounded-lg p-1.5 text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ChevronRight className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>

          <div className="mb-1 grid grid-cols-7 gap-1 text-center">
            {WEEKDAY_HEADERS.map((label) => (
              <span
                key={label}
                className="py-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500"
              >
                {label}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {monthCells.map((cell, idx) => {
              if (!cell.iso || cell.day === null) {
                return <span key={`empty-${idx}`} className="h-8" />;
              }
              const disabled = Boolean(min && cell.iso < min);
              const selected = cell.iso === value;
              const isToday = cell.iso === todayIso;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  disabled={disabled}
                  onClick={() => handleSelectIso(cell.iso!)}
                  className={`flex h-8 w-full items-center justify-center rounded-lg text-xs font-medium transition-colors ${
                    selected
                      ? 'bg-blue-600 font-semibold text-white shadow-xs'
                      : disabled
                        ? 'cursor-not-allowed text-slate-300 dark:text-slate-600'
                        : isToday
                          ? 'border border-blue-400 bg-blue-50/70 font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 text-xs dark:border-slate-800">
            <button
              type="button"
              disabled={todayDisabled}
              onClick={() => handleSelectIso(todayIso)}
              className="rounded-lg px-2 py-1 font-medium text-blue-600 transition-colors hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40 dark:text-blue-400 dark:hover:bg-blue-950/60"
            >
              Hôm nay ({formatDisplayDate(todayIso)})
            </button>
            {!required && value && (
              <button
                type="button"
                onClick={() => handleSelectIso('')}
                className="rounded-lg px-2 py-1 font-medium text-slate-500 transition-colors hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                Xóa
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
