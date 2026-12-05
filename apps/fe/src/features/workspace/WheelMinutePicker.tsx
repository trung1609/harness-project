'use client';

import { useEffect, useRef } from 'react';

const WHEEL_ITEM_HEIGHT = 44;

export type TimerAdjustStyle = 'stepper' | 'wheel';

interface WheelMinutePickerProps {
  min: number;
  max: number;
  value: number;
  unitLabel: string;
  onChange: (next: number) => void;
}

/**
 * iPhone-style vertical scroll-snap drum picker with mouse drag, wheel, and tap support.
 */
export function WheelMinutePicker({
  min,
  max,
  value,
  unitLabel,
  onChange,
}: WheelMinutePickerProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startY: number;
    startScrollTop: number;
    moved: boolean;
  }>({ active: false, startY: 0, startScrollTop: 0, moved: false });
  const isInitialSyncedRef = useRef(false);
  const lastEmittedValueRef = useRef(value);

  const count = Math.max(1, max - min + 1);
  const items = Array.from({ length: count }, (_, idx) => min + idx);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (!isInitialSyncedRef.current) {
      el.scrollTop = Math.max(0, value - min) * WHEEL_ITEM_HEIGHT;
      lastEmittedValueRef.current = value;
      isInitialSyncedRef.current = true;
      return;
    }
    if (lastEmittedValueRef.current !== value) {
      lastEmittedValueRef.current = value;
      el.scrollTo({
        top: Math.max(0, value - min) * WHEEL_ITEM_HEIGHT,
        behavior: 'smooth',
      });
    }
  }, [min, value]);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const idx = Math.min(
      count - 1,
      Math.max(0, Math.round(el.scrollTop / WHEEL_ITEM_HEIGHT)),
    );
    const nextVal = min + idx;
    if (nextVal !== value) {
      lastEmittedValueRef.current = nextVal;
      onChange(nextVal);
    }
  }

  function scrollToIndex(idx: number) {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({
      top: idx * WHEEL_ITEM_HEIGHT,
      behavior: 'smooth',
    });
  }

  return (
    <div
      className="relative mx-auto h-[132px] w-full select-none overflow-hidden rounded-2xl border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60"
      aria-label="Cuộn chọn số phút"
    >
      {/* Center selection band */}
      <div className="pointer-events-none absolute inset-x-3 top-[44px] z-0 h-[44px] rounded-xl border border-blue-200 bg-[var(--surface-card)] shadow-2xs dark:border-blue-800/80 dark:bg-slate-900" />

      {/* Top & bottom fade */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-10 bg-gradient-to-b from-slate-50/95 to-transparent dark:from-slate-950/95" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-10 bg-gradient-to-t from-slate-50/95 to-transparent dark:from-slate-950/95" />

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        onPointerDown={(e) => {
          const el = scrollRef.current;
          if (!el) return;
          dragStateRef.current = {
            active: true,
            startY: e.clientY,
            startScrollTop: el.scrollTop,
            moved: false,
          };
          el.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const el = scrollRef.current;
          if (!el || !dragStateRef.current.active) return;
          const delta = e.clientY - dragStateRef.current.startY;
          if (Math.abs(delta) > 3) {
            dragStateRef.current.moved = true;
          }
          el.scrollTop = dragStateRef.current.startScrollTop - delta;
        }}
        onPointerUp={(e) => {
          const el = scrollRef.current;
          if (!el || !dragStateRef.current.active) return;
          dragStateRef.current.active = false;
          if (el.hasPointerCapture(e.pointerId)) {
            el.releasePointerCapture(e.pointerId);
          }
          const idx = Math.min(
            count - 1,
            Math.max(0, Math.round(el.scrollTop / WHEEL_ITEM_HEIGHT)),
          );
          scrollToIndex(idx);
        }}
        className="relative z-10 h-full cursor-grab snap-y snap-mandatory overflow-y-auto py-[44px] active:cursor-grabbing [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {items.map((num, idx) => {
          const isSelected = num === value;
          return (
            <button
              key={num}
              type="button"
              onClick={() => {
                if (!dragStateRef.current.moved) {
                  lastEmittedValueRef.current = num;
                  scrollToIndex(idx);
                  onChange(num);
                }
              }}
              style={{ height: `${WHEEL_ITEM_HEIGHT}px` }}
              className={`flex w-full snap-center items-center justify-center gap-1.5 font-mono transition-all ${
                isSelected
                  ? 'text-2xl font-bold text-blue-600 dark:text-blue-400'
                  : 'text-base font-medium text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300'
              }`}
            >
              <span>{String(num).padStart(2, '0')}</span>
              <span className="font-sans text-xs font-medium opacity-75">
                {unitLabel}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
